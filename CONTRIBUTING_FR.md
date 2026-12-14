# Contribuer à ArcadeMatrix Sign Studio

🇬🇧 [English](CONTRIBUTING.md) | 🇫🇷 **Français** | 🇪🇸 [Español](CONTRIBUTING_ES.md)

Les contributions de nouvelles enseignes vectorielles authentiques d'éditeurs de jeux vidéo, de salles d'arcade (Game Centers) ou de consoles — ainsi que les améliorations de shaders, du vectoriseur et du Studio — sont les bienvenues !

---

## 1. Ajouter une Nouvelle Enseigne Vectorielle (`SVG 2D` + `recipe.json`)

Il suffit de fournir un **fichier `.svg` 2D plat** propre et un court **`recipe.json`**. N'intégrez **aucun** flou, ombre portée ni perspective 3D dans le SVG : l'engine calcule automatiquement le halo néon EDT, les roues de fibre optique, les reflets chrome et l'extrusion 3D à n'importe quelle résolution HUB75.

1. Créez un dossier `signs/<categorie>/<slug>/` où :
   - `<categorie>` vaut `arcade_jp`, `publishers` ou `consoles` (exclusivement l'univers jeu vidéo, arcade, shmup et consoles).
   - `<slug>` respecte `^[a-z0-9][a-z0-9_-]{1,47}$` (ex. `capcom_cps3`).
2. Ajoutez `logo.svg` (formes vectorielles pures `<path>`, `<polygon>`, `<rect>`, `<circle>`, `<ellipse>` — aucune image bitmap `<image>` embarquée ni balise `<text>` dépendante d'une police système : vectorisez les textes en tracés).
   - Attributs optionnels : `data-group="0..3"` choisit le circuit de ballast magnétique (`G0..G3`), et `fill-rule="evenodd"` évide proprement les contre-formes (`A`, `O`, `R`, `B`, kanjis/katakanas).
3. Ajoutez `recipe.json` avec les métadonnées **trilingues (`en`, `fr`, `es`)** `title` et `tech` :
   ```json
   {
     "id": "example_arcade",
     "category": "publishers",
     "tab": "Example Arcade",
     "title": {
       "en": "EXAMPLE ARCADE — OFFICIAL NEON SIGN",
       "fr": "EXAMPLE ARCADE — ENSEIGNE NÉON OFFICIELLE",
       "es": "EXAMPLE ARCADE — RÓTULO NEÓN OFICIAL"
     },
     "tech": {
       "en": "Dual-circuit glass neon + contour fiber optics",
       "fr": "Néon verre double circuit + fibre optique de contour",
       "es": "Neón de vidrio doble circuito + fibra óptica de contorno"
     },
     "fiberStyle": "contour",
     "wheelMode": "rainbow",
     "default3d": "2d",
     "neonColor": "#00c8ff",
     "chrome": false,
     "bgBox": null,
     "tags": ["publishers", "arcade"]
   }
   ```
4. Compilez `_catalog/` et lancez la suite de tests :
   ```bash
   npm run build:catalog
   npm test
   ```
   *(Même si une PR modifie uniquement `signs/**` depuis l'interface web GitHub, le workflow `update_catalog_and_pages.yml` recompilera automatiquement `_catalog/` lors du merge sur `main`.)*

---

## 2. Garde-Fous d'Architecture & Qualité (Vérifiés en CI)

`tests/architecture_fitness.test.mjs` bloque automatiquement toute dérive sur chaque Pull Request :

- **Zéro Dépendance Externe Runtime** : Conservez `package.json` sans `dependencies` externes afin que le Studio s'exécute à l'identique sur GitHub Pages, avec Node.js 22+ et dans l'image Docker Alpine.
- **Budgets Anti-God-File** :
  - Chaque module `src/**/*.js` doit rester `<= 420` lignes.
  - Chaque script `cli/**/*.mjs` doit rester `<= 250` lignes.
- **Noyau Isomorphe Pur** : `src/domain/` et `src/svg/` ne doivent jamais importer `node:*`, `src/ui/*`, `src/engine/*`, ni accéder à `window` / `document` / `localStorage`.
- **Hygiène HTML & CSS** :
  - Zéro `<style>` inline, zéro `<script>` sans `src=` et zéro attribut `on*=` inline dans `index.html`.
  - Chaque `<table>` doit être enveloppé dans `<div class="table-wrap">`.
  - Toutes les règles `@media` résident **exclusivement** dans `css/responsive.css`.
  - Ne supprimez jamais `.nojekyll` à la racine (indispensable pour que GitHub Pages serve `_catalog/`).
- **Parité Trilingue 100 % (`EN` / `FR` / `ES`)** :
  - Toute clé ajoutée dans `src/ui/i18n/en.js` doit être traduite dans `fr.js` et `es.js` (avec fallback neutre `'en'`).
  - Toute évolution documentaire maintient `EN`, `_FR.md` et `_ES.md` synchronisés.
- **Branches & Conventional Commits** :
  - Utilisez des branches `feat/<sujet>` ou `fix/<sujet>` et des messages Conventional Commits (`feat(signs): ...`, `fix(svg): ...`, `docs(contract): ...`).
