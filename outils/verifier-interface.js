/* Vérification de l'interface dans Chromium (Playwright), hors de « node --test ».
 *
 *   node outils/generateur.js --sortie images-test --serie --cas   (une fois)
 *   node outils/verifier-interface.js [--captures dossier]
 *
 * Sert le dépôt sur http://localhost, puis vérifie :
 *  1. import manuel de la série de 9 poses, consigne, temps par image < 2 s ;
 *  2. pose de validation à l'optimum ;
 *  3. fenêtres (image, profil, réglages, sessions), export CSV et JSON ;
 *  4. thème : aucun pixel blanc, vert ou bleu à l'écran ;
 *  5. cas d'erreur : sans étoile, ciel clair, tout saturé, filé, tronqué, pas une image ;
 *  6. dossier surveillé (sélecteur de dossier simulé, fichier écrit en deux fois) ;
 *  7. persistance (IndexedDB) et fonctionnement hors ligne (service worker) ;
 *  8. aucune requête réseau hors de la page.
 * Code de sortie 1 si une vérification échoue. */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const G = require('./generateur.js');
const { encoderJPEG } = require('./jpeg.js');

const RACINE = path.resolve(__dirname, '..');
const IMAGES = path.join(RACINE, 'images-test');
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const CAPTURES = arg('--captures');
if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true });

let echecs = 0;
function verifier(cond, texte, detail) {
  console.log((cond ? '  ok    ' : '  ÉCHEC ') + texte + (detail ? ' — ' + detail : ''));
  if (!cond) echecs++;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg' };
function servir() {
  return new Promise((ok) => {
    const srv = http.createServer((q, r) => {
      let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(RACINE, path.normalize(p));
      if (!f.startsWith(RACINE)) { r.writeHead(403); r.end(); return; }
      fs.readFile(f, (e, d) => {
        if (e) { r.writeHead(404); r.end(); return; }
        r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        r.end(d);
      });
    }).listen(0, '127.0.0.1', () => ok(srv));
  });
}

// Pixels non rouges : vert ou bleu au-delà de 24/255 (le thème n'utilise que du rouge pur).
async function couleursInterdites(page, nom) {
  const png = await page.screenshot({ fullPage: true });
  if (CAPTURES) fs.writeFileSync(path.join(CAPTURES, nom + '.png'), png);
  const r = await page.evaluate(async (b64) => {
    const bl = await (await fetch('data:image/png;base64,' + b64)).blob();
    const bm = await createImageBitmap(bl);
    const cv = new OffscreenCanvas(bm.width, bm.height);
    const cx = cv.getContext('2d'); cx.drawImage(bm, 0, 0);
    const d = cx.getImageData(0, 0, bm.width, bm.height).data;
    let n = 0, premier = null;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 1] > 24 || d[i + 2] > 24) { n++; if (!premier) premier = { x: (i / 4) % bm.width, y: Math.floor(i / 4 / bm.width), rgb: [d[i], d[i + 1], d[i + 2]] }; }
    }
    return { n, premier, total: d.length / 4 };
  }, png.toString('base64'));
  verifier(r.n === 0, `${nom} : aucun pixel blanc, vert ou bleu`, r.n ? `${r.n} pixels, premier ${JSON.stringify(r.premier)}` : `${r.total} pixels contrôlés`);
}

async function nouvellePage(nav, base, horsPage) {
  const ctx = await nav.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => verifier(false, 'pas d\'exception JavaScript', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('    [console] ' + m.text()); });
  ctx.on('request', (q) => {
    const u = q.url();
    if (!u.startsWith(base) && !u.startsWith('blob:') && !u.startsWith('data:')) horsPage.push(u);
  });
  await page.goto(base + 'index.html');
  await page.waitForFunction(() => window.__assistant && window.__assistant.etat.session);
  return { ctx, page };
}

const attendreFile = (page, n, delai) => page.waitForFunction((n) => {
  const e = window.__assistant.etat;
  return !e.enCours && !e.file.length && e.session.poses.length >= n;
}, n, { timeout: delai || 120000 });

const poses = (page) => page.evaluate(() => window.__assistant.etat.session.poses.map((p) => ({
  n: p.n, x: p.position, statut: p.statut, duree: p.duree, hfr: p.mesure && p.mesure.hfr ? p.mesure.hfr.valeur : null,
  erreur: p.erreur ? { code: p.erreur.code, message: p.erreur.message, action: p.erreur.action } : null
})));
const consigne = async (page) => (await page.textContent('#consigne-texte')) + ' | ' + (await page.textContent('#consigne-detail'));

async function main() {
  const lesPoses = fs.existsSync(IMAGES) ? fs.readdirSync(IMAGES).filter((f) => /^pose_.*\.jpg$/.test(f)).sort() : [];
  if (lesPoses.length !== 9) {
    console.error('Images absentes : lancez d\'abord « node outils/generateur.js --sortie images-test --serie --cas ».');
    process.exit(2);
  }
  const srv = await servir();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  // localhost : contexte sécurisé, nécessaire au service worker et au sélecteur de dossier
  const baseLocale = base.replace('127.0.0.1', 'localhost');
  const nav = await chromium.launch();
  const horsPage = [];

  // ---------------------------------------------------------------- 1
  console.log('1. Import manuel de la série (9 poses, optimum vrai 4,3)');
  let { ctx, page } = await nouvellePage(nav, baseLocale, horsPage);
  verifier(/première pose/.test(await consigne(page)), 'consigne de départ', await consigne(page));
  await couleursInterdites(page, '0-accueil');
  const t0 = Date.now();
  await page.setInputFiles('#fichiers', lesPoses.map((f) => path.join(IMAGES, f)));
  await attendreFile(page, 9);
  const total = Date.now() - t0;
  let ps = await poses(page);
  verifier(ps.every((p) => p.statut === 'ok'), 'les 9 poses sont analysées sans erreur', ps.map((p) => p.statut).join(' '));
  const durees = ps.map((p) => p.duree);
  verifier(Math.max(...durees) < 2000, 'chaque image 8 Mpx traitée en moins de 2 s (lecture, décodage, analyse)',
    `${durees.join(', ')} ms ; ${total} ms pour les 9`);
  verifier(ps.map((p) => p.x).join() === '0,1,2,3,4,5,6,7,8', 'positions auto-incrémentées 0 → 8');
  const c1 = await consigne(page);
  const m = c1.match(/trouvée à ([\d,]+) ± ([\d,]+)/);
  const x0 = m ? parseFloat(m[1].replace(',', '.')) : NaN;
  verifier(Math.abs(x0 - 4.3) < 0.25, 'optimum annoncé à moins de 0,25 pas de 4,3', c1);
  verifier(/revenez de 3,7/.test(c1), 'consigne de retour depuis la position 8', c1);
  verifier((await page.inputValue('#position')) === '4.3', 'position suivante préremplie avec l\'optimum', await page.inputValue('#position'));
  const mem = await page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null);
  console.log(`    mémoire JS de la page après 9 poses : ${mem} Mo (le worker n'est pas compté)`);
  await couleursInterdites(page, '1-serie');

  // ---------------------------------------------------------------- 2
  console.log('2. Pose de validation à 4,3');
  const fichierValidation = path.join(IMAGES, 'validation_x4.3.jpg');
  if (!fs.existsSync(fichierValidation)) {
    // mêmes réglages que la série du générateur (x0 4,3, k 2,5, FWHM 2) ; défocalisation nulle
    const ch = G.genererChamp({ fwhm: 2, rho: 0, graine: 1099 });
    fs.writeFileSync(fichierValidation, encoderJPEG(ch.rgba, ch.largeur, ch.hauteur, 92, { modele: 'Canon EOS 350D DIGITAL', tempsPose: 2, ouverture: 2.8, iso: 1600, focale: 16 }));
  }
  await page.setInputFiles('#fichiers', [fichierValidation]);
  await attendreFile(page, 10);
  ps = await poses(page);
  verifier(ps[9].x === 4.3, 'la pose de validation prend la position proposée', String(ps[9].x));
  const c2 = await consigne(page);
  verifier(/validé/i.test(c2), 'réglage validé', c2);

  // ---------------------------------------------------------------- 3
  console.log('3. Fenêtres et exports');
  await page.click('#btn-image');
  await page.waitForSelector('#dlg-image[open]');
  await page.waitForTimeout(300);
  verifier(/retenue/.test(await page.textContent('#image-legende')), 'image avec étoiles retenues', (await page.textContent('#image-legende')).slice(0, 120));
  await couleursInterdites(page, '3-image');
  await page.click('#image-fermer');
  await page.click('#btn-profil');
  await page.waitForSelector('#dlg-profil[open]');
  verifier((await page.textContent('#profil-legende')).length > 10, 'profil radial', (await page.textContent('#profil-legende')).slice(0, 120));
  await couleursInterdites(page, '3-profil');
  await page.click('#profil-fermer');
  await page.click('#btn-reglages');
  await page.waitForSelector('#dlg-reglages[open]');
  await couleursInterdites(page, '3-reglages');
  // curseur de luminosité : il doit aussi assombrir les fenêtres (couche supérieure)
  const rougeMax = async () => {
    const png = await page.screenshot();
    return page.evaluate(async (b64) => {
      const bm = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const cv = new OffscreenCanvas(bm.width, bm.height); const c = cv.getContext('2d'); c.drawImage(bm, 0, 0);
      const r = document.querySelector('#dlg-reglages').getBoundingClientRect();
      const d = c.getImageData(r.x, r.y, r.width, r.height).data; let m = 0;
      for (let i = 0; i < d.length; i += 4) m = Math.max(m, d[i]);
      return m;
    }, png.toString('base64'));
  };
  const lumInitiale = await page.inputValue('#lum');
  const avant = await rougeMax();
  await page.fill('#lum', '20'); await page.dispatchEvent('#lum', 'input');
  const apres = await rougeMax();
  verifier(apres < 0.35 * avant, 'curseur de luminosité appliqué aux fenêtres', `rouge max ${avant} → ${apres}`);
  await page.fill('#lum', lumInitiale); await page.dispatchEvent('#lum', 'input');
  // changer de zone de référence : la courbe des coins
  await page.click('[data-zone="coins"]');
  await page.click('#r-fermer');
  verifier(/coins/i.test(await page.textContent('#legende')), 'zone de référence « coins » appliquée', (await page.textContent('#legende')).slice(0, 100));
  await page.click('#btn-reglages'); await page.click('[data-zone="global"]'); await page.click('#r-fermer');
  await page.click('#btn-sessions');
  await page.waitForSelector('#dlg-sessions[open]');
  await couleursInterdites(page, '3-sessions');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.click('#s-csv')]);
  const texteCSV = fs.readFileSync(await csv.path(), 'utf8');
  verifier(texteCSV.trim().split('\r\n').length === 11, 'export CSV : en-tête + 10 poses', csv.suggestedFilename());
  const [json] = await Promise.all([page.waitForEvent('download'), page.click('#s-json')]);
  // copie : le fichier téléchargé disparaît avec son contexte
  const cheminJSON = path.join(require('os').tmpdir(), 'verif-session-' + process.pid + '.json');
  await json.saveAs(cheminJSON);
  const sJSON = JSON.parse(fs.readFileSync(cheminJSON, 'utf8'));
  verifier(sJSON.session && sJSON.session.poses.length === 10, 'export JSON : 10 poses', json.suggestedFilename());
  await page.click('#s-fermer');

  // ---------------------------------------------------------------- 7 (persistance, hors ligne)
  console.log('7. Persistance et hors ligne');
  await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => window.__assistant && window.__assistant.etat.session);
  verifier((await poses(page)).length === 10, 'session retrouvée après rechargement (IndexedDB)');
  // le service worker prend la main peu après l'activation (clients.claim)
  const sw = await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 10000 }).then(() => true, () => false);
  verifier(sw, 'service worker actif');
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.__assistant && window.__assistant.etat.session, null, { timeout: 10000 });
  verifier(true, 'page rechargée sans réseau');
  verifier(/trouvée|validé/i.test(await consigne(page)), 'consigne disponible hors ligne', await consigne(page));
  await ctx.close();

  // ---------------------------------------------------------------- 5
  console.log('5. Cas d\'erreur');
  ({ ctx, page } = await nouvellePage(nav, baseLocale, horsPage));
  const cas = ['cas_sans_etoile.jpg', 'cas_ciel_clair.jpg', 'cas_tout_sature.jpg', 'cas_file.jpg', 'cas_corrompu.jpg', 'cas_pas_une_image.jpg'];
  await page.setInputFiles('#fichiers', cas.map((f) => path.join(IMAGES, f)));
  await attendreFile(page, cas.length);
  ps = await poses(page);
  const attendu = { 'cas_corrompu.jpg': 'jpeg-tronque', 'cas_pas_une_image.jpg': 'pas-jpeg', 'cas_sans_etoile.jpg': 'aucune-etoile', 'cas_ciel_clair.jpg': 'ciel-clair', 'cas_tout_sature.jpg': 'toutes-saturees', 'cas_file.jpg': 'filees' };
  const noms = cas.slice().sort();
  ps.forEach((p, i) => {
    const e = p.erreur || {};
    verifier(p.statut !== 'ok' && e.code === attendu[noms[i]] && e.message && e.action,
      `${noms[i]} : erreur claire avec action`, `${p.statut} / ${e.code} : ${e.message} → ${e.action}`);
  });
  verifier(/première pose|pose/.test(await consigne(page)), 'pas de courbe ni de consigne fausse', await consigne(page));
  await couleursInterdites(page, '5-erreurs');
  // import JSON d'une session exportée : la courbe et la consigne reviennent
  await page.click('#btn-sessions');
  await page.setInputFiles('#fichier-json', cheminJSON);
  await page.waitForFunction(() => window.__assistant.etat.session.poses.length === 10);
  verifier(/validé/i.test(await consigne(page)), 'session JSON réimportée : consigne retrouvée', await consigne(page));
  await ctx.close();

  // ---------------------------------------------------------------- 6
  console.log('6. Dossier surveillé (sélecteur simulé)');
  ctx = await nav.newContext({ viewport: { width: 1366, height: 900 } });
  ctx.on('request', (q) => { const u = q.url(); if (!u.startsWith(baseLocale) && !u.startsWith('blob:') && !u.startsWith('data:')) horsPage.push(u); });
  await ctx.addInitScript(() => {
    // Faux dossier : fichiers modifiables depuis le test, sous-dossier façon EOS Utility
    const fichiers = new Map();
    const fichier = (nom) => ({ kind: 'file', name: nom, getFile: async () => new File([fichiers.get(nom)], nom.split('/').pop(), { type: 'image/jpeg', lastModified: Date.now() }) });
    const dossier = (prefixe, nom) => ({
      kind: 'directory', name: nom,
      async *entries() {
        const vus = new Set();
        for (const chemin of fichiers.keys()) {
          if (!chemin.startsWith(prefixe)) continue;
          const reste = chemin.slice(prefixe.length);
          const i = reste.indexOf('/');
          if (i < 0) yield [reste, Object.assign(fichier(chemin), { name: reste })];
          else if (!vus.has(reste.slice(0, i))) { vus.add(reste.slice(0, i)); yield [reste.slice(0, i), dossier(prefixe + reste.slice(0, i) + '/', reste.slice(0, i))]; }
        }
      },
      requestPermission: async () => 'granted', queryPermission: async () => 'granted'
    });
    window.__fauxDossier = fichiers;
    window.showDirectoryPicker = async () => dossier('', 'EOS');
  });
  page = await ctx.newPage();
  page.on('pageerror', (e) => verifier(false, 'pas d\'exception JavaScript', e.message));
  await page.goto(baseLocale + 'index.html');
  await page.waitForFunction(() => window.__assistant && window.__assistant.etat.session);
  const b64 = (f) => fs.readFileSync(path.join(IMAGES, f)).toString('base64');
  await page.evaluate((b) => { window.__fauxDossier.set('ancienne.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, b64(lesPoses[0]));
  await page.click('#btn-dossier');
  await page.waitForFunction(() => document.querySelector('#btn-dossier').getAttribute('aria-pressed') === 'true');
  verifier(true, 'surveillance démarrée', await page.textContent('#etat-ingest'));
  // EOS Utility écrit le fichier en deux temps, dans un sous-dossier daté
  const entier = fs.readFileSync(path.join(IMAGES, lesPoses[3]));
  await page.evaluate((b) => { window.__fauxDossier.set('2026_12_07/IMG_0101.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, entier.subarray(0, entier.length >> 1).toString('base64'));
  await page.waitForTimeout(2600);
  verifier((await poses(page)).length === 0, 'copie suspendue (JPEG incomplet) attendue, ancienne photo ignorée');
  const tEcrit = Date.now();
  await page.evaluate((b) => { window.__fauxDossier.set('2026_12_07/IMG_0101.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, entier.toString('base64'));
  await attendreFile(page, 1, 15000);
  ps = await poses(page);
  verifier(ps.length === 1 && ps[0].statut === 'ok', 'nouvelle photo analysée automatiquement', `${Date.now() - tEcrit} ms après l'écriture complète, ${ps[0] && ps[0].hfr && ps[0].hfr.toFixed(2)} px`);
  await page.evaluate((b) => { window.__fauxDossier.set('2026_12_07/IMG_0101.CR2', new Uint8Array(100)); window.__fauxDossier.set('2026_12_07/IMG_0102.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, b64(lesPoses[4]));
  await attendreFile(page, 2, 15000);
  ps = await poses(page);
  verifier(ps.length === 2 && ps[1].x === ps[0].x + 1, 'deuxième photo : position + pas, CR2 ignoré', ps.map((p) => p.x).join(' → '));
  // copie bloquée plus de 10 s : la pose apparaît en erreur, puis est réanalysée quand le fichier est complété
  const entier2 = fs.readFileSync(path.join(IMAGES, lesPoses[5]));
  await page.evaluate((b) => { window.__fauxDossier.set('2026_12_07/IMG_0103.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, entier2.subarray(0, 100000).toString('base64'));
  await page.waitForFunction(() => window.__assistant.etat.session.poses.length === 3, null, { timeout: 25000 });
  await attendreFile(page, 3);
  ps = await poses(page);
  verifier(ps[2].statut === 'erreur' && ps[2].erreur.code === 'jpeg-tronque', 'copie bloquée : erreur « tronqué » après 10 s', ps[2].erreur && ps[2].erreur.message);
  await page.evaluate((b) => { window.__fauxDossier.set('2026_12_07/IMG_0103.JPG', Uint8Array.from(atob(b), (c) => c.charCodeAt(0))); }, entier2.toString('base64'));
  await page.waitForFunction(() => window.__assistant.etat.session.poses[2].statut === 'ok', null, { timeout: 15000 });
  ps = await poses(page);
  verifier(ps.length === 3 && ps[2].statut === 'ok', 'fichier complété : même pose réanalysée, pas de doublon', `${ps.length} poses, HFR ${ps[2].hfr && ps[2].hfr.toFixed(2)}`);
  await couleursInterdites(page, '6-dossier');
  await ctx.close();

  // ---------------------------------------------------------------- 8
  console.log('8. Réseau');
  verifier(horsPage.length === 0, 'aucune requête hors de la page', horsPage.slice(0, 5).join(' '));

  await nav.close();
  srv.close();
  console.log(echecs ? `\n${echecs} vérification(s) en échec.` : '\nToutes les vérifications passent.');
  process.exit(echecs ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
