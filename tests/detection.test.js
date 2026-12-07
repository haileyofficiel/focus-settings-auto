/* Tests de la détection : complétude, faux positifs, rejets, cas limites. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { Analyse } = chargerNoyau();

const analyser = (ch, reglages) => Analyse.analyser({ largeur: ch.largeur, hauteur: ch.hauteur, rgba: ch.rgba }, reglages);

// Associe chaque étoile mesurée à l'étoile vraie la plus proche (< 2 px)
function associer(ch, r) {
  let faux = 0, fauxRetenus = 0, saturees = 0;
  for (const e of r.etoiles) {
    let meilleure = null, d = Infinity;
    for (const t of ch.etoiles) {
      const dd = Math.hypot(t.x - e.x, t.y - e.y);
      if (dd < d) { d = dd; meilleure = t; }
    }
    if (d > 2) { faux++; if (e.retenue) fauxRetenus++; } else if (meilleure.saturee) saturees++;
  }
  return { faux, fauxRetenus, saturees };
}

test('champ standard : complétude et aucun faux positif', () => {
  const ch = G.genererChamp({ largeur: 1600, hauteur: 1100, nEtoiles: 250, fwhm: 2, graine: 21, espacement: 25 });
  const r = analyser(ch);
  assert.ok(r.ok);
  const a = associer(ch, r);
  assert.equal(a.faux, 0, 'faux positifs');
  assert.equal(a.saturees, 0, 'aucune étoile saturée acceptée');
  // étoiles brillantes, non saturées, loin du bord : presque toutes acceptées
  const cibles = ch.etoiles.filter((t) => !t.saturee && t.snr > 50 && t.x > 40 && t.y > 40 && t.x < ch.largeur - 40 && t.y < ch.hauteur - 40);
  const trouvees = cibles.filter((t) => r.etoiles.some((e) => Math.hypot(t.x - e.x, t.y - e.y) < 1));
  assert.ok(trouvees.length >= 0.85 * cibles.length, `${trouvees.length}/${cibles.length} étoiles brillantes trouvées`);
  assert.equal(r.comptes.retenues, 30);
});

test('pixels chauds (point et croix) : moins de 2 % de faux positifs parmi les étoiles retenues et acceptées', () => {
  for (const forme of ['point', 'croix']) {
    for (const fwhm of [1.5, 2.5]) {
      const ch = G.genererChamp({ largeur: 1600, hauteur: 1100, nEtoiles: 200, fwhm, nPixelsChauds: 1000, formeChauds: forme, graine: 5 });
      const r = analyser(ch);
      const a = associer(ch, r);
      assert.ok(a.fauxRetenus <= 0.02 * r.comptes.retenues, `${forme} ${fwhm} : ${a.fauxRetenus} faux positifs retenus`);
      assert.ok(a.faux <= 0.02 * r.etoiles.length, `${forme} ${fwhm} : ${a.faux}/${r.etoiles.length} faux positifs acceptés`);
    }
  }
});

test('bruit seul (ISO élevé, sans étoile) : aucune étoile, message clair', () => {
  const ch = G.genererChamp({ largeur: 1200, hauteur: 800, nEtoiles: 0, nSaturees: 0, ciel: 1500, bruitLecture: 25, nPixelsChauds: 0, graine: 2 });
  const r = analyser(ch);
  assert.equal(r.ok, false);
  assert.equal(r.diagnostics[0].code, 'aucune-etoile');
  assert.equal(r.diagnostics[0].niveau, 'erreur');
  assert.ok(r.diagnostics[0].action.length > 10);
});

test('étoiles saturées rejetées ; toutes saturées -> erreur explicite', () => {
  const ch = G.genererChamp({ largeur: 1200, hauteur: 800, nEtoiles: 0, nSaturees: 60, graine: 3 });
  const r = analyser(ch);
  assert.equal(r.ok, false);
  assert.equal(r.diagnostics[0].code, 'toutes-saturees');
  assert.match(r.diagnostics[0].action, /Raccourcissez la pose|baissez l’ISO/);
});

test('ciel clair -> alerte ; ciel trop clair -> erreur explicite', () => {
  const clair = analyser(G.genererChamp({ largeur: 1200, hauteur: 800, ciel: 12000, graine: 4 }));
  assert.ok(clair.diagnostics.some((d) => d.code === 'ciel-clair' && d.niveau === 'alerte'));
  const r = analyser(G.genererChamp({ largeur: 1200, hauteur: 800, ciel: 25000, graine: 4 }));
  assert.equal(r.ok, false);
  assert.equal(r.diagnostics[0].code, 'ciel-clair');
  assert.equal(r.diagnostics[0].niveau, 'erreur');
});

test('pose filée : étoiles rejetées pour élongation, diagnostic « filées »', () => {
  const ch = G.genererChamp({ largeur: 1600, hauteur: 1100, nEtoiles: 200, fwhm: 2, filage: { longueur: 8, angle: 0.5 }, graine: 6 });
  const r = analyser(ch);
  const codes = r.diagnostics.map((d) => d.code);
  assert.ok(codes.includes('filees'), 'diagnostic filées : ' + codes.join(','));
  assert.ok(r.comptes.rejets.allongee > 0.5 * r.comptes.candidates, 'la plupart des étoiles sont rejetées pour élongation');
});

test('étoile double, voisine proche, bord : rejetées', () => {
  const etoiles = [
    { x: 300, y: 300, flux: 40000 }, { x: 304.5, y: 300, flux: 40000 },   // double serrée (4,5 px)
    { x: 600, y: 300, flux: 40000 }, { x: 611, y: 300, flux: 15000 },     // voisines à 11 px
    { x: 12, y: 400, flux: 40000 },                                        // trop près du bord
    { x: 300, y: 600, flux: 40000 }, { x: 600, y: 600, flux: 40000 }, { x: 900, y: 600, flux: 40000 },
    { x: 900, y: 300, flux: 40000 }, { x: 450, y: 450, flux: 40000 }, { x: 750, y: 450, flux: 40000 }
  ];
  const ch = G.genererChamp({ largeur: 1200, hauteur: 800, etoiles, fwhm: 2, nPixelsChauds: 0, graine: 8 });
  const r = analyser(ch);
  const proche = (x, y) => r.etoiles.some((e) => Math.hypot(e.x - x, e.y - y) < 6);
  assert.ok(!proche(302, 300), 'double rejetée');
  assert.ok(!proche(600, 300) && !proche(611, 300), 'voisines rejetées');
  assert.ok(!proche(12, 400), 'bord rejeté');
  for (const [x, y] of [[300, 600], [600, 600], [900, 600], [900, 300], [450, 450], [750, 450]]) assert.ok(proche(x, y), `étoile isolée ${x},${y} acceptée`);
});

test('double à composante unique : rejetée par le test du maximum local unique', () => {
  // deux étoiles à 7 px : une seule composante, deux pics séparés par une vallée
  const etoiles = [{ x: 400, y: 400, flux: 60000 }, { x: 407, y: 400, flux: 50000 }];
  const ch = G.genererChamp({ largeur: 800, hauteur: 800, etoiles, fwhm: 3, nPixelsChauds: 0, graine: 9 });
  const r = analyser(ch, { voisinMin: 5, elongationMax: 10 });
  assert.equal(r.etoiles.length, 0);
  assert.equal(r.comptes.rejets.double, 1);
});

test('entrées invalides : pas d\'exception, message clair', () => {
  for (const entree of [null, {}, { largeur: 10, hauteur: 10 }, { largeur: 640, hauteur: 480, rgba: new Uint8ClampedArray(100) }]) {
    const r = Analyse.analyser(entree);
    assert.equal(r.ok, false);
    assert.equal(r.diagnostics[0].code, 'image-invalide');
  }
});

test('image uniforme (noire ou blanche) : pas d\'exception', () => {
  for (const v of [0, 255]) {
    const rgba = new Uint8ClampedArray(800 * 600 * 4).fill(v);
    const r = Analyse.analyser({ largeur: 800, hauteur: 600, rgba });
    assert.equal(r.ok, false);
    assert.ok(r.diagnostics[0].message.length > 5);
  }
});
