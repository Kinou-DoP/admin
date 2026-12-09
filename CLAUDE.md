# CLAUDE.md — admin kinou (branche `main`)

**Ce fichier n'est qu'un renvoi : les consignes à jour sont dans le CLAUDE.md de la branche `beta`.**
Lire `git fetch origin beta && git show origin/beta:CLAUDE.md` avant toute chose.

- **Code de l'admin : sur `beta`** (`git checkout beta`), en ligne sur https://kinou-dop.github.io/admin/ (GitHub Pages).
- **Sur `main` : seulement les données (`data/`) et les robots (`.github/workflows/`, `tools/`).**
  Les robots (encodage, copie Slate → Amazon, films reliés…) ne tournent que depuis `main` (accès Amazon réservé à `main`).
- **Netlify n'est plus utilisé** (bloqué depuis octobre 2026) : `netlify.toml` et toute mention de crédits Netlify sont périmés.
  Le site beta est sur GitHub Pages et Cloudflare Pages (voir le CLAUDE.md de `beta` du repo `site`).
- Messages de commit en français. Ne jamais commiter de token ni de secret.
