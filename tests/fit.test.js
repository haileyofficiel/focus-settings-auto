/* Tests du module fit : algèbre, Levenberg-Marquardt, profils, courbe en V, consignes. */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerNoyau } = require('./charger.js');
const G = require('../outils/generateur.js');
const { Fit } = chargerNoyau();

test('resoudre et inverser une petite matrice', () => {
  const A = [4, 1, 2, 1, 3, 0, 2, 0, 5];
  const x = Fit.resoudre(A, [7, 4, 7], 3);
  assert.ok(Math.abs(x[0] - 1) < 1e-12 && Math.abs(x[1] - 1) < 1e-12 && Math.abs(x[2] - 1) < 1e-12);
  const inv = Fit.inverser(A, 3);
  // A · A⁻¹ = I
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += A[i * 3 + k] * inv[k * 3 + j];
    assert.ok(Math.abs(s - (i === j ? 1 : 0)) < 1e-12);
  }
  assert.equal(Fit.resoudre([1, 2, 2, 4], [1, 2], 2), null, 'matrice singulière');
});

test('Levenberg-Marquardt : décroissance exponentielle', () => {
  const xs = [0, 1, 2, 3, 4, 5, 6, 7], ys = xs.map((x) => 3 * Math.exp(-0.4 * x) + 0.5);
  const f = (p) => {
    const r = new Float64Array(xs.length), J = new Float64Array(xs.length * 3);
    xs.forEach((x, i) => {
      const e = Math.exp(-p[1] * x);
      r[i] = p[0] * e + p[2] - ys[i];
      J[i * 3] = e; J[i * 3 + 1] = -p[0] * x * e; J[i * 3 + 2] = 1;
    });
    return { r, J };
  };
  const res = Fit.levenbergMarquardt(f, [1, 1, 0]);
  assert.ok(res.converge);
  assert.ok(Math.abs(res.p[0] - 3) < 1e-6 && Math.abs(res.p[1] - 0.4) < 1e-6 && Math.abs(res.p[2] - 0.5) < 1e-6);
});

// Vignette d'une étoile de Moffat intégrée sur le pixel (rendu du générateur)
function vignetteMoffat(fwhm, beta, xc, yc, cote, flux) {
  const t = G.tableProfil(fwhm, beta, 0);
  const v = new Float64Array(cote * cote);
  const n = 8;
  for (let j = 0; j < cote; j++) for (let i = 0; i < cote; i++) {
    let s = 0;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const dx = i - 0.5 + (a + 0.5) / n - xc, dy = j - 0.5 + (b + 0.5) / n - yc;
      const r = Math.sqrt(dx * dx + dy * dy), k = r / t.dr, i0 = Math.floor(k);
      s += i0 < t.P.length - 1 ? t.P[i0] * (1 - (k - i0)) + t.P[i0 + 1] * (k - i0) : 0;
    }
    v[j * cote + i] = flux * s / (n * n);
  }
  return v;
}

test('ajustement de Moffat sans bruit : FWHM et β retrouvés (sous-pixel, intégré sur le pixel)', () => {
  for (const [fwhm, beta] of [[1.4, 2.5], [2, 3], [3, 4.5], [5, 2]]) {
    const cote = 2 * Math.ceil(3 * fwhm) + 1, c = (cote - 1) / 2;
    const v = vignetteMoffat(fwhm, beta, c + 0.31, c - 0.22, cote, 1000);
    const a = Fit.ajusterMoffat(v, cote, cote, { x: c, y: c, A: v[Math.round(c) * cote + Math.round(c)], fwhm: fwhm * 1.3, beta: 3 });
    assert.ok(a && a.converge, 'convergence');
    assert.ok(Math.abs(a.fwhm / fwhm - 1) < 0.01, `FWHM ${a.fwhm} pour ${fwhm}`);
    assert.ok(Math.abs(a.beta - beta) < 0.1 * beta, `β ${a.beta} pour ${beta}`);
    assert.ok(Math.abs(a.x - (c + 0.31)) < 0.01 && Math.abs(a.y - (c - 0.22)) < 0.01, 'position');
  }
});

test('repli gaussien quand le profil est gaussien (β → ∞)', () => {
  const cote = 15, c = 7, s = 1.2;
  const v = new Float64Array(cote * cote);
  for (let j = 0; j < cote; j++) for (let i = 0; i < cote; i++) {
    let t = 0;
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
      const dx = i - 0.5 + (a + 0.5) / 6 - c, dy = j - 0.5 + (b + 0.5) / 6 - c;
      t += Math.exp(-(dx * dx + dy * dy) / (2 * s * s));
    }
    v[j * cote + i] = 100 * t / 36;
  }
  const a = Fit.mesurerFWHM(v, cote, cote, { x: c, y: c, A: 100, fwhm: 3, beta: 3 });
  assert.ok(a, 'mesure');
  assert.ok(Math.abs(a.fwhm / (s * Fit.FWHM_GAUSS) - 1) < 0.02, `FWHM ${a.fwhm}`);
});

test('courbe en V sans bruit : a, b, x0 exacts', () => {
  const a = 1.5, b = 1.8, x0 = 4.3;
  const pts = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((x) => ({ x, y: Math.sqrt(a * a + b * b * (x - x0) * (x - x0)), s: 0.02 }));
  const v = Fit.ajusterV(pts);
  assert.ok(Math.abs(v.x0 - x0) < 1e-6 && Math.abs(v.a - a) < 1e-6 && Math.abs(v.b - b) < 1e-6);
  assert.ok(v.dansPlage);
});

test('courbe en V bruitée : x0 dans l\'incertitude, a > 0', () => {
  const al = G.creerAlea(42);
  let horsIncertitude = 0;
  const essais = 200;
  for (let k = 0; k < essais; k++) {
    const a = 1 + al.u(), b = 0.8 + 2 * al.u(), x0 = 3 + 2 * al.u(), sig = 0.04;
    const pts = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((x) => {
      const y = Math.sqrt(a * a + b * b * (x - x0) * (x - x0));
      return { x, y: y * (1 + sig * al.gauss()), s: y * sig };
    });
    const v = Fit.ajusterV(pts);
    assert.ok(v && v.a > 0 && v.b > 0);
    if (Math.abs(v.x0 - x0) > 2 * v.sx0) horsIncertitude++;
  }
  // à 2σ, environ 5 % des essais sortent de l'intervalle
  assert.ok(horsIncertitude < 0.12 * essais, `${horsIncertitude} essais hors de ±2σ`);
});

test('courbe en V : moins de 3 points ou une seule position -> null', () => {
  assert.equal(Fit.ajusterV([{ x: 1, y: 2 }, { x: 2, y: 1 }]), null);
  assert.equal(Fit.ajusterV([{ x: 1, y: 2 }, { x: 1, y: 1 }, { x: 1, y: 3 }]), null);
});

const hyper = (x, x0 = 4.3, a = 1.5, b = 1.6) => Math.sqrt(a * a + b * b * (x - x0) * (x - x0));

test('consigne : session vide puis première pose', () => {
  assert.equal(Fit.conseiller([], { pas: 1 }).etat, 'vide');
  const c = Fit.conseiller([{ x: 0, hfr: 6 }], { pas: 1, sensInfini: 1 });
  assert.equal(c.etat, 'exploration');
  assert.equal(c.message, "Tournez de +1 repère vers l'infini");
  assert.equal(c.cible, 1);
});

test('consigne : sens de rotation inversé', () => {
  const c = Fit.conseiller([{ x: 0, hfr: 6 }], { pas: 2, sensInfini: -1 });
  assert.equal(c.message, 'Tournez de +2 repères vers le proche');
});

test('consigne : le minimum n\'est pas encore encadré -> continuer dans le même sens', () => {
  const poses = [0, 1, 2, 3].map((x) => ({ x, hfr: hyper(x) }));
  const c = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
  assert.equal(c.etat, 'exploration');
  assert.equal(c.cible, 4);
  assert.match(c.message, /^Tournez de \+1 repère vers l'infini/);
});

test('consigne : un seul point après le minimum -> encore un pas du même côté', () => {
  const poses = [1, 2, 3, 4, 5].map((x) => ({ x, hfr: hyper(x, 3.8) }));
  const c = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
  assert.equal(c.etat, 'exploration');
  assert.equal(c.cible, 6);
  assert.match(c.detail, /Optimum provisoire vers 3,8/);
});

test('consigne : courbe complète -> position optimale, sens et amplitude', () => {
  const poses = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, hfr: hyper(x), s: 0.02 }));
  const c = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
  assert.equal(c.etat, 'trouve');
  assert.match(c.message, /^Mise au point trouvée à 4,3 ± 0,\d+$/);
  // dernière pose à 6, on venait de 5 : l'optimum est derrière
  assert.match(c.detail, /^Dépassé : revenez de 1,7 repère vers le proche/);
  assert.ok(Math.abs(c.cible - 4.3) < 1e-6);
});

test('consigne : approche dans le sens de marche', () => {
  const poses = [7, 6, 0, 1, 2, 3].map((x) => ({ x, hfr: hyper(x), s: 0.02 }));
  const c = Fit.conseiller(poses, { pas: 1, sensInfini: -1 });
  assert.equal(c.etat, 'trouve');
  assert.match(c.detail, /^Tournez de \+1,3 repère vers le proche/);
});

test('consigne : pose de validation sur l\'optimum', () => {
  const poses = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, hfr: hyper(x), s: 0.02 }));
  poses.push({ x: 4.3, hfr: 1.52, s: 0.02 });
  const c = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
  assert.equal(c.etat, 'valide');
  assert.match(c.detail, /^Réglage validé/);
  // validation ratée (bague qui a bougé)
  poses[poses.length - 1] = { x: 4.3, hfr: 2.4, s: 0.02 };
  const d = Fit.conseiller(poses, { pas: 1, sensInfini: 1 });
  assert.equal(d.etat, 'trouve');
  assert.match(d.detail, /jeu de la bague/);
});

test('tendance entre deux poses', () => {
  assert.equal(Fit.tendance({ hfr: 3, s: 0.05 }, { hfr: 2.5, s: 0.05 }), 'mieux');
  assert.equal(Fit.tendance({ hfr: 2.5, s: 0.05 }, { hfr: 3, s: 0.05 }), 'pire');
  assert.equal(Fit.tendance({ hfr: 2.5, s: 0.1 }, { hfr: 2.55, s: 0.1 }), 'stable');
  assert.equal(Fit.tendance(null, { hfr: 2 }), null);
});

test('formatage des nombres à la française', () => {
  assert.equal(Fit.formaterNombre(4.3), '4,3');
  assert.equal(Fit.formaterNombre(2), '2');
  assert.equal(Fit.formaterNombre(0.25, 2), '0,25');
  assert.equal(Fit.formaterNombre(-0.04), '0');
});
