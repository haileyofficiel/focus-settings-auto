/* Tests du générateur d'images et de l'encodeur JPEG. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('../outils/generateur.js');
const { encoderJPEG } = require('../outils/jpeg.js');

test('profil défocalisé : flux unitaire et intensité centrale E(rho)/(π·rho²)', () => {
  const fwhm = 2, beta = 2.5, alpha = G.alphaMoffat(fwhm, beta);
  for (const rho of [0, 4, 12]) {
    const t = G.tableProfil(fwhm, beta, rho);
    let f = 0;
    for (let i = 0; i < t.P.length; i++) f += t.P[i] * 2 * Math.PI * (i * t.dr) * t.dr;
    assert.ok(Math.abs(f - 1) < 1e-3, `flux ${f}`);
    if (rho > 0) {
      // au centre du disque : flux de Moffat contenu dans le rayon rho, réparti sur π·rho²
      const E = 1 - Math.pow(1 + rho * rho / (alpha * alpha), 1 - beta);
      assert.ok(Math.abs(t.P[0] * Math.PI * rho * rho / E - 1) < 0.01, `centre ${t.P[0]}`);
    }
  }
});

test('champ reproductible avec la même graine', () => {
  const a = G.genererChamp({ largeur: 300, hauteur: 200, nEtoiles: 10, graine: 4 });
  const b = G.genererChamp({ largeur: 300, hauteur: 200, nEtoiles: 10, graine: 4 });
  assert.deepEqual(Buffer.from(a.rgba.buffer), Buffer.from(b.rgba.buffer));
  assert.equal(a.etoiles.length, 10 + 10);
});

test('JPEG : structure valide (SOI, DQT, SOF0, DHT, SOS, EOI) et EXIF lisible', () => {
  const ch = G.genererChamp({ largeur: 333, hauteur: 211, nEtoiles: 20, graine: 1 });
  const jpg = encoderJPEG(ch.rgba, 333, 211, 90, { tempsPose: 2.5, ouverture: 2.8, iso: 1600, focale: 16, date: '2026:12:07 22:00:00' });
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  assert.equal(jpg.readUInt16BE(jpg.length - 2), 0xffd9);
  const marqueurs = [];
  let p = 2;
  while (p < jpg.length) {
    const m = jpg.readUInt16BE(p);
    marqueurs.push(m);
    if (m === 0xffda) break;
    p += 2 + jpg.readUInt16BE(p + 2);
  }
  for (const m of [0xffe0, 0xffe1, 0xffdb, 0xffc0, 0xffc4, 0xffda]) assert.ok(marqueurs.includes(m), m.toString(16));
  // dimensions dans SOF0
  const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]));
  assert.equal(jpg.readUInt16BE(sof + 5), 211);
  assert.equal(jpg.readUInt16BE(sof + 7), 333);
  // EXIF : temps de pose 2,5 s = 25/10
  const exif = jpg.indexOf(Buffer.from('Exif\0\0', 'latin1'));
  const tiff = exif + 6;
  const ifd0 = tiff + jpg.readUInt32LE(tiff + 4);
  const n0 = jpg.readUInt16LE(ifd0);
  let offExif = null;
  for (let i = 0; i < n0; i++) if (jpg.readUInt16LE(ifd0 + 2 + 12 * i) === 0x8769) offExif = jpg.readUInt32LE(ifd0 + 2 + 12 * i + 8);
  const ifd = tiff + offExif, n = jpg.readUInt16LE(ifd);
  let temps = null;
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + 12 * i;
    if (jpg.readUInt16LE(e) === 0x829a) { const o = tiff + jpg.readUInt32LE(e + 8); temps = jpg.readUInt32LE(o) / jpg.readUInt32LE(o + 4); }
  }
  assert.equal(temps, 2.5);
});

test('ligne de commande : série et cas limites', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-'));
  execFileSync(process.execPath, [path.join(__dirname, '..', 'outils', 'generateur.js'), '--sortie', dossier, '--serie', '--cas', '--largeur', '400', '--hauteur', '300'], { stdio: 'pipe' });
  const f = fs.readdirSync(dossier);
  assert.equal(f.filter((n) => /^pose_\d\d_x\d\.jpg$/.test(n)).length, 9);
  for (const n of ['cas_sans_etoile.jpg', 'cas_ciel_clair.jpg', 'cas_tout_sature.jpg', 'cas_file.jpg', 'cas_corrompu.jpg', 'cas_pas_une_image.jpg']) assert.ok(f.includes(n), n);
  fs.rmSync(dossier, { recursive: true, force: true });
});
