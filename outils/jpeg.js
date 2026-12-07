/* ===================================================================
 * Encodeur JPEG « baseline » minimal, sans dépendance.
 * Couleur YCbCr 4:4:4, tables de Huffman standard (norme JPEG, annexe K),
 * segment EXIF facultatif (temps de pose, ouverture, ISO, focale, date).
 * Sert au générateur d'images de test : produire de vrais fichiers .jpg,
 * avec les artefacts de compression, que l'application décode comme une
 * photo de l'appareil.
 * =================================================================== */
'use strict';

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
];

// Tables de quantification de référence (annexe K), dans l'ordre naturel.
const Q_LUM = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99
];
const Q_CHR = [
  17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99,
  24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99
];

// Tables de Huffman standard (luminance), utilisées pour les trois composantes.
const DC_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_VALS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const AC_VALS = [
  0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07,
  0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0,
  0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28,
  0x29, 0x2a, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49,
  0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89,
  0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
  0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5,
  0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
  0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8,
  0xf9, 0xfa
];

// Vérifie que la table AC couvre exactement les 162 symboles possibles.
(function verifierTables() {
  const attendus = new Set([0x00, 0xf0]);
  for (let r = 0; r < 16; r++) for (let s = 1; s <= 10; s++) attendus.add((r << 4) | s);
  const vus = new Set(AC_VALS);
  if (AC_VALS.length !== 162 || vus.size !== 162 || [...attendus].some((v) => !vus.has(v))) {
    throw new Error('Table de Huffman AC invalide');
  }
})();

function construireCodes(bits, vals) {
  const code = new Int32Array(256), taille = new Int32Array(256);
  let c = 0, k = 0;
  for (let l = 1; l <= 16; l++) {
    for (let i = 0; i < bits[l - 1]; i++) { code[vals[k]] = c; taille[vals[k]] = l; c++; k++; }
    c <<= 1;
  }
  return { code, taille };
}
const HDC = construireCodes(DC_BITS, DC_VALS);
const HAC = construireCodes(AC_BITS, AC_VALS);

function tableQualite(base, qualite) {
  const q = Math.max(1, Math.min(100, qualite | 0));
  const f = q < 50 ? 5000 / q : 200 - 2 * q;
  return base.map((v) => Math.max(1, Math.min(255, Math.floor((v * f + 50) / 100))));
}

// Cosinus de la DCT : C[u][x] = c(u)/2 · cos((2x+1)uπ/16)
const COS = new Float64Array(64);
for (let u = 0; u < 8; u++) {
  for (let x = 0; x < 8; x++) {
    COS[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) / 2 * Math.cos((2 * x + 1) * u * Math.PI / 16);
  }
}

class Ecrivain {
  constructor() { this.octets = []; this.acc = 0; this.n = 0; }
  octet(v) { this.octets.push(v & 0xff); }
  mot(v) { this.octet(v >> 8); this.octet(v); }
  bits(code, taille) {
    for (let i = taille - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((code >> i) & 1);
      this.n++;
      if (this.n === 8) {
        this.octet(this.acc);
        if (this.acc === 0xff) this.octet(0); // bourrage
        this.acc = 0; this.n = 0;
      }
    }
  }
  vider() { if (this.n > 0) this.bits((1 << (8 - this.n)) - 1, 8 - this.n); }
}

function categorie(v) { let a = Math.abs(v), c = 0; while (a) { c++; a >>= 1; } return c; }
function bitsValeur(v, c) { return v >= 0 ? v : v + (1 << c) - 1; }

// --- EXIF minimal (TIFF petit-boutiste) ---
function segmentExif(exif) {
  const entreesExif = [];
  if (exif.tempsPose) entreesExif.push({ tag: 0x829a, type: 5, rationnel: fraction(exif.tempsPose) });
  if (exif.ouverture) entreesExif.push({ tag: 0x829d, type: 5, rationnel: [Math.round(exif.ouverture * 10), 10] });
  if (exif.iso) entreesExif.push({ tag: 0x8827, type: 3, court: exif.iso });
  if (exif.date) entreesExif.push({ tag: 0x9003, type: 2, texte: exif.date });
  if (exif.focale) entreesExif.push({ tag: 0x920a, type: 5, rationnel: [Math.round(exif.focale * 10), 10] });
  entreesExif.sort((a, b) => a.tag - b.tag);
  const entreesIfd0 = [];
  if (exif.modele) entreesIfd0.push({ tag: 0x0110, type: 2, texte: exif.modele });
  entreesIfd0.push({ tag: 0x8769, type: 4, long: 0 }); // pointeur vers l'IFD EXIF (renseigné plus bas)

  // Disposition : en-tête (8) | IFD0 | données IFD0 | IFD EXIF | données EXIF
  const tailleIfd = (n) => 2 + 12 * n + 4;
  const tailleDonnees = (e) => {
    if (e.type === 2) { const l = e.texte.length + 1; return l > 4 ? l + (l & 1) : 0; }
    if (e.type === 5) return 8;
    return 0;
  };
  const off0 = 8;
  let offDonnees0 = off0 + tailleIfd(entreesIfd0.length);
  const offExif = offDonnees0 + entreesIfd0.reduce((s, e) => s + tailleDonnees(e), 0);
  let offDonneesExif = offExif + tailleIfd(entreesExif.length);
  const total = offDonneesExif + entreesExif.reduce((s, e) => s + tailleDonnees(e), 0);
  const buf = Buffer.alloc(total);
  buf.write('II', 0, 'latin1'); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(off0, 4);
  const ecrireIfd = (entrees, off, offD) => {
    buf.writeUInt16LE(entrees.length, off);
    let p = off + 2, d = offD;
    for (const e of entrees) {
      buf.writeUInt16LE(e.tag, p); buf.writeUInt16LE(e.type, p + 2);
      if (e.type === 2) {
        const l = e.texte.length + 1;
        buf.writeUInt32LE(l, p + 4);
        if (l <= 4) buf.write(e.texte, p + 8, 'latin1');
        else { buf.writeUInt32LE(d, p + 8); buf.write(e.texte, d, 'latin1'); d += l + (l & 1); }
      } else if (e.type === 3) {
        buf.writeUInt32LE(1, p + 4); buf.writeUInt16LE(e.court, p + 8);
      } else if (e.type === 4) {
        buf.writeUInt32LE(1, p + 4); buf.writeUInt32LE(e.tag === 0x8769 ? offExif : e.long, p + 8);
      } else if (e.type === 5) {
        buf.writeUInt32LE(1, p + 4); buf.writeUInt32LE(d, p + 8);
        buf.writeUInt32LE(e.rationnel[0], d); buf.writeUInt32LE(e.rationnel[1], d + 4); d += 8;
      }
      p += 12;
    }
    buf.writeUInt32LE(0, p);
  };
  ecrireIfd(entreesIfd0, off0, offDonnees0);
  ecrireIfd(entreesExif, offExif, offDonneesExif);
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), buf]);
}
function fraction(t) {
  if (t >= 1) return [Math.round(t * 10), 10];
  return [1, Math.round(1 / t)];
}

/**
 * Encode une image RGBA (Uint8Array/Uint8ClampedArray) en JPEG.
 * @returns {Buffer}
 */
function encoderJPEG(rgba, largeur, hauteur, qualite, exif) {
  const qL = tableQualite(Q_LUM, qualite || 92), qC = tableQualite(Q_CHR, qualite || 92);
  const w = new Ecrivain();
  w.mot(0xffd8); // SOI
  // APP0 JFIF
  w.mot(0xffe0); w.mot(16);
  for (const c of 'JFIF') w.octet(c.charCodeAt(0));
  w.octet(0); w.octet(1); w.octet(1); w.octet(0); w.mot(1); w.mot(1); w.octet(0); w.octet(0);
  if (exif) {
    const seg = segmentExif(exif);
    w.mot(0xffe1); w.mot(seg.length + 2);
    for (const b of seg) w.octet(b);
  }
  // DQT
  for (const [id, t] of [[0, qL], [1, qC]]) {
    w.mot(0xffdb); w.mot(67); w.octet(id);
    for (let i = 0; i < 64; i++) w.octet(t[ZIGZAG[i]]);
  }
  // SOF0
  w.mot(0xffc0); w.mot(17); w.octet(8); w.mot(hauteur); w.mot(largeur); w.octet(3);
  w.octet(1); w.octet(0x11); w.octet(0);
  w.octet(2); w.octet(0x11); w.octet(1);
  w.octet(3); w.octet(0x11); w.octet(1);
  // DHT (DC0, AC0)
  w.mot(0xffc4); w.mot(2 + 17 + DC_VALS.length + 17 + AC_VALS.length);
  w.octet(0x00); DC_BITS.forEach((b) => w.octet(b)); DC_VALS.forEach((v) => w.octet(v));
  w.octet(0x10); AC_BITS.forEach((b) => w.octet(b)); AC_VALS.forEach((v) => w.octet(v));
  // SOS
  w.mot(0xffda); w.mot(12); w.octet(3);
  w.octet(1); w.octet(0x00); w.octet(2); w.octet(0x00); w.octet(3); w.octet(0x00);
  w.octet(0); w.octet(63); w.octet(0);

  const bloc = [new Float64Array(64), new Float64Array(64), new Float64Array(64)];
  const tmp = new Float64Array(64), coef = new Int32Array(64);
  const predDC = [0, 0, 0];
  const tables = [qL, qC, qC];
  for (let by = 0; by < hauteur; by += 8) {
    for (let bx = 0; bx < largeur; bx += 8) {
      // Conversion RGB -> YCbCr, bords répliqués
      for (let y = 0; y < 8; y++) {
        const yy = Math.min(hauteur - 1, by + y);
        for (let x = 0; x < 8; x++) {
          const xx = Math.min(largeur - 1, bx + x), k = (yy * largeur + xx) * 4;
          const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
          bloc[0][y * 8 + x] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
          bloc[1][y * 8 + x] = -0.168736 * r - 0.331264 * g + 0.5 * b;
          bloc[2][y * 8 + x] = 0.5 * r - 0.418688 * g - 0.081312 * b;
        }
      }
      for (let c = 0; c < 3; c++) {
        const f = bloc[c], q = tables[c];
        // DCT séparable : lignes puis colonnes
        for (let y = 0; y < 8; y++) {
          for (let u = 0; u < 8; u++) {
            let s = 0;
            for (let x = 0; x < 8; x++) s += COS[u * 8 + x] * f[y * 8 + x];
            tmp[y * 8 + u] = s;
          }
        }
        for (let u = 0; u < 8; u++) {
          for (let v = 0; v < 8; v++) {
            let s = 0;
            for (let y = 0; y < 8; y++) s += COS[v * 8 + y] * tmp[y * 8 + u];
            coef[v * 8 + u] = Math.round(s / q[v * 8 + u]);
          }
        }
        // DC
        const dc = coef[0], diff = dc - predDC[c];
        predDC[c] = dc;
        const cat = categorie(diff);
        w.bits(HDC.code[cat], HDC.taille[cat]);
        if (cat) w.bits(bitsValeur(diff, cat), cat);
        // AC
        let zeros = 0;
        for (let i = 1; i < 64; i++) {
          const v = coef[ZIGZAG[i]];
          if (v === 0) { zeros++; continue; }
          while (zeros > 15) { w.bits(HAC.code[0xf0], HAC.taille[0xf0]); zeros -= 16; }
          const ca = categorie(v), sym = (zeros << 4) | ca;
          w.bits(HAC.code[sym], HAC.taille[sym]);
          w.bits(bitsValeur(v, ca), ca);
          zeros = 0;
        }
        if (zeros > 0) w.bits(HAC.code[0x00], HAC.taille[0x00]);
      }
    }
  }
  w.vider();
  w.mot(0xffd9); // EOI
  return Buffer.from(w.octets);
}

module.exports = { encoderJPEG };
