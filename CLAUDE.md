# CLAUDE.md — admin kinou

Interface d'administration de kinou (site des chefs op + outils internes de l'équipe) et **source des données du site** (`data/`).
HTML / CSS / JS vanilla (`index.html`, `assets/js/admin.js` + `assets/js/admin/*.js`, `assets/css/admin.css`), aucune dépendance. On parle à Gus en français,
en le tutoyant, simplement.

## ⚠ SLATE : on le quitte (Gus 02/12, TRÈS IMPORTANT, pour tous les Claude)
- **Slate ne sert qu'en tout dernier recours.** Le contrat peut s'arrêter sans préavis : tout ce qui dépend encore de Slate disparaîtra ce jour-là.
- **Toujours NOS copies d'abord** : notre CloudFront `d3toxii6rvamjf.cloudfront.net` (originaux `kinou/production/…` au même chemin que chez Slate, vignettes `thumbs/…-800|1600.webp`, films encodés `nous/…`). Slate (`images.slatecdn.net`, `d1ko11x0ybxl0h.cloudfront.net`, `kinou.slateapp.com`) seulement en **repli**, jamais comme seule source.
- **Aucune nouvelle fonction qui exige Slate.** N'écrire aucune nouvelle adresse Slate dans les données ; retrouver la copie chez nous (même chemin) plutôt que lire chez Slate. Avant d'ajouter une lecture chez Slate, demander à Gus.
- **Les adresses Slate DÉJÀ présentes dans les données restent (Gus 02/12) : ne jamais les supprimer ni les « nettoyer ».** Elles servent au sélecteur de source de l'admin (cinematographers : vidéos Amazon / Slate / Cloudflare bientôt) et de secours. On n'en ajoute pas de nouvelles ; le site, lui, lit nos copies d'abord.
- Quand on voit du Slate dans le code ou les données : le signaler à Gus et le noter dans `notes/FEUILLE-DE-ROUTE.md` (section « Quitter Slate ») au lieu de l'ignorer.

## Notes par tâche (ne lire que celle de ta tâche, et seulement le passage utile)
- `docs/video-club.md` : video club (`#/bibli`), bandes, bundles, partage d'un film, retouches, encodage et envoi des vidéos chez
  Amazon, vidéos jouées depuis notre CloudFront, images pas encore en ligne, filmothèque complète.
- `docs/website.md` : fiches des chefs op, « Modifier la sélection », home page, spotlight, fiction, contact ; règles de publication
  propres à ces pages (robots `link-films`, `fill-home`, films du robot).
- `docs/outils-internes.md` : accueil de l'admin, sorties fiction, festivals et nos sélections (prix → site), récupération, historique.
- `docs/hebergement.md` : branches, `SITE` / `SITE_VIEW`, lecture de Slate (fonctions du site, robot `askRobot`), connexion et droits,
  détail de la publication (`commit`, Annuler / Rétablir, enregistrements en arrière-plan).
- `ARCHITECTURE.md` : carte du code. `HISTORIQUE.md` : pourquoi c'est comme ça (chercher le mot-clé plutôt que tout lire).
  Format des données du site : `docs/donnees.md` du dépôt `site`.
- **À chaque changement** : la note de tâche concernée, une ligne datée en bas de `HISTORIQUE.md`, `ARCHITECTURE.md` si la structure
  change ; ce fichier seulement si une règle générale change.

## L'essentiel
- **Code sur `beta`** (`git checkout beta` avant tout), en ligne ~1 min après un push sur https://kinou-dop.github.io/admin/.
  **Données sur `main`** (`data/`), écrites par l'admin via l'API GitHub ; `main` contient aussi les robots (`.github/workflows/`,
  `tools/`, dont copie Slate → Amazon, encodage, vignettes).
- À chaque modification d'un JS ou de `admin.css` : lancer `sh tools/maj-version.sh` (met `?v=` à jour dans `index.html` ; l'admin
  bloque la publication tant qu'on n'a pas rechargé la nouvelle version).
- **Le JS est découpé par thème** (`assets/js/admin.js` = noyau, `assets/js/admin/*.js` = pages ; carte dans `ARCHITECTURE.md`).
  Ne lire que le fichier de la page travaillée, et seulement la fonction utile (grep, puis 50 à 150 lignes). Tout est dans la portée
  globale, chargé dans l'ordre de `index.html` : un nouveau fichier = une ligne `<script>` de plus (avant `routeur.js`).
- Publication : un seul commit par publication (`commit`), relu sur la dernière version ; **ne jamais écraser ce que les robots ou
  les autres pages ont écrit** (`robotFrom`, `awMerge`, `sharedMerge`) ; enregistrements automatiques par `soon(clé, fn, ms)`.
- Menu de l'admin : website ▸, video club, sorties fiction, festivals ▸, récupération, historique. Taper une lettre hors d'un
  champ écrit dans la recherche de la page (`input.find`).
- Données internes (bandes originales, mots de passe, notes, projets, `bibli/slate.json`) : dépôt privé `notes`, lues avec la clé
  de la personne connectée.

## Règles
- Dépôt **public** : aucune donnée privée ici (mails, contacts, notes, projets → dépôt privé `notes`), jamais de clé ni de secret.
- Ne jamais modifier les URLs Slate / CloudFront (images signées).
- `_headers` garde `Access-Control-Allow-Origin: *` sur `/data/*`.
- Tester dans un navigateur (Playwright, GitHub API simulée) avant de pousser. Commits en français. Pas de pull request sans demande.
