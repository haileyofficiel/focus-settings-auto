#!/usr/bin/env node
/* ===================================================================
 * Générateur d'images de test synthétiques.
 *
 * Champ d'étoiles au profil de Moffat de FWHM connue, éventuellement
 * convolué par un disque uniforme (défocalisation géométrique), avec :
 * bruit de photons (Poisson) et de lecture, gradient de fond, étoiles
 * saturées, poses filées, pixels chauds. Rendu en sRGB 8 bits comme un
 * JPEG d'appareil, puis (en ligne de commande) encodage JPEG.
 *
 * Utilisation en bibliothèque : require('./outils/generateur.js')
 * Utilisation en ligne de commande : node outils/generateur.js --aide
 * =================================================================== */
'use strict';

// ---------------------------------------------------------------
// Hasard reproductible
// ---------------------------------------------------------------
function creerAlea(graine) {
  let a = (graine >>> 0) || 1;
  const u = function () { // mulberry32
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let reserve = null;
  const gauss = function () {
    if (reserve !== null) { const v = reserve; reserve = null; return v; }
    let x, y, s;
    do { x = 2 * u() - 1; y = 2 * u() - 1; s = x * x + y * y; } while (s >= 1 || s === 0);
    const f = Math.sqrt(-2 * Math.log(s) / s);
    reserve = y * f;
    return x * f;
  };
  const poisson = function (lambda) {
    if (lambda <= 0) return 0;
    if (lambda < 30) { // Knuth
      const L = Math.exp(-lambda);
      let k = 0, p = 1;
      do { k++; p *= u(); } while (p > L);
      return k - 1;
    }
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss()));
  };
  return { u, gauss, poisson };
}

// ---------------------------------------------------------------
// Profil radial d'une étoile (flux total 1) : Moffat ⊗ disque de rayon rho.
// ---------------------------------------------------------------
function alphaMoffat(fwhm, beta) { return fwhm / (2 * Math.sqrt(Math.pow(2, 1 / beta) - 1)); }

function tableProfil(fwhm, beta, rho) {
  const alpha = alphaMoffat(fwhm, beta);
  const norm = (beta - 1) / (Math.PI * alpha * alpha);
  const moffat = (r2) => norm * Math.pow(1 + r2 / (alpha * alpha), -beta);
  const dr = 0.01;
  // rayon au-delà duquel le flux restant est < 1e-5 : (1 + r²/α²)^(1-β) = 1e-5
  const rAiles = alpha * Math.sqrt(Math.pow(1e-5, 1 / (1 - beta)) - 1);
  const rmax = rho + Math.min(rAiles, 200);
  const n = Math.ceil(rmax / dr) + 2;
  const P = new Float64Array(n);
  if (rho < 0.02) {
    for (let i = 0; i < n; i++) { const r = i * dr; P[i] = moffat(r * r); }
  } else {
    // Convolution exacte en une dimension. Pour un point à la distance r du
    // centre, la contribution de l'anneau de Moffat de rayon s est
    // M(s)·s·θ(r, s), où θ est l'angle de cet anneau inclus dans le disque de
    // rayon rho centré sur le point :
    //   P(r) = [ E(rho − r) + ∫_{|r−rho|}^{r+rho} M(s)·s·θ(r, s) ds ] / (π·rho²)
    // E(S) = 1 − (1 + S²/α²)^(1−β) est le flux de Moffat contenu dans le rayon S.
    const E = (S) => 1 - Math.pow(1 + S * S / (alpha * alpha), 1 - beta);
    const ds = Math.min(0.02, alpha / 40);
    const surf = Math.PI * rho * rho;
    // Loin du disque, la fonction est lisse : une valeur sur 4, puis interpolation.
    const rLoin = rho + 6 * alpha, saut = 4;
    for (let i = 0; i < n; i++) {
      const r = i * dr;
      if (r > rLoin && i % saut !== 0 && i !== n - 1) continue;
      let somme = r < rho ? E(rho - r) : 0;
      const s0 = Math.abs(r - rho), s1 = r + rho;
      if (r > 0) {
        const k = Math.max(4, Math.ceil((s1 - s0) / ds)), h = (s1 - s0) / k;
        for (let j = 0; j < k; j++) {
          const sj = s0 + (j + 0.5) * h;
          let c = (r * r + sj * sj - rho * rho) / (2 * r * sj);
          c = c > 1 ? 1 : (c < -1 ? -1 : c);
          somme += moffat(sj * sj) * sj * 2 * Math.acos(c) * h;
        }
      }
      P[i] = somme / surf;
    }
    for (let i = 0; i < n; i++) {
      if (i * dr <= rLoin || i % saut === 0 || i === n - 1) continue;
      const i0 = i - (i % saut), i1 = Math.min(n - 1, i0 + saut), w = (i - i0) / (i1 - i0);
      P[i] = P[i0] * (1 - w) + P[i1] * w;
    }
  }
  // Normalisation numérique du flux à 1 (troncature des ailes)
  let f = 0;
  for (let i = 0; i < n; i++) f += P[i] * 2 * Math.PI * (i * dr) * dr;
  for (let i = 0; i < n; i++) P[i] /= f;
  return { P, dr, rmax: (n - 2) * dr };
}

function profilEn(table, r) {
  const t = r / table.dr, i = Math.floor(t);
  if (i >= table.P.length - 1) return 0;
  const w = t - i;
  return table.P[i] * (1 - w) + table.P[i + 1] * w;
}

// Ajoute une étoile ponctuelle (ou filée) de flux F (électrons) à l'image.
// Intégration sur le pixel par 6×6 sous-pixels dans le cœur, 2×2 au-delà.
function ajouterEtoile(img, l, h, table, xc, yc, F, filage) {
  // rayon utile : là où le profil × flux tombe sous 0,02 e-
  let rUtile = table.rmax;
  for (let i = table.P.length - 2; i > 0; i--) {
    if (table.P[i] * F > 0.02) { rUtile = i * table.dr; break; }
  }
  const segments = [];
  if (filage && filage.longueur > 0) {
    const k = Math.max(2, Math.ceil(filage.longueur / 0.2));
    for (let i = 0; i < k; i++) {
      const t = (i + 0.5) / k - 0.5;
      segments.push([xc + t * filage.longueur * Math.cos(filage.angle), yc + t * filage.longueur * Math.sin(filage.angle), F / k]);
    }
  } else segments.push([xc, yc, F]);
  const etendue = rUtile + (filage ? filage.longueur / 2 : 0) + 1;
  const xa = Math.max(0, Math.floor(xc - etendue)), xb = Math.min(l - 1, Math.ceil(xc + etendue));
  const ya = Math.max(0, Math.floor(yc - etendue)), yb = Math.min(h - 1, Math.ceil(yc + etendue));
  const coeur = 3 + (table.coeur || 0);
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      let v = 0;
      for (const [sx, sy, sf] of segments) {
        const dx = x - sx, dy = y - sy, rc = Math.sqrt(dx * dx + dy * dy);
        if (rc > rUtile + 1) continue;
        const ns = rc < coeur ? 6 : 2;
        let s = 0;
        for (let a = 0; a < ns; a++) {
          const ux = dx - 0.5 + (a + 0.5) / ns;
          for (let b = 0; b < ns; b++) {
            const uy = dy - 0.5 + (b + 0.5) / ns;
            s += profilEn(table, Math.sqrt(ux * ux + uy * uy));
          }
        }
        v += sf * s / (ns * ns);
      }
      img[y * l + x] += v;
    }
  }
}

function lineaireVersSRGB8(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(c * 255);
}

/**
 * Génère un champ d'étoiles.
 * Options (toutes facultatives) :
 *   largeur, hauteur     dimensions (3456 × 2304 par défaut, comme le 350D)
 *   nEtoiles             nombre d'étoiles non saturées (log-uniformes en flux)
 *   fluxMin, fluxMax     bornes de flux (électrons)
 *   fwhm, beta           profil de Moffat de l'étoile nette (px)
 *   rho                  rayon du disque de défocalisation (px), ou fonction (x, y) -> rho
 *   ciel                 fond de ciel (e-/px) ; gradient {gx, gy} relatif sur la largeur/hauteur
 *   bruitLecture         e- rms ; puitsPlein : e- correspondant au blanc (255)
 *   nSaturees            étoiles saturées ajoutées
 *   filage               {longueur (px), angle (rad)} appliqué à toutes les étoiles
 *   nPixelsChauds        pixels chauds isolés
 *   formeChauds          'point' (un pixel) ou 'croix' (pixel + 4 voisins à 30 %, comme après dématriçage)
 *   marge                distance minimale au bord des étoiles placées
 *   espacement           distance minimale entre étoiles (0 = aléatoire pur)
 *   graine               graine du hasard
 *   bruit                false pour une image sans bruit
 * Retourne { largeur, hauteur, rgba, etoiles: [{x, y, flux, snr, saturee}], pixelsChauds, options }
 */
function genererChamp(options) {
  const o = Object.assign({
    largeur: 3456, hauteur: 2304, nEtoiles: 300, fluxMin: 3000, fluxMax: 300000,
    fwhm: 2.0, beta: 2.5, rho: 0, ciel: 400, gradient: { gx: 0.4, gy: 0.15 },
    bruitLecture: 8, puitsPlein: 30000, nSaturees: 10, filage: null, nPixelsChauds: 50,
    marge: 30, espacement: 0, graine: 1, bruit: true, etoiles: null, formeChauds: 'point' 
  }, options || {});
  const l = o.largeur, h = o.hauteur, n = l * h;
  const al = creerAlea(o.graine);
  const signal = new Float32Array(n);
  // Fond avec gradient (pollution lumineuse)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      signal[y * l + x] = o.ciel * (1 + o.gradient.gx * (2 * x / l - 1) + o.gradient.gy * (2 * y / h - 1));
    }
  }
  // Positions et flux
  const etoiles = [];
  const place = function (x, y) {
    if (!o.espacement) return true;
    for (const e of etoiles) if ((e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) < o.espacement * o.espacement) return false;
    return true;
  };
  const tirer = function () {
    for (let essai = 0; essai < 1000; essai++) {
      const x = o.marge + al.u() * (l - 2 * o.marge), y = o.marge + al.u() * (h - 2 * o.marge);
      if (place(x, y)) return [x, y];
    }
    return null;
  };
  if (o.etoiles) {
    for (const e of o.etoiles) etoiles.push(Object.assign({ saturee: false }, e));
  } else {
    for (let i = 0; i < o.nEtoiles; i++) {
      const p = tirer(); if (!p) break;
      const F = o.fluxMin * Math.pow(o.fluxMax / o.fluxMin, al.u());
      etoiles.push({ x: p[0], y: p[1], flux: F, saturee: false });
    }
    for (let i = 0; i < o.nSaturees; i++) {
      const p = tirer(); if (!p) break;
      etoiles.push({ x: p[0], y: p[1], flux: o.puitsPlein * (60 + 200 * al.u()), saturee: true });
    }
  }
  // Rendu (tables de profil mises en cache par rayon de défocalisation)
  const cache = new Map();
  const table = function (rho) {
    const cle = Math.round(rho * 20) / 20;
    let t = cache.get(cle);
    if (!t) { t = tableProfil(o.fwhm, o.beta, cle); t.coeur = cle + 2 * o.fwhm; cache.set(cle, t); }
    return t;
  };
  for (const e of etoiles) {
    const rho = typeof o.rho === 'function' ? o.rho(e.x, e.y) : o.rho;
    e.rho = rho;
    ajouterEtoile(signal, l, h, table(rho), e.x, e.y, e.flux, o.filage);
    // RSB théorique en luminance : ouverture de rayon max(1,5·FWHM, rho + FWHM)
    const ciel = o.ciel * (1 + o.gradient.gx * (2 * e.x / l - 1) + o.gradient.gy * (2 * e.y / h - 1));
    const A = Math.PI * Math.pow(Math.max(1.5 * o.fwhm, rho + o.fwhm), 2);
    const k = 0.2126 * 0.2126 + 0.7152 * 0.7152 + 0.0722 * 0.0722; // bruit indépendant par canal
    e.snr = e.flux / Math.sqrt(k * (e.flux + A * (ciel + o.bruitLecture * o.bruitLecture)));
  }
  // Saturation réelle : un pixel rendu (fond compris) atteint le blanc près du centre
  for (const e of etoiles) {
    let pic = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = Math.round(e.x) + dx, y = Math.round(e.y) + dy;
      if (x >= 0 && y >= 0 && x < l && y < h) pic = Math.max(pic, signal[y * l + x]);
    }
    e.picRelatif = pic / o.puitsPlein;
    e.saturee = e.picRelatif >= 0.97;
  }
  // Pixels chauds : un photosite isolé (un seul canal de couleur)
  const pixelsChauds = [];
  for (let i = 0; i < o.nPixelsChauds; i++) {
    const x = Math.floor(al.u() * l), y = Math.floor(al.u() * h);
    // un photosite de la matrice de Bayer : un seul canal (0 = R, 1 = V, 2 = B)
    pixelsChauds.push({ x, y, valeur: o.puitsPlein * (0.05 + 0.9 * al.u()), canal: Math.floor(al.u() * 3) });
  }
  // Bruit par canal, puis sRGB 8 bits
  const rgba = new Uint8ClampedArray(n * 4);
  const rn = o.bruitLecture, inv = 1 / o.puitsPlein;
  for (let i = 0; i < n; i++) {
    const s = signal[i];
    for (let c = 0; c < 3; c++) {
      const e = o.bruit ? al.poisson(s) + rn * al.gauss() : s;
      rgba[i * 4 + c] = lineaireVersSRGB8(e * inv);
    }
    rgba[i * 4 + 3] = 255;
  }
  const motif = o.formeChauds === 'croix' ? [[0, 0, 1], [1, 0, 0.3], [-1, 0, 0.3], [0, 1, 0.3], [0, -1, 0.3]] : [[0, 0, 1]];
  for (const p of pixelsChauds) {
    for (const [dx, dy, f] of motif) {
      const x = p.x + dx, y = p.y + dy;
      if (x < 0 || y < 0 || x >= l || y >= h) continue;
      const k = (y * l + x) * 4;
      for (let c = 0; c < 3; c++) {
        if (p.canal === c) {
          const lin = Math.min(1, (signal[y * l + x] + f * p.valeur) * inv);
          rgba[k + c] = Math.max(rgba[k + c], lineaireVersSRGB8(lin));
        }
      }
    }
  }
  return { largeur: l, hauteur: h, rgba, etoiles, pixelsChauds, options: o };
}

/**
 * Série de poses simulées pour la courbe en V : la défocalisation vaut
 * rho = k·|x − x0| (px) à la position de bague x (en repères).
 */
function serieV(options) {
  const o = Object.assign({ positions: [0, 1, 2, 3, 4, 5, 6, 7, 8], x0: 4.3, k: 2.5, champ: {} }, options || {});
  return o.positions.map(function (x, i) {
    const rho = o.k * Math.abs(x - o.x0);
    const ch = genererChamp(Object.assign({}, o.champ, { rho, graine: (o.champ.graine || 1) * 1000 + i + 1 }));
    ch.position = x;
    return ch;
  });
}

module.exports = { creerAlea, tableProfil, genererChamp, serieV, alphaMoffat };

// ---------------------------------------------------------------
// Ligne de commande : écrit des JPEG de test dans un dossier.
// ---------------------------------------------------------------
if (require.main === module) {
  const fs = require('fs'), path = require('path');
  const { encoderJPEG } = require('./jpeg.js');
  const args = process.argv.slice(2);
  const val = (nom, def) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : def; };
  if (args.includes('--aide') || args.includes('-h')) {
    console.log([
      'Générateur d\'images de test (champ d\'étoiles synthétique).',
      '',
      '  node outils/generateur.js [--sortie dossier] [--serie] [--cas]',
      '',
      '  --sortie D     dossier de sortie (défaut : images-test)',
      '  --serie        série de 9 poses pour la courbe en V (x = 0..8, optimum à --x0)',
      '  --x0 X         position optimale de la série (défaut 4,3)',
      '  --k K          défocalisation en px de rayon par repère (défaut 2,5)',
      '  --fwhm F       FWHM au point (défaut 2)',
      '  --cas          cas limites : sans étoile, ciel clair, tout saturé, filé, fichier corrompu',
      '  --largeur L --hauteur H   dimensions (défaut 3456 × 2304)',
      '  --qualite Q    qualité JPEG (défaut 92)',
      '  --graine G     graine du hasard'
    ].join('\n'));
    process.exit(0);
  }
  const sortie = val('--sortie', 'images-test');
  fs.mkdirSync(sortie, { recursive: true });
  const champ = {
    largeur: +val('--largeur', 3456), hauteur: +val('--hauteur', 2304),
    fwhm: +val('--fwhm', 2), graine: +val('--graine', 1)
  };
  const qualite = +val('--qualite', 92);
  const exif = (temps) => ({ modele: 'Generateur synthetique', tempsPose: temps, ouverture: 2.8, iso: 1600, focale: 16, date: '2026:12:07 22:00:00' });
  const ecrire = (nom, ch, temps) => {
    const f = path.join(sortie, nom);
    fs.writeFileSync(f, encoderJPEG(ch.rgba, ch.largeur, ch.hauteur, qualite, exif(temps || 2)));
    fs.writeFileSync(f.replace(/\.jpg$/, '.json'), JSON.stringify({
      position: ch.position, options: Object.assign({}, ch.options, { rho: typeof ch.options.rho === 'number' ? ch.options.rho : 'variable' }),
      etoiles: ch.etoiles.length
    }, null, 1));
    console.log('écrit', f);
  };
  if (args.includes('--serie')) {
    const x0 = +val('--x0', 4.3), k = +val('--k', 2.5);
    serieV({ x0, k, champ }).forEach((ch, i) => ecrire('pose_' + String(i + 1).padStart(2, '0') + '_x' + ch.position + '.jpg', ch));
  }
  if (args.includes('--cas')) {
    ecrire('cas_sans_etoile.jpg', genererChamp(Object.assign({}, champ, { nEtoiles: 0, nSaturees: 0 })));
    ecrire('cas_ciel_clair.jpg', genererChamp(Object.assign({}, champ, { ciel: 25000 })));
    ecrire('cas_tout_sature.jpg', genererChamp(Object.assign({}, champ, { nEtoiles: 0, nSaturees: 80 })));
    ecrire('cas_file.jpg', genererChamp(Object.assign({}, champ, { filage: { longueur: 9, angle: 0.4 } })), 30);
    const ok = encoderJPEG(genererChamp(Object.assign({}, champ, { largeur: 640, hauteur: 480 })).rgba, 640, 480, qualite);
    fs.writeFileSync(path.join(sortie, 'cas_corrompu.jpg'), ok.subarray(0, Math.floor(ok.length / 3)));
    fs.writeFileSync(path.join(sortie, 'cas_pas_une_image.jpg'), Buffer.from('ceci n\'est pas un JPEG'));
    console.log('écrit les cas limites dans', sortie);
  }
  if (!args.includes('--serie') && !args.includes('--cas')) {
    ecrire('champ.jpg', genererChamp(champ));
  }
}
