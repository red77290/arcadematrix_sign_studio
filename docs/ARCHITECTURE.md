# ArcadeMatrix Sign Studio — Software Architecture

🇬🇧 **English** | 🇫🇷 [Français](ARCHITECTURE_FR.md) | 🇪🇸 [Español](ARCHITECTURE_ES.md)

---

## 1. Design Principles

1. **Zero God-Files & Strict Layered Isolation**:
   - Every ES module under `src/` is capped at `<= 420` lines (`cli/` scripts `<= 250` lines), enforced automatically on every commit by `tests/architecture_fitness.test.mjs`.
   - `src/domain/` and `src/svg/` are **100% isomorphic pure JavaScript** (zero `node:*`, zero Browser DOM globals) so the exact same compiler runs inside the Web Studio and inside `cli/build_catalog.mjs` in GitHub Actions CI.
2. **100% WYSIWYG `VSG1` Binary Pipeline**:
   - The HUB75 simulator never cheats by calling `ctx.drawImage(svgElement)`. Every sign — whether loaded from `_catalog/signs/*.vsg`, compiled from a dropped 2D `.svg`, vectorized from a storefront photo, or modified with the Fiber-Optic Brush — is first encoded to a CRC-protected **`VSG1` binary** (`encodeVsg`), decoded back (`decodeVsg`), and rasterized from `[0..4096]` integer rings (`bakeDecodedVsg`).
3. **Zero External Runtime Dependencies**:
   - Pure native ES Modules allow identical execution on **GitHub Pages**, inside **multi-arch Docker (`amd64` + `arm64`)**, and via local **Node.js 22+**.

---

## 2. Module Topology

```mermaid
flowchart LR
  subgraph PureCore["Isomorphic Pure Core (0 DOM / 0 Node I/O)"]
    D1["src/domain/crc32.js"]
    D2["src/domain/sign_recipe.js"]
    D3["src/domain/vsg_contract.js"]
    S1["src/svg/matrix2d.js"]
    S2["src/svg/svg_path_flattener.js"]
    S3["src/svg/svg_compiler.js"]
    S4["src/svg/contour_vectorizer.js"]
  end

  subgraph Engine60["60 FPS Real-Time Vector HUB75 Engine"]
    E1["src/engine/vector_scanline.js"]
    E2["src/engine/vsg_rasterizer.js"]
    E3["src/engine/color_wheels.js"]
    E4["src/engine/light_shaders.js"]
    E5["src/engine/projector_3d.js"]
    E6["src/engine/hub75_blitter.js"]
  end

  subgraph WebUI["Modular Trilingual Studio (EN / FR / ES)"]
    U1["src/ui/state.js"]
    U2["src/ui/catalog_panel.js"]
    U3["src/ui/svg_drop_importer.js"]
    U4["src/ui/photo_vectorizer_modal.js"]
    U5["src/ui/fiber_and_layer_editor.js"]
    U6["src/ui/exporter_and_device_sync.js"]
    U7["src/ui/app.js"]
  end

  subgraph CLI["Node.js CLI & Container Server"]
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

## 3. Rendering & Physical Light Pipeline

1. **Pre-Bake Stage (`vsg_rasterizer.js` + `edt_distance.js`)**:
   - Executed once when selecting/editing a sign or changing HUB75 resolution (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE).
   - Rasterizes `[0..4096]` rings at `4×` supersampling (`2×` on `256×64`) for crisp anti-aliased strokes and Japanese kanji/katakana counter-holes (`evenodd`).
   - Runs a 2-pass $O(W \cdot H)$ Felzenszwalb-Huttenlocher parabolic **Euclidean Distance Transform** (`computeExactEdt`) to compute exact distance-to-nearest-tube and nearest tube RGB color for physical neon gas falloff.
   - Generates fiber-optic emitter coordinates (`contour`, `starburst`, `stars` using the 2D R2 plastic low-discrepancy sequence, `bulbs`, plus resolution-independent `customFibers`).
2. **60 FPS Frame Shader (`light_shaders.js`)**:
   - Applies independent 4-circuit magnetic ballast starter ignition (`G0..G3`), 37 Hz gas micro-flicker, diagonal CPS chrome specular sweep, rotating dichroic halogen color wheels (`color_wheels.js`), and chasing marquee bulbs.
3. **3D Volumetric Projection (`projector_3d.js`)**:
   - Supports `2d`, `spin360` (360° double-sided extruded depth slabs with Fresnel edge rim and front specular glint), `gimbal`, and `cube4` (4-face rotating Akihabara rooftop sign tower).
4. **Physical HUB75 Blitter (`hub75_blitter.js`)**:
   - Quantizes output to hardware **RGB565** (`5-6-5` bits), applies 4-neighbor optical LED bloom, and renders the SMD2121 circular diode aperture LUT in a single zero-GC `ImageData` pass.
