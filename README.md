# Assistant de mise au point sur étoile

Application web hors ligne qui mesure la netteté des étoiles (HFR, FWHM) sur des
poses de test et indique le meilleur réglage de la bague de mise au point. Elle
est conçue pour un appareil sans live view : Canon EOS 350D avec un
EF 16-35 mm f/2.8L III USM.

> **État : étape 1 sur 4.** Le noyau de mesure, le générateur d'images de test
> et les tests unitaires sont livrés et validés. L'interface vient à l'étape 2.

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | L'application, en un seul fichier. Les blocs `<script id="noyau-fit">` et `<script id="noyau-analyse">` contiennent tout le calcul, en fonctions pures, sans DOM. |
| `outils/generateur.js` | Générateur d'images synthétiques : profil de Moffat de FWHM connue, défocalisation, bruit, gradient, étoiles saturées, filé, pixels chauds. |
| `outils/jpeg.js` | Encodeur JPEG minimal, sans dépendance, utilisé par le générateur. |
| `tests/` | Tests unitaires et critères d'acceptation, lancés avec `node`. |
| `PARAMETRES.md` | Paramètres de mesure et leurs valeurs par défaut. |

## Tests

Node.js 18 ou plus récent, sans aucune dépendance :

```sh
node --test          # toute la suite (environ 1 min)
npm test             # identique
npm run test:rapide  # sans les séries d'images (quelques secondes)
```

Les tests chargent le code directement depuis `index.html` (`tests/charger.js`) :
ils portent sur le code réellement livré.

## Images de test

```sh
node outils/generateur.js --aide
node outils/generateur.js --sortie images-test --serie --cas
```

`--serie` écrit 9 poses (positions 0 à 8, optimum à 4,3). `--cas` écrit les cas
limites : sans étoile, ciel clair, tout saturé, filé, fichier tronqué, fichier
qui n'est pas une image.
