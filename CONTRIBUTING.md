# Contributing to ArcadeMatrix Sign Studio

🇬🇧 **English** | 🇫🇷 [Français](CONTRIBUTING_FR.md) | 🇪🇸 [Español](CONTRIBUTING_ES.md)

Contributions of new authentic video-game publisher, arcade Game Center, or console vector signs — as well as shader, vectorizer, and Studio improvements — are warmly welcome!

---

## 1. Adding a New Vector Sign (`2D SVG` + `recipe.json`)

You only need to provide a clean **flat 2D `.svg`** and a small **`recipe.json`**. Do **not** bake blurs, shadows, or 3D perspective into the SVG: the engine computes EDT neon glow, fiber-optic color wheels, chrome sweeps, and 3D extrusion automatically at any panel resolution.

1. Create a directory `signs/<category>/<slug>/` where:
   - `<category>` is one of `arcade_jp`, `publishers`, or `consoles` (only video-game, arcade, shmup, and console signage).
   - `<slug>` matches `^[a-z0-9][a-z0-9_-]{1,47}$` (e.g. `capcom_cps3`).
2. Place `logo.svg` (pure vector `<path>`, `<polygon>`, `<rect>`, `<circle>`, `<ellipse>` — no embedded `<image>` bitmaps or `<text>` font dependencies; convert text to paths).
   - Optional attributes on SVG shapes: `data-group="0..3"` selects the magnetic ballast starter circuit (`G0..G3`), and `fill-rule="evenodd"` carves compound counter-holes (`A`, `O`, `R`, `B`, Japanese kanji/katakana).
3. Place `recipe.json` with **trilingual (`en`, `fr`, `es`)** `title` and `tech` metadata:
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
4. Compile `_catalog/` and run the verification suite:
   ```bash
   npm run build:catalog
   npm test
   ```
   *(Even if you submit a PR editing only `signs/**` from the GitHub web interface, the `update_catalog_and_pages.yml` workflow will automatically recompile `_catalog/` upon merge to `main`.)*

---

## 2. Architectural & Coding Rules (Enforced by CI)

`tests/architecture_fitness.test.mjs` automatically blocks regressions on every Pull Request:

- **Zero External Runtime Dependencies**: Keep `package.json` free of external `dependencies` so the Studio runs identically as static ES Modules on GitHub Pages, in Node.js 22+, and inside the Alpine Docker image.
- **Anti-God-File Line Budgets**:
  - Every `src/**/*.js` module must stay `<= 420` lines.
  - Every `cli/**/*.mjs` script must stay `<= 250` lines.
- **Pure Isomorphic Core**: `src/domain/` and `src/svg/` must never import `node:*`, `src/ui/*`, `src/engine/*`, or access `window` / `document` / `localStorage`.
- **HTML & CSS Hygiene**:
  - Zero inline `<style>`, zero inline `<script>` without `src=`, and zero inline `on*=` attributes in `index.html`.
  - Every `<table>` must be wrapped inside `<div class="table-wrap">`.
  - All `@media` responsive rules belong **exclusively** in `css/responsive.css`.
  - Never delete `.nojekyll` at the repository root (required for GitHub Pages to serve `_catalog/`).
- **100% Trilingual Parity (`EN` / `FR` / `ES`)**:
  - Every key added to `src/ui/i18n/en.js` must be translated in `fr.js` and `es.js` (with neutral `'en'` fallback).
  - Every documentation change must keep `EN`, `_FR.md`, and `_ES.md` synchronized.
- **Conventional Commits & Branches**:
  - Use `feat/<topic>` or `fix/<topic>` branches and Conventional Commits (`feat(signs): ...`, `fix(svg): ...`, `docs(contract): ...`).
