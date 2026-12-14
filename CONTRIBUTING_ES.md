# Contribuir a ArcadeMatrix Sign Studio

🇬🇧 [English](CONTRIBUTING.md) | 🇫🇷 [Français](CONTRIBUTING_FR.md) | 🇪🇸 **Español**

¡Las contribuciones de nuevos rótulos vectoriales auténticos de editores de videojuegos, salones recreativos (Game Centers) o consolas — así como mejoras de shaders, del vectorizador y del Estudio — son bienvenidas!

---

## 1. Añadir un Nuevo Rótulo Vectorial (`SVG 2D` + `recipe.json`)

Solo necesitas proporcionar un **archivo `.svg` 2D plano** limpio y un breve **`recipe.json`**. **No** incluyas desenfoques, sombras ni perspectiva 3D dentro del SVG: el motor calcula automáticamente el halo de neón EDT, las ruedas de fibra óptica, los reflejos cromo y la extrusión 3D a cualquier resolución HUB75.

1. Crea una carpeta `signs/<categoria>/<slug>/` donde:
   - `<categoria>` sea `arcade_jp`, `publishers` o `consoles` (exclusivamente videojuegos, arcade, shmup y consolas).
   - `<slug>` cumpla `^[a-z0-9][a-z0-9_-]{1,47}$` (ej. `capcom_cps3`).
2. Añade `logo.svg` (formas vectoriales puras `<path>`, `<polygon>`, `<rect>`, `<circle>`, `<ellipse>` — sin imágenes bitmap `<image>` incrustadas ni etiquetas `<text>` dependientes de fuentes del sistema; convierte el texto en trazados).
   - Atributos opcionales: `data-group="0..3"` selecciona el circuito de balasto magnético (`G0..G3`), y `fill-rule="evenodd"` recorta los huecos interiores (`A`, `O`, `R`, `B`, kanjis/katakanas).
3. Añade `recipe.json` con metadatos **trilingües (`en`, `fr`, `es`)** `title` y `tech`:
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
4. Compila `_catalog/` y ejecuta la batería de pruebas:
   ```bash
   npm run build:catalog
   npm test
   ```
   *(Incluso si abres un PR editando solo `signs/**` desde la web de GitHub, el workflow `update_catalog_and_pages.yml` recompilará automáticamente `_catalog/` al fusionarse en `main`.)*

---

## 2. Reglas de Arquitectura y Calidad (Verificadas en CI)

`tests/architecture_fitness.test.mjs` bloquea automáticamente cualquier regresión en cada Pull Request:

- **Cero Dependencias Externas en Ejecución**: Mantén `package.json` libre de `dependencies` externas para que el Estudio funcione de forma idéntica en GitHub Pages, en Node.js 22+ y en el contenedor Docker Alpine.
- **Límites Anti-God-File**:
  - Cada módulo `src/**/*.js` debe mantenerse `<= 420` líneas.
  - Cada script `cli/**/*.mjs` debe mantenerse `<= 250` líneas.
- **Núcleo Isomorfo Puro**: `src/domain/` y `src/svg/` nunca deben importar `node:*`, `src/ui/*`, `src/engine/*`, ni acceder a `window` / `document` / `localStorage`.
- **Higiene HTML y CSS**:
  - Cero `<style>` inline, cero `<script>` sin `src=` y cero atributos `on*=` inline en `index.html`.
  - Toda tabla `<table>` debe ir envuelta en `<div class="table-wrap">`.
  - Todas las reglas `@media` residen **exclusivamente** en `css/responsive.css`.
  - Nunca elimines `.nojekyll` en la raíz (necesario para que GitHub Pages sirva `_catalog/`).
- **Paridad Trilingüe 100 % (`EN` / `FR` / `ES`)**:
  - Cada clave añadida a `src/ui/i18n/en.js` debe traducirse en `fr.js` y `es.js` (con fallback neutro `'en'`).
  - Todo cambio documental mantiene sincronizados `EN`, `_FR.md` y `_ES.md`.
- **Ramas y Conventional Commits**:
  - Usa ramas `feat/<tema>` o `fix/<tema>` y mensajes Conventional Commits (`feat(signs): ...`, `fix(svg): ...`, `docs(contract): ...`).
