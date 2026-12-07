# Paramètres de mesure et valeurs par défaut

Ce document décrit les paramètres de l'analyse (bloc `noyau-analyse` de
`index.html`, objet `Analyse.DEFAUTS`) et de la courbe en V (bloc
`noyau-fit`). Les distances sont en pixels de l'image JPEG.

## Échelle adaptative

Le cahier des charges fixe les distances pour une étoile nette : disque HFR de
10 px, voisin à 15 px, bord à 20 px, fenêtre 21 × 21, taille maximale 400 px.
Loin de la mise au point, une étoile floue dépasse ces tailles. Les branches de
la courbe en V s'aplatiraient alors et x0 serait biaisé.

**Choix validé :** le rayon de mesure est adaptatif,
`R = max(rayonHFR, facteurRayon × HFR médian)`. Il est estimé en quelques
itérations sur les 50 étoiles non saturées les plus brillantes. Toutes les
distances du cahier sont multipliées par l'échelle `e = R / rayonHFR` (≥ 1),
et la taille maximale par `e²`. Près de la mise au point, `e = 1` : on
retrouve exactement les valeurs du cahier.

Conséquence : d'une pose à l'autre, R peut changer. Les poses proches de
l'optimum, qui fixent x0, sont toutes mesurées avec R = 10 px. Les poses très
floues, aux deux extrémités du V, sont mesurées avec un R plus grand des deux
côtés, ce qui ne biaise pas x0. Le réglage `rayonAdaptatif: false` impose un R
fixe.

## Détection et rejets

| Paramètre | Défaut | Rôle |
|---|---|---|
| `tuile` | 64 | Côté des tuiles du fond de ciel. Médiane et 1,4826 × MAD par tuile (un pixel sur 4), écrêtage symétrique à 3σ, filtre médian 3 × 3 sur la grille, interpolation bilinéaire. |
| `seuilSigma` | 5 | Seuil de détection : pixel > fond + k·σ. À baisser (4, voire 3) si trop peu d'étoiles, à monter si l'image est très bruitée. |
| `aireMin` | 3 | Taille minimale d'une composante (8-connexité), en pixels. Les pixels chauds isolés tombent en dessous. |
| `aireMax` | 400 | Taille maximale, multipliée par e². Écarte nébuleuses, halos et lumières parasites. |
| `niveauSaturation` | 250 | Un pixel dont un canal 8 bits atteint ce niveau est saturé : l'étoile est rejetée. |
| `plateauNiveau`, `plateauPixels` | 230, 2 | Saturation par plateau : plus de 2 px au niveau du pic (à 1 près), au-delà de 230. |
| `elongationMax` | 1,6 | Rapport des axes (moments d'ordre 2, plus 1/12 pour la taille du pixel). Au-delà, l'étoile est filée ou double. |
| `bordMin` | 20 | Distance minimale au bord, × e. L'anneau de fond local doit aussi tenir dans l'image. |
| `voisinMin` | 15 | Distance minimale au plus proche voisin, × e. Les pixels chauds ne comptent pas comme voisins. |
| `ponctualiteMax` | 0,55 | Une petite source (≤ 40 px) dont le pixel le plus brillant porte plus de 55 % du flux 3 × 3 est un pixel chaud. |
| `chromaMin` | 0,2 | Pixel chaud de la matrice de Bayer : dans une fenêtre de 5 × 5 px, le plus faible des excès de signal des trois canaux vaut moins de 0,2 fois le plus fort. Une étoile, même rouge (type M), reste au-dessus. Le critère ne s'applique qu'aux images en couleur. |
| `piqueRelatifMin` | 0,5 | Une source dont le HFR est inférieur à la moitié du HFR médian des étoiles brillantes est plus piquée que l'optique ne le permet : c'est un pixel chaud étalé par le dématriçage ou la compression. |
| Maximum local unique | — | Étoile double : un second maximum (image lissée 3 × 3) d'au moins 15 % du principal, séparé par une vallée de plus de la moitié de sa hauteur et de plus de 5σ. |
| `maxComposantes` | 100 000 | Au-delà, l'analyse s'arrête : image trop bruitée ou seuil trop bas. |
| `etoilesMin` | 3 | En dessous, la pose est en erreur et n'entre pas dans la courbe. Une ou deux « étoiles » isolées sont le plus souvent des résidus (pixel chaud, fragment de filé). La cause affichée est la cause de rejet dominante : saturation (≥ 80 % des 50 sources les plus brillantes), élongation, ou voisinage, bord et taille. |

## Mesures

| Paramètre | Défaut | Rôle |
|---|---|---|
| `demiFenetre` | 10 | Fenêtre du centroïde 21 × 21 (× e). Le centroïde est pondéré par une gaussienne de σ = max(1,5 ; R/3 ; rayon de la composante / 2), recentrée à chaque itération. Le bruit n'est pas écrêté : pas de biais vers le centre du pixel. |
| `iterCentroide` | 3 | Itérations du centroïde, avant et après l'estimation du fond local. |
| `rayonHFR` | 10 | Rayon R du disque de mesure. HFR = Σ I·r / Σ I. Les pixels du bord sont pondérés par la fraction couverte. Pour r < 3 px, r est la distance moyenne sur 4 × 4 sous-pixels (mesure sub-pixel). |
| Fond local | — | Médiane de l'anneau [R + 1 ; R + 1 + max(5, R/2)], soustraite avant le HFR. |
| `rayonAdaptatif`, `facteurRayon` | oui, 3 | Voir « Échelle adaptative ». |
| `nMeilleures` | 30 | N étoiles retenues : les N meilleures par rapport signal sur bruit. Le HFR affiché est leur médiane. Il en va de même pour chaque zone. |
| `nFWHM` | 15 | La FWHM est ajustée sur les 15 étoiles retenues les plus brillantes (Moffat 2D par Levenberg-Marquardt, repli gaussien). Le modèle est intégré sur le pixel (Gauss-Legendre 3 × 3) quand la FWHM est inférieure à 4 px. Au-delà, les pixels sont regroupés pour que la vignette ne dépasse pas 41 × 41. |

Rapport signal sur bruit d'une étoile : flux dans le disque / (σ du fond ×
√aire du disque). Le bruit de photons de l'étoile n'est pas compté, car le
gain du JPEG est inconnu. Le classement des étoiles n'en dépend pas.

Incertitude affichée : 1,2533 × (1,4826 × MAD) / √n, soit l'incertitude sur la
médiane de n valeurs.

## Zones

L'image est découpée en 3 × 3 cellules. **Centre** : la cellule du milieu.
**Bords** : les 4 cellules du milieu des côtés. **Coins** : les 4 cellules
d'angle. Chaque zone donne la médiane des N meilleures étoiles qu'elle
contient, et chaque cellule sa propre médiane (carte de courbure de champ).

## Courbe en V

Modèle : `HFR(x) = √(a² + b²·(x − x0)²)`, avec a > 0 et b > 0. Ajustement par
moindres carrés non linéaires pondérés (Levenberg-Marquardt), en partant de
plusieurs valeurs initiales de x0.

| Règle | Valeur |
|---|---|
| Poids d'une pose | 1 / (s² + (0,01·HFR)²), où s est l'incertitude sur la médiane. Le plancher de 1 % évite qu'une pose domine. |
| Incertitude sur x0 | √(covariance) × max(1, χ² réduit). Elle n'est jamais inférieure à celle des mesures. L'affichage est arrondi au dixième, avec un plancher de 0,05 repère. |
| Points requis | Au moins 5 poses, dont au moins 2 de chaque côté du minimum mesuré. Sinon, l'application dit dans quel sens continuer et de combien (un pas au-delà de la pose extrême du côté qui manque). |
| Optimum accepté | Seulement s'il tombe dans [xmin − pas ; xmax + pas]. |
| Pose de validation | Pose prise à l'optimum, à max(σx0 ; 0,1 pas) près. Le réglage est validé si son HFR ≤ 1,15·a + 2s. Sinon, l'application signale un jeu possible de la bague ou un ciel changeant. |
| Tendance | Mieux ou pire si l'écart avec la pose précédente dépasse max(2 × incertitude combinée ; 2 %). Sinon : stable. |

Conventions : x est la position de bague en repères (ici, des mm de ruban
gradué). Le réglage `sensInfini` vaut +1 si les positions croissantes vont
vers l'infini, −1 sinon. Il ne sert qu'au libellé « vers l'infini » ou
« vers le proche ».

## Dossier surveillé

| Règle | Valeur |
|---|---|
| Scrutation | Toutes les secondes. Le dossier choisi et ses sous-dossiers sont lus, sur 2 niveaux (dossiers datés d'EOS Utility). |
| Fichiers pris en compte | `.jpg` ou `.jpeg`, quelle que soit la casse. Les fichiers présents au démarrage de la surveillance sont ignorés. |
| Fichier prêt | Taille non nulle et identique sur deux lectures successives. |
| Copie suspendue | Un fichier « stable » mais tronqué (pas de marqueur de fin JPEG) est relu à chaque scrutation pendant 10 s. Ensuite, la pose apparaît en erreur. |
| Fichier complété ou réécrit | Si sa taille change après l'analyse, la même pose est réanalysée, sans doublon. |
