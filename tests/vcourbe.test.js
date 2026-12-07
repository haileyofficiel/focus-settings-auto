/* Tests de bout en bout du noyau : séries de poses simulées -> courbe en V.
 * Critère d'acceptation : position optimale estimée sur 9 poses simulées
 * avec une erreur inférieure à 0,25 pas. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { Analyse, Fit } = chargerNoyau();

const CHAMP = { largeur: 1100, hauteur: 750, nEtoiles: 90, espacement: 30 };

function pose(x, x0, k, fwhm, graine) {
  const ch = G.genererChamp(Object.assign({}, CHAMP, { fwhm, rho: k * Math.abs(x - x0), graine }));
  const r = Analyse.analyser({ largeur: ch.largeur, hauteur: ch.hauteur, rgba: ch.rgba });
  assert.ok(r.ok, `analyse à x = ${x}`);
  return { x, hfr: r.hfr.valeur, s: r.hfr.incertitude };
}

// Cas : [x0 vrai, défocalisation k (px de rayon par repère), FWHM au point, pas]
const CAS = [
  [4.3, 2.5, 1.6, 1],     // 16 mm, V marqué
  [3.65, 1.0, 2.2, 1],    // V plat (grande profondeur de champ)
  [4.85, 3.5, 1.6, 1],    // V très marqué, optimum entre deux poses
  [7.1, 1.2, 1.8, 2]      // pas de 2 repères
];

test('critère : x0 estimé sur 9 poses avec une erreur < 0,25 pas', (t) => {
  for (const [x0, k, fwhm, pas] of CAS) {
    const debut = Math.round(x0 / pas) * pas - 4 * pas;
    const poses = [];
    for (let i = 0; i < 9; i++) poses.push(pose(debut + i * pas, x0, k, fwhm, 100 + i));
    const v = Fit.ajusterV(poses.map((p) => ({ x: p.x, y: p.hfr, s: p.s })));
    const erreur = Math.abs(v.x0 - x0) / pas;
    t.diagnostic(`x0 vrai ${x0} | estimé ${v.x0.toFixed(3)} ± ${v.sx0.toFixed(3)} | erreur ${erreur.toFixed(3)} pas | HFR min ${v.a.toFixed(2)} px`);
    assert.ok(erreur < 0.25, `x0 = ${x0}, k = ${k} : estimé ${v.x0.toFixed(3)} ± ${v.sx0.toFixed(3)}, erreur ${erreur.toFixed(3)} pas`);
    // l'incertitude annoncée est réaliste (ni nulle, ni énorme)
    assert.ok(v.sx0 > 0 && v.sx0 < 0.25 * pas, `incertitude ${v.sx0}`);
  }
});

test('session simulée : les consignes mènent à l\'optimum en 5 à 9 poses, puis validation', (t) => {
  for (const [x0, k, fwhm, depart] of [[4.3, 2.5, 1.6, 1], [4.3, 2.5, 1.6, 7], [3.65, 1.0, 2.2, 0]]) {
    const poses = [];
    let x = depart, c = null, graine = 500;
    while (poses.length < 12) {
      poses.push(pose(x, x0, k, fwhm, graine++));
      c = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
      if (c.etat === 'trouve' || c.etat === 'valide') break;
      x = c.cible;
    }
    t.diagnostic(`départ ${depart}, x0 vrai ${x0} : positions ${poses.map((p) => p.x).join(' → ')} | ${c.message}`);
    assert.equal(c.etat, 'trouve', `départ ${depart} : ${c.message} ${c.detail}`);
    assert.ok(poses.length >= 5 && poses.length <= 9, `départ ${depart} : ${poses.length} poses`);
    assert.ok(Math.abs(c.cible - x0) < 0.25, `départ ${depart} : optimum ${c.cible} pour ${x0}`);
    // l'utilisateur règle la bague au dixième de repère et fait la pose de validation
    poses.push(pose(Math.round(c.cible * 10) / 10, x0, k, fwhm, graine++));
    const fin = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
    assert.equal(fin.etat, 'valide', `validation : ${fin.message} ${fin.detail}`);
  }
});
