/* Tests des modules ingest (contrôle JPEG, EXIF, dossier surveillé) et session (export, points V). */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { encoderJPEG } = require('../outils/jpeg.js');
const { Ingest, Session, Fit } = chargerNoyau();

const petitJPEG = (exif) => {
  const ch = G.genererChamp({ largeur: 200, hauteur: 150, nEtoiles: 5, nSaturees: 0, graine: 1 });
  return encoderJPEG(ch.rgba, 200, 150, 90, exif);
};

test('verifierJPEG : complet, tronqué, pas une image', () => {
  const jpg = petitJPEG({ tempsPose: 2 });
  assert.equal(Ingest.verifierJPEG(new Uint8Array(jpg)).ok, true);
  for (const f of [0.3, 0.9, 0.999]) {
    const r = Ingest.verifierJPEG(new Uint8Array(jpg.subarray(0, Math.floor(jpg.length * f))));
    assert.equal(r.ok, false);
    assert.equal(r.code, 'jpeg-tronque');
  }
  const r = Ingest.verifierJPEG(new Uint8Array(Buffer.from('ceci n\'est pas un JPEG')));
  assert.equal(r.code, 'pas-jpeg');
  assert.ok(r.action.length > 10);
});

test('lireExif : temps de pose, ouverture, ISO, focale, date, modèle', () => {
  const jpg = petitJPEG({ modele: 'Test', tempsPose: 1 / 4, ouverture: 2.8, iso: 3200, focale: 16, date: '2026:12:07 23:10:00' });
  const e = Ingest.lireExif(new Uint8Array(jpg));
  assert.equal(e.modele, 'Test');
  assert.equal(e.tempsPose, 0.25);
  assert.equal(e.ouverture, 2.8);
  assert.equal(e.iso, 3200);
  assert.equal(e.focale, 16);
  assert.equal(e.date, '2026:12:07 23:10:00');
  assert.deepEqual({ ...Ingest.lireExif(new Uint8Array(petitJPEG(null))) }, {});
});

test('dossier surveillé : nouveaux .jpg seulement, prêts quand la taille est stable sur deux lectures', () => {
  const etat = Ingest.demarrerSuivi([{ chemin: 'ancien.JPG', taille: 100 }, { chemin: 'notes.txt', taille: 5 }]);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'ancien.JPG', taille: 100 }])], []);
  // écriture en cours : la taille grandit
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 0 }])], []);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 1000 }])], []);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2000 }, { chemin: 'IMG_0002.CR2', taille: 9000 }])], []);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2000 }])], ['IMG_0002.JPG']);
  // une seule fois
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2000 }])], []);
  // fichier complété ou réécrit après coup : redonné une fois stable
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2500 }])], []);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2500 }])], ['IMG_0002.JPG']);
  // copie suspendue (JPEG tronqué) : relancé à la lecture suivante, relances comptées
  assert.equal(Ingest.relancer(etat, 'IMG_0002.JPG'), 1);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2500 }])], ['IMG_0002.JPG']);
  assert.equal(Ingest.relancer(etat, 'IMG_0002.JPG'), 2);
  assert.equal(Ingest.relancer(etat, 'inconnu.jpg'), 0);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_0002.JPG', taille: 2500 }])], ['IMG_0002.JPG']);
  // deux fichiers prêts ensemble : ordre naturel
  Ingest.suivre(etat, [{ chemin: 'IMG_10.jpg', taille: 5 }, { chemin: 'IMG_9.jpg', taille: 5 }]);
  assert.deepEqual([...Ingest.suivre(etat, [{ chemin: 'IMG_10.jpg', taille: 5 }, { chemin: 'IMG_9.jpg', taille: 5 }])], ['IMG_9.jpg', 'IMG_10.jpg']);
});

function sessionExemple() {
  const s = Session.creer('Essai', { pas: 1 });
  const hyper = (x) => Math.sqrt(1.5 * 1.5 + 1.6 * 1.6 * (x - 4.3) * (x - 4.3));
  [0, 1, 2, 3, 4, 5, 6].forEach((x, i) => {
    const mesure = {
      ok: true, hfr: { valeur: hyper(x), incertitude: 0.02, n: 30 },
      zones: { centre: { valeur: hyper(x) * 0.95, incertitude: 0.03, n: 20 }, bords: { valeur: hyper(x), incertitude: 0.03, n: 30 }, coins: { valeur: hyper(x - 0.5) * 1.1, incertitude: 0.04, n: 30 }, cellules: [] },
      fwhm: { valeur: 2, incertitude: 0.02, n: 15, beta: 2.5 }, comptes: { retenues: 30, acceptees: 120 }, fond: { niveau8bits: 32 }, diagnostics: []
    };
    s.poses.push({ id: 'p' + i, n: i + 1, fichier: `IMG_${i};.JPG`, position: x, statut: Session.statutDe(mesure), mesure, exif: { tempsPose: 2, iso: 1600, focale: 16 }, note: i === 2 ? 'nuage "léger"' : '' });
  });
  return s;
}

test('session : points de la courbe en V, exclusion, zone de référence', () => {
  const s = sessionExemple();
  assert.equal(Session.pointsV(s).length, 7);
  s.poses[6].exclue = true;
  s.poses[5].statut = 'erreur';
  assert.equal(Session.pointsV(s).length, 5);
  const c = Session.pointsV(s, 'coins');
  assert.ok(Math.abs(c[0].hfr - Math.sqrt(1.5 * 1.5 + 1.6 * 1.6 * 4.8 * 4.8) * 1.1) < 1e-9);
  // la courbe des coins est décalée de +0,5 : courbure de champ visible
  s.poses[6].exclue = false; s.poses[5].statut = 'ok';
  const vc = Fit.ajusterV(Session.pointsV(s, 'coins').map((p) => ({ x: p.x, y: p.hfr, s: p.s })));
  assert.ok(Math.abs(vc.x0 - 4.8) < 1e-3);
});

test('session : position proposée pour la prochaine pose', () => {
  const s = Session.creer('x', { pas: 2 });
  assert.equal(Session.prochainePosition(s, null), 0);
  s.poses.push({ position: 3 });
  assert.equal(Session.prochainePosition(s, null), 5);
  assert.equal(Session.prochainePosition(s, { cible: 4.337 }), 4.3);
});

test('export CSV (tableur français) et JSON aller-retour', () => {
  const s = sessionExemple();
  const csv = Session.versCSV(s);
  const lignes = csv.replace('﻿', '').trim().split('\r\n');
  assert.equal(lignes.length, 8);
  assert.match(lignes[0], /^n;fichier;position;hfr_px/);
  assert.match(lignes[1], /^1;"IMG_0;\.JPG";0,00;/);
  assert.match(lignes[3], /"nuage ""léger"""$/);
  const s2 = Session.depuisJSON(Session.versJSON(s));
  assert.notEqual(s2.id, s.id);
  assert.equal(s2.poses.length, 7);
  assert.equal(s2.poses[3].mesure.hfr.valeur, s.poses[3].mesure.hfr.valeur);
  assert.throws(() => Session.depuisJSON('{"a":1}'), /pas une session/);
  assert.throws(() => Session.depuisJSON('pas du json'), /illisible/);
});
