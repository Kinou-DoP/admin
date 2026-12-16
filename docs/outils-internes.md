# Accueil de l'admin, sorties fiction, festivals et sélections, récupération, historique (admin)

Note de tâche : à lire seulement quand la tâche touche ce sujet. Règles générales : `CLAUDE.md`.

- **Accueil de l'admin** (`#/`, `showHello`) : « Hello la Dream Team ! » + petit mot par ordre d'importance (`helloNews` : sorties de
  la semaine, dates de fiction trouvées / bandes-annonces, prix trouvés ces 3 derniers jours, « à vérifier » s'ils ne sont pas confirmés).
- **Sorties fiction** (`#/sorties`) : calendrier mois / semaine (page fiction + `notes/sorties/sorties.json` + films sans date de
  `projets.json`), bandes-annonces à voir (pastille), confirmer / masquer / ajouter une sortie. **Dates qui ne s'accordent pas** (Gus
  23/11, `sortConflicts`) : sources TMDB / Wikidata / AlloCiné (Claude) différentes, ou date confirmée (`human`) contredite par un robot
  → pastille + encadré « Date de sortie à vérifier » : « C'est cette date » / « Utiliser cette date » (date confirmée, autres dates
  retenues dans `seenDates`), « Garder la nôtre » ; une nouvelle date fait revenir l'alerte. Calendrier : date confirmée seule.
  Page fiction : `ficAlerts` compare toutes les sources, `datesSeen` = dates refusées (« Garder la nôtre »).
- **Festivals** : **dates** (`#/festivals`, `notes/festivals/festivals.json` ; ce que l'équipe a saisi n'est jamais modifié par le
  robot, désaccords = triangle orange) et **nos sélections** (`#/selections`, `notes/festivals/selections.json` : à vérifier ✓ / ✗,
  onglets « Toutes nos sélections » / « Récent », écartées en deux groupes « Pas nous » et « Doublons » (`dupOf` = version gardée,
  « Pas un doublon ») ; les prix confirmés vont tout seuls dans `info.awards` des films sur le site, `awardsSync`). **Prix sans film sur
  le site** (Gus 22/11) : triangle orange « ! » quand la trouvaille ne retrouve aucun film des fiches ni de la page fiction (`placed`,
  même rapprochement par le titre qu'`awardsSync`), catégorie **« Sans lien »**, bouton **« Relier à un film »** (`linkForm`, Gus 16/12 : la recherche est la fenêtre du video club `bibPicker` — filtres chef op / réal / prod…, plusieurs films de suite, films déjà sur une page seulement — au lieu d'un champ de texte ; un ou
  plusieurs films de la bibliothèque, autres trouvailles du même film reliées aussi) → `links: [{ page, slate, title }]` dans la
  trouvaille ; une trouvaille reliée ne va **que** sur ces films (`awFor`). `awApply` n'ajoute pas une ligne déjà écrite **à la main**
  autrement (`awSameText` : même année, même festival, sélection ↔ sélection, prix ↔ même nom de prix) et ne retire pas une ligne
  dont le texte est aussi celui d'une autre trouvaille confirmée (doublon écarté).
- **Récupération** (`#/recup`, `notes/projets/projets.json`) : statut de récupération par film, à relancer, par production, mails.
  **Lien projet ↔ films du video club** (Gus 02/12) : `films` de chaque projet = clés des films du video club (`s<numéro>`, comme `edits.json`), remplies par le robot `roles.yml` (notes, `tools/link-projets.mjs` : titre + chef op) ou corrigées ici (bloc « Films du video club » d'un projet : × pour retirer, « + Relier un film » = `bibPicker` ; `filmsBy: "human"` = le robot n'y touche plus ; `filmsAmbigu` = plusieurs choix possibles). Chaque ligne montre « N films au video club » ou « pas encore au video club » (filtre « Récupérés, pas encore au video club »). `projSave` garde `films` / `roles` de la dernière version du fichier (sauf lien modifié ici, `_fl`). Lu aussi par « Nos sélections » (`awProjFilms` : prix placé sur les films reliés, `placed`) et par les alertes de la page fiction (`ficAlerts`). **Films proches** : un projet sans film relié affiche en bouton sur sa ligne « Relier « film proche » » (le plus proche d'abord, « +N » = autres choix dans sa fiche) ; suggestions `filmsProches` du robot (même chef op, titre proche, jamais reliés tout seuls) ; un clic = lien à la main (`rcLinkFilm`), annulable. **Nos sélections → « Relier à un film »** (Gus 02/12) : le formulaire montre le projet de la trouvaille (`selProj`, `selProjInfo` : « récupération : Récupéré · 2 films au video club »), ses films du video club à choisir en un clic (ou « au video club, mais sur aucune fiche », « le prix s'y pose tout seul » pour un import), ses films proches s'il n'en a pas ; chaque résultat de recherche indique le projet du film ; l'ajout à la main montre l'état de chaque projet. Aucune adresse Slate.
- **Historique** : derniers commits des données (admin et notes) avec qui / quand / quoi.

**Prix sur un film sans fiche (16/12)** : « Relier à un film » (Nos sélections) accepte les films du video club présents sur aucune page ; le lien est `page: "vc"` et `awardsSync` écrit les prix dans `awards` du film (`data/bibli/edits.json`, `awVc`). **Import** : le projet k-recup déjà relié s'affiche en haut (« Changer » : détache l'ancien, popup pour le décocher « Récupéré »).
