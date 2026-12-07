# Assistant de mise au point sur étoile

Application web hors ligne qui mesure la netteté des étoiles (HFR, FWHM) sur des
poses de test et indique le meilleur réglage de la bague de mise au point. Elle
est conçue pour un appareil sans live view : Canon EOS 350D avec un
EF 16-35 mm f/2.8L III USM.

L'application tient dans un seul fichier (`index.html`). Elle ne fait aucune
requête réseau : les photos ne quittent pas l'ordinateur.

## Lancer l'application

Il faut Python 3 (pour un petit serveur local) et Chrome ou Edge.

```sh
cd focus-settings-auto
python -m http.server 8000        # sous Windows : py -m http.server 8000
```

Ouvrez ensuite **http://localhost:8000** dans Chrome ou Edge.

Pourquoi un serveur local ? Le navigateur réserve deux fonctions aux pages
servies en `http://localhost` ou en `https` :

- la surveillance d'un dossier (mode A) ;
- le fonctionnement hors ligne (service worker).

Ouvrir `index.html` d'un double-clic fonctionne pour l'import manuel, mais sans
ces deux fonctions garanties.

**Hors ligne.** Après un premier chargement, l'application reste en cache :
elle s'ouvre et fonctionne sans réseau. Chrome et Edge peuvent aussi
l'« installer » (icône dans la barre d'adresse) pour l'ouvrir comme une
application.

## Déroulé d'une séance

1. **Réglez l'appareil** :
   - f/2,8, ISO 1600 à 3200, pose de 1 à 4 s, retardateur 2 s ;
   - RAW+JPEG, car l'application lit le JPEG ;
   - visez une région du ciel riche en étoiles.
2. **Repérez la position de la bague** sur le ruban gradué. Saisissez-la dans
   « Position de la prochaine pose ». L'unité, appelée « repère » dans
   l'application, est le millimètre du ruban.
3. **Faites arriver les photos**, au choix :
   - *Dossier surveillé* (Chrome/Edge) : « Surveiller un dossier », puis
     choisissez le dossier où EOS Utility enregistre les photos (ses
     sous-dossiers datés sont lus aussi). Chaque nouveau `.JPG` est analysé
     dès que sa copie est terminée. Les photos déjà présentes sont ignorées.
   - *Import manuel* : « Importer des photos », ou glisser-déposer les JPEG
     sur la page. Plusieurs fichiers sont pris dans l'ordre de leurs noms.
4. **Suivez la consigne** en haut de l'écran, par exemple :
   - « Tournez de +1 repère vers l'infini » ;
   - « Dépassé : revenez de 1,2 repère » ;
   - « Mise au point trouvée à 4,3 ± 0,1 ».

   La position suivante est préremplie : la position précédente plus le pas,
   ou la position conseillée. Corrigez-la si vous avez tourné autrement.
5. **Pose de validation.** Réglez la bague sur l'optimum et faites une
   dernière pose. Si son HFR est conforme au minimum de la courbe,
   l'application affiche « Réglage validé ». Sinon, elle signale un jeu de la
   bague ou un ciel changeant.

Il faut au moins 5 poses, dont 2 de chaque côté du minimum. Avec un pas bien
choisi, 6 à 8 poses suffisent.

## Écran

| Zone | Contenu |
|---|---|
| Consigne | Une phrase : quoi faire maintenant, et le détail en dessous. |
| Dernière pose | Agrandissement de l'étoile la plus brillante retenue, HFR en grand, tendance (▼ mieux, ▲ pire, = stable), HFR par zone, FWHM, nombre d'étoiles, fond de ciel, EXIF. « Voir l'image » montre la photo avec les étoiles retenues (cercles épais) et rejetées (croix). « Profil de l'étoile » trace le profil radial et l'ajustement. |
| Courbe en V | HFR selon la position, avec barres d'incertitude, courbe ajustée, optimum et sa bande d'incertitude, et triangle de la position conseillée. La légende donne l'optimum par zone (courbure de champ). |
| Tableau | Une ligne par pose : position modifiable, HFR global et par zone, FWHM, étoiles retenues / mesurables, statut. « Exclure » retire une pose de la courbe sans la supprimer. Un clic sur une ligne affiche cette pose. |

Le curseur « Lum. » baisse la luminosité de toute l'interface. Seul du rouge
est utilisé, sans blanc ni bleu.

Les sélecteurs de fichiers et de dossiers sont dessinés par le système
d'exploitation : l'application ne peut pas les assombrir. Ils peuvent donc
s'afficher en clair. Avec le dossier surveillé, on ne les ouvre qu'une fois
par séance.

## Réglages

| Réglage | Défaut | Rôle |
|---|---|---|
| Pas | 1 repère | Écart entre deux poses de balayage. Choisissez-le pour que le HFR change nettement d'une pose à l'autre (au 16 mm : environ 1 mm de ruban). |
| Sens vers l'infini | positions croissantes | Sert seulement au libellé « vers l'infini » ou « vers le proche ». |
| Zone de référence | image entière | La courbe et la consigne peuvent porter sur le centre, les bords ou les coins. |
| N étoiles | 30 | Le HFR affiché est la médiane des N meilleures étoiles, classées par rapport signal sur bruit. |
| Seuil de détection | 5 σ | À baisser (4, voire 3) si trop peu d'étoiles sont trouvées. |
| Rayon adaptatif | oui | Agrandit le disque de mesure pour les étoiles très floues (voir `PARAMETRES.md`). |
| Afficher les étoiles | oui | Cercles et croix sur l'image. |

Le nom, la focale et les notes de la session se règlent dans « Sessions ». La
focale est reprise de l'EXIF si elle est vide. La même fenêtre exporte la
session en CSV (tableur français : `;` et virgule décimale) ou en JSON, et
réimporte un JSON. Les sessions sont enregistrées dans le navigateur
(IndexedDB) et retrouvées au rechargement. Les photos, elles, ne sont pas
conservées : seules les mesures le sont.

## Navigateurs

| | Import manuel | Dossier surveillé | Hors ligne |
|---|---|---|---|
| Chrome, Edge (récents) | oui | oui | oui |
| Firefox, Safari | oui (non testé ici) | non (API absente) | oui (non testé ici) |

## Erreurs

Chaque problème est signalé par un message et une action conseillée, sans
interrompre la séance :

- fichier incomplet ou qui n'est pas un JPEG ;
- aucune étoile ;
- ciel trop clair ;
- étoiles toutes saturées ;
- étoiles filées ;
- signal faible ;
- trop de sources.

Une pose en erreur n'entre pas dans la courbe.

## Contenu du dépôt

| Fichier | Rôle |
|---|---|
| `index.html` | L'application. Les blocs `<script id="noyau-…">` contiennent tout le calcul, en fonctions pures, sans DOM : `noyau-fit` (ajustements, courbe en V, consignes), `noyau-analyse` (détection, mesures), `noyau-ingest` (contrôle JPEG, EXIF, dossier surveillé), `noyau-session` (sessions, exports). Le worker d'analyse est construit à partir de ces blocs. |
| `sw.js`, `manifest.webmanifest`, `icone.svg` | Fonctionnement hors ligne et installation. |
| `PARAMETRES.md` | Paramètres de mesure, valeurs par défaut et règles de la courbe en V. |
| `outils/generateur.js` | Générateur d'images synthétiques : profil de Moffat de FWHM connue, défocalisation, bruit, gradient, étoiles saturées, filé, pixels chauds. |
| `outils/jpeg.js` | Encodeur JPEG minimal, sans dépendance, utilisé par le générateur. |
| `outils/verifier-interface.js` | Vérification de l'interface dans Chromium (Playwright). |
| `tests/` | Tests unitaires et critères d'acceptation. |

## Tests

Node.js 18 ou plus récent, sans dépendance :

```sh
node --test          # toute la suite (environ 1 min)
npm run test:rapide  # sans les séries d'images (quelques secondes)
```

Les tests chargent le code directement depuis `index.html`
(`tests/charger.js`) : ils portent sur le code réellement livré.

Vérification de l'interface dans un vrai navigateur (Playwright et Chromium
requis) :

```sh
node outils/generateur.js --sortie images-test --serie --cas
node outils/verifier-interface.js [--captures dossier]
```

Elle importe la série de 9 poses, puis contrôle :

- la consigne et le temps par image ;
- la pose de validation ;
- les fenêtres et les exports ;
- le thème rouge, pixel par pixel ;
- les cas d'erreur ;
- un dossier surveillé simulé, y compris une copie interrompue ;
- la persistance et le fonctionnement hors ligne ;
- l'absence de requête réseau.

## Images de test

```sh
node outils/generateur.js --aide
```

`--serie` écrit 9 poses (positions 0 à 8, optimum à 4,3). `--cas` écrit les cas
limites : sans étoile, ciel clair, tout saturé, filé, fichier tronqué, fichier
qui n'est pas une image.
