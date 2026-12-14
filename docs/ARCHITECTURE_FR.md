# ArcadeMatrix Sign Studio — Architecture Logicielle

🇬🇧 [English](ARCHITECTURE.md) | 🇫🇷 **Français** | 🇪🇸 [Español](ARCHITECTURE_ES.md)

---

## 1. Principes Directeurs

1. **Zéro God-File & Isolation Stricte des Couches** :
   - Chaque module ES sous `src/` est plafonné à `<= 420` lignes (`cli/` à `<= 250` lignes), vérifié automatiquement par `tests/architecture_fitness.test.mjs`.
   - `src/domain/` et `src/svg/` sont **100 % JavaScript pur isomorphe** (zéro `node:*`, zéro global DOM) afin que le même compilateur s'exécute dans le navigateur et dans `cli/build_catalog.mjs` en CI GitHub Actions.
2. **Pipeline Binaire `VSG1` 100 % WYSIWYG** :
   - Le simulateur HUB75 ne triche jamais via un rendu DOM SVG natif. Toute enseigne — issue de `_catalog/signs/*.vsg`, d'un `.svg` 2D glissé-déposé, d'une photo vectorisée ou retouchée au Pinceau Fibre Optique — transite par un binaire **`VSG1` protégé par CRC-32** (`encodeVsg` → `decodeVsg` → `bakeDecodedVsg`).
3. **Zéro Dépendance Externe Runtime** :
   - L'usage exclusif d'ES Modules natifs garantit une exécution identique sur **GitHub Pages**, dans l'image **Docker multi-arch (`amd64` + `arm64`)** et en local sous **Node.js 22+**.

---

## 2. Topologie des Modules

```mermaid
flowchart LR
  subgraph PureCore["Noyau Pur Isomorphe (0 DOM / 0 Node I/O)"]
    D1["src/domain/crc32.js"]
    D2["src/domain/sign_recipe.js"]
    D3["src/domain/vsg_contract.js"]
    S1["src/svg/matrix2d.js"]
    S2["src/svg/svg_path_flattener.js"]
    S3["src/svg/svg_compiler.js"]
    S4["src/svg/contour_vectorizer.js"]
  end

  subgraph Engine60["Moteur HUB75 Vectoriel Temps Réel 60 FPS"]
    E1["src/engine/vector_scanline.js"]
    E2["src/engine/vsg_rasterizer.js"]
    E3["src/engine/color_wheels.js"]
    E4["src/engine/light_shaders.js"]
    E5["src/engine/projector_3d.js"]
    E6["src/engine/hub75_blitter.js"]
  end

  subgraph WebUI["Studio Modulaire Trilingue (EN / FR / ES)"]
    U1["src/ui/state.js"]
    U2["src/ui/catalog_panel.js"]
    U3["src/ui/svg_drop_importer.js"]
    U4["src/ui/photo_vectorizer_modal.js"]
    U5["src/ui/fiber_and_layer_editor.js"]
    U6["src/ui/exporter_and_device_sync.js"]
    U7["src/ui/app.js"]
  end

  subgraph CLI["CLI Node.js & Serveur Conteneur"]
    C1["cli/build_catalog.mjs"]
    C2["cli/server.mjs"]
  end

  S3 --> D3
  S4 --> S2
  C1 --> S3
  E2 --> E1
  E4 --> E3
  U7 --> E2
  U7 --> E4
  U7 --> E5
  U7 --> E6
  U3 --> S3
  U4 --> S4
```

---

## 3. Pipeline Physique Lumière & Projection 3D

1. **Pré-Calcul Vectoriel (`vsg_rasterizer.js` + `edt_distance.js`)** :
   - Exécuté lors de la sélection/modification d'une enseigne ou du changement de résolution HUB75 (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE).
   - Rastérise les anneaux `[0..4096]` en sur-échantillonnage `4×` (`2×` en `256×64`) pour préserver la finesse des typographies et des contre-formes kanjis/katakanas (`evenodd`).
   - Calcule une **Transformée de Distance Euclidienne** exacte en 2 passes paraboliques $O(W \cdot H)$ (`computeExactEdt`) donnant en chaque pixel la distance exacte au tube le plus proche et sa couleur d'émission.
   - Génère les points d'émission fibre optique (`contour`, `starburst`, `stars` par suite quasi-aléatoire 2D R2 sans alignement parasite, `bulbs` et `customFibers` indépendants de la résolution).
2. **Shader Temps Réel 60 FPS (`light_shaders.js`)** :
   - Applique l'allumage séquentiel des 4 circuits de ballast magnétique (`G0..G3`), la micro-oscillation plasma 37 Hz, le reflet métallique diagonal Chrome CPS et la rotation de la roue dichroïque halogène (`color_wheels.js`).
3. **Projection Volumétrique 3D (`projector_3d.js`)** :
   - Supporte `2d`, `spin360` (rotation 360° double-face avec épaisseur extrudée, bord Fresnel et éclat spéculaire), `gimbal` (cardan) et `cube4` (tour d'enseigne rotative 4 faces d'Akihabara).
4. **Blitter Physique HUB75 (`hub75_blitter.js`)** :
   - Quantifie l'image en **RGB565** matériel (`5-6-5` bits), simule la diffusion optique inter-LED et applique la table LUT circulaire SMD2121 en une passe `ImageData` zéro-GC.
