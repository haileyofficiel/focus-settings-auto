/* Service worker : met l'application en cache pour qu'elle fonctionne sans
 * réseau après le premier chargement. Il ne contacte que l'origine de la page
 * (ses propres fichiers) et n'envoie aucune donnée. */
'use strict';
const VERSION = 'assistant-map-v1';
const FICHIERS = ['./', './index.html', './manifest.webmanifest', './icone.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord pour les fichiers de l'application (mise à jour immédiate
// quand le serveur répond), cache sinon. Aucune requête vers d'autres origines.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then((rep) => {
      if (rep && rep.ok) { const copie = rep.clone(); caches.open(VERSION).then((c) => c.put(req, copie)); }
      return rep;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
