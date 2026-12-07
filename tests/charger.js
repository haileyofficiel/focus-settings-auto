/* Charge les blocs « noyau-* » de index.html dans un contexte Node isolé :
 * les tests portent ainsi sur le code réellement livré dans la page. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let cache = null;
function chargerNoyau() {
  if (cache) return cache;
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const contexte = vm.createContext({ console, performance });
  for (const id of ['noyau-fit', 'noyau-analyse', 'noyau-ingest', 'noyau-session']) {
    const m = html.match(new RegExp('<script[^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</script>'));
    if (!m) throw new Error('bloc ' + id + ' introuvable dans index.html');
    vm.runInContext(m[1], contexte, { filename: 'index.html#' + id });
  }
  cache = { Fit: contexte.Fit, Analyse: contexte.Analyse, Ingest: contexte.Ingest, Session: contexte.Session };
  return cache;
}
module.exports = { chargerNoyau };
