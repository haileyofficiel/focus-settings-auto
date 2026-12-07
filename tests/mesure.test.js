/* Tests des mesures : FWHM (critère < 5 %), HFR, centroïde sub-pixel, rayon adaptatif, zones. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { Analyse } = chargerNoyau();

const analyser = (ch, reglages) => Analyse.analyser({ largeur: ch.largeur, hauteur: ch.hauteur, rgba: ch.rgba }, reglages);

function plusProche(ch, e) {
  let m = null, d = Infinity;
  for (const t of ch.etoiles) {
    const dd = Math.hypot(t.x - e.x, t.y - e.y);
    if (dd < d) { d = dd; m = t; }
  }
  return { t: m, d };
}
const quantile = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };

// Critère d'acceptation : erreur de FWHM < 5 % sur étoiles non saturées de RSB > 20.
// Valeur testée : la FWHM affichée par l'application (médiane des étoiles retenues).
test('critère FWHM : erreur < 5 % (valeur agrégée), FWHM 1,5 à 6 px, β 2 à 4,5', () => {
  const cas = [[1.5, 2.5], [1.5, 4.5], [2, 2.5], [2, 4], [3, 2], [3, 3.5], [4.5, 2.5], [6, 3]];
  for (const [fwhm, beta] of cas) {
    const ch = G.genererChamp({ largeur: 1400, hauteur: 1000, nEtoiles: 200, fwhm, beta, graine: Math.round(fwhm * 10 + beta), espacement: 25 });
    const r = analyser(ch);
    const err = Math.abs(r.fwhm.valeur / fwhm - 1);
    assert.ok(err < 0.05, `FWHM ${fwhm} β ${beta} : mesurée ${r.fwhm.valeur.toFixed(3)} (${(100 * err).toFixed(1)} %)`);
    assert.ok(Math.abs(r.fwhm.beta - beta) < 0.25 * beta, `β mesuré ${r.fwhm.beta}`);
  }
});

test('FWHM étoile par étoile, RSB > 20 : erreur médiane < 5 %', () => {
  const ch = G.genererChamp({ largeur: 1600, hauteur: 1100, nEtoiles: 400, fwhm: 2.5, beta: 3, fluxMin: 800, graine: 31, espacement: 25 });
  const r = analyser(ch, { nMeilleures: 1000, nFWHM: 1000 });
  const erreurs = [];
  for (const e of r.etoiles) {
    const { t, d } = plusProche(ch, e);
    if (d < 1 && !t.saturee && t.snr > 20 && isFinite(e.fwhm)) erreurs.push(Math.abs(e.fwhm / 2.5 - 1));
  }
  assert.ok(erreurs.length > 100, `${erreurs.length} étoiles`);
  assert.ok(quantile(erreurs, 0.5) < 0.05, `erreur médiane ${(100 * quantile(erreurs, 0.5)).toFixed(1)} %`);
});

test('centroïde sub-pixel : erreur médiane < 0,05 px sur les étoiles retenues', () => {
  const ch = G.genererChamp({ largeur: 1400, hauteur: 1000, nEtoiles: 200, fwhm: 1.6, graine: 12, espacement: 25 });
  const r = analyser(ch);
  const d = r.etoiles.filter((e) => e.retenue).map((e) => plusProche(ch, e).d);
  assert.ok(quantile(d, 0.5) < 0.05, `médiane ${quantile(d, 0.5)}`);
  assert.ok(quantile(d, 1) < 0.25, `max ${quantile(d, 1)}`);
});

test('HFR d\'une gaussienne : σ·√(π/2) (rayon moyen), indépendant de la position sub-pixel', () => {
  const l = 400, h = 400, sigma = 1.5;
  const valeurs = [];
  for (const [ox, oy] of [[0, 0], [0.5, 0.5], [0.25, -0.4]]) {
    const lum = new Float32Array(l * h).fill(0.01);
    // bruit pseudo-aléatoire faible pour un écart robuste non nul
    const al = G.creerAlea(3);
    for (let i = 0; i < lum.length; i++) lum[i] += 1e-4 * al.gauss();
    const xc = 200 + ox, yc = 200 + oy;
    for (let y = 180; y <= 220; y++) for (let x = 180; x <= 220; x++) {
      let s = 0;
      for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
        const dx = x - 0.5 + (a + 0.5) / 8 - xc, dy = y - 0.5 + (b + 0.5) / 8 - yc;
        s += Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
      }
      lum[y * l + x] += 0.5 * s / 64;
    }
    const r = Analyse.analyser({ largeur: l, hauteur: h, lum }, { rayonAdaptatif: false, rayonHFR: 10 });
    assert.equal(r.etoiles.length, 1);
    valeurs.push(r.etoiles[0].hfr);
  }
  // rayon moyen d'une gaussienne intégrée sur le pixel (σ² + 1/12)
  const attendu = Math.sqrt(sigma * sigma + 1 / 12) * Math.sqrt(Math.PI / 2);
  for (const v of valeurs) assert.ok(Math.abs(v / attendu - 1) < 0.02, `HFR ${v} attendu ${attendu}`);
  assert.ok(Math.max(...valeurs) - Math.min(...valeurs) < 0.01, 'indépendance à la phase sub-pixel');
});

test('HFR croissant avec la défocalisation ; rayon de mesure adaptatif', () => {
  let precedent = 0;
  for (const rho of [0, 2, 5, 9, 14]) {
    const ch = G.genererChamp({ largeur: 1200, hauteur: 800, nEtoiles: 100, fwhm: 1.8, rho, graine: 40, espacement: 40 });
    const r = analyser(ch);
    assert.ok(r.ok, 'rho ' + rho);
    assert.ok(r.hfr.valeur > precedent, `rho ${rho} : HFR ${r.hfr.valeur} > ${precedent}`);
    precedent = r.hfr.valeur;
    // disque uniforme de rayon rho : rayon moyen 2/3·rho ; le rayon de mesure le contient
    if (rho >= 9) {
      assert.ok(r.rayon >= 1.5 * rho, `rayon ${r.rayon} pour rho ${rho}`);
      assert.ok(Math.abs(r.hfr.valeur / (2 * rho / 3) - 1) < 0.25, `HFR ${r.hfr.valeur}`);
    }
  }
});

test('mesure par zones : courbure de champ (coins défocalisés)', () => {
  const l = 1800, h = 1200;
  // défocalisation croissante avec la distance au centre
  const rho = (x, y) => 6 * (Math.pow((x - l / 2) / (l / 2), 2) + Math.pow((y - h / 2) / (h / 2), 2)) / 2;
  const ch = G.genererChamp({ largeur: l, hauteur: h, nEtoiles: 500, fwhm: 1.8, rho, graine: 50, espacement: 30 });
  const r = analyser(ch);
  const z = r.zones;
  assert.ok(z.centre.n >= 10 && z.bords.n >= 10 && z.coins.n >= 10);
  assert.ok(z.centre.valeur < z.bords.valeur && z.bords.valeur < z.coins.valeur,
    `centre ${z.centre.valeur} < bords ${z.bords.valeur} < coins ${z.coins.valeur}`);
  assert.equal(z.cellules.length, 9);
  assert.ok(z.cellules[4].valeur < z.cellules[0].valeur);
});

test('zoneDe : grille 3×3', () => {
  assert.deepEqual({ ...Analyse.zoneDe(500, 400, 1200, 900) }, { zone: 'centre', cellule: 4 });
  assert.deepEqual({ ...Analyse.zoneDe(10, 10, 1200, 900) }, { zone: 'coins', cellule: 0 });
  assert.deepEqual({ ...Analyse.zoneDe(600, 890, 1200, 900) }, { zone: 'bords', cellule: 7 });
});

test('fond de ciel : gradient suivi, σ cohérent avec le bruit injecté', () => {
  const l = 1024, h = 768;
  const al = G.creerAlea(7);
  const lum = new Float32Array(l * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) lum[y * l + x] = 0.02 + 0.01 * x / l + 0.002 * al.gauss();
  const f = Analyse.fondDeCiel(lum, l, h, 64);
  assert.ok(Math.abs(Analyse.grilleEn(f.med, f, 100, 300) - (0.02 + 0.01 * 100 / l)) < 3e-4);
  assert.ok(Math.abs(Analyse.grilleEn(f.med, f, 900, 300) - (0.02 + 0.01 * 900 / l)) < 3e-4);
  assert.ok(Math.abs(Analyse.mediane(f.sig) / 0.002 - 1) < 0.08);
});
