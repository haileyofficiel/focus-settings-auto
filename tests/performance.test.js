/* Critère d'acceptation : image de 8 Mpx (3456 × 2304) analysée en moins de 2 s.
 * Mesuré ici sous Node (même moteur V8 que Chrome et Edge) ; le décodage JPEG
 * du navigateur s'y ajoute et est mesuré par le test de l'interface. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { Analyse } = chargerNoyau();

test('analyse d\'une image 3456 × 2304 en moins de 2 s, mémoire < 500 Mo', (t) => {
  const ch = G.genererChamp({ nEtoiles: 600, nSaturees: 20, nPixelsChauds: 200, formeChauds: 'croix', fwhm: 1.7, graine: 77 });
  const avant = process.memoryUsage();
  // première exécution (compilation à la volée), puis mesure
  Analyse.analyser({ largeur: ch.largeur, hauteur: ch.hauteur, rgba: ch.rgba });
  const durees = [];
  let r;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    r = Analyse.analyser({ largeur: ch.largeur, hauteur: ch.hauteur, rgba: ch.rgba });
    durees.push(performance.now() - t0);
  }
  const apres = process.memoryUsage();
  const d = Math.min(...durees);
  t.diagnostic(`durée ${d.toFixed(0)} ms (détail : ${Object.entries(r.duree).map(([k, v]) => k + ' ' + Math.round(v)).join(', ')}) ; ${r.comptes.acceptees} étoiles acceptées`);
  t.diagnostic(`mémoire résidente ${(apres.rss / 1e6).toFixed(0)} Mo (image source comprise : ${(ch.rgba.length / 1e6).toFixed(0)} Mo)`);
  assert.ok(r.ok);
  assert.ok(d < 2000, `${d.toFixed(0)} ms`);
  assert.ok(apres.rss < 500e6, `${(apres.rss / 1e6).toFixed(0)} Mo`);
  void avant;
});
