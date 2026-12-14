# ArcadeMatrix Sign Studio — Arquitectura de Software

🇬🇧 [English](ARCHITECTURE.md) | 🇫🇷 [Français](ARCHITECTURE_FR.md) | 🇪🇸 **Español**

---

## 1. Principios de Diseño

1. **Cero God-Files y Aislamiento Estricto por Capas**:
   - Cada módulo ES bajo `src/` tiene un límite de `<= 420` líneas (`cli/` `<= 250` líneas), verificado automáticamente por `tests/architecture_fitness.test.mjs`.
   - `src/domain/` y `src/svg/` son **100 % JavaScript puro isomorfo** (cero `node:*`, cero globales DOM) para que el mismo compilador funcione en el navegador y en `cli/build_catalog.mjs` en GitHub Actions CI.
2. **Pipeline Binario `VSG1` 100 % WYSIWYG**:
   - El simulador HUB75 nunca dibuja SVGs directamente con el navegador. Todo rótulo — cargado desde `_catalog/signs/*.vsg`, compilado desde un `.svg` 2D, vectorizado desde una foto o pintado con el Pincel de Fibra Óptica — pasa por un binario **`VSG1` validado con CRC-32** (`encodeVsg` → `decodeVsg` → `bakeDecodedVsg`).
3. **Cero Dependencias Externas en Ejecución**:
   - Módulos ES nativos que permiten ejecución idéntica en **GitHub Pages**, **Docker multi-arch (`amd64` + `arm64`)** y **Node.js 22+** local.

---

## 2. Topología de Módulos

```mermaid
flowchart LR
  subgraph PureCore["Núcleo Puro Isomorfo (0 DOM / 0 Node I/O)"]
    D1["src/domain/crc32.js"]
    D2["src/domain/sign_recipe.js"]
    D3["src/domain/vsg_contract.js"]
    S1["src/svg/matrix2d.js"]
    S2["src/svg/svg_path_flattener.js"]
    S3["src/svg/svg_compiler.js"]
    S4["src/svg/contour_vectorizer.js"]
  end

  subgraph Engine60["Motor HUB75 Vectorial en Tiempo Real 60 FPS"]
    E1["src/engine/vector_scanline.js"]
    E2["src/engine/vsg_rasterizer.js"]
    E3["src/engine/color_wheels.js"]
    E4["src/engine/light_shaders.js"]
    E5["src/engine/projector_3d.js"]
    E6["src/engine/hub75_blitter.js"]
  end

  subgraph WebUI["Estudio Modular Trilingüe (EN / FR / ES)"]
    U1["src/ui/state.js"]
    U2["src/ui/catalog_panel.js"]
    U3["src/ui/svg_drop_importer.js"]
    U4["src/ui/photo_vectorizer_modal.js"]
    U5["src/ui/fiber_and_layer_editor.js"]
    U6["src/ui/exporter_and_device_sync.js"]
    U7["src/ui/app.js"]
  end

  subgraph CLI["CLI Node.js y Servidor Contenedor"]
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

## 3. Pipeline Físico de Luz y Proyección 3D

1. **Pre-Cálculo Vectorial (`vsg_rasterizer.js` + `edt_distance.js`)**:
   - Se ejecuta al seleccionar/editar un rótulo o cambiar la resolución HUB75 (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE).
   - Rasteriza los anillos `[0..4096]` con supermuestreo `4×` (`2×` en `256×64`) preservando tipografías y huecos interiores kanjis/katakanas (`evenodd`).
   - Ejecuta una **Transformada de Distancia Euclidiana** parabólica exacta en 2 pasadas $O(W \cdot H)$ (`computeExactEdt`) para obtener la distancia exacta al tubo más cercano y su color de emisión.
   - Genera emisores de fibra óptica (`contour`, `starburst`, `stars` con secuencia 2D R2, `bulbs` y `customFibers` independientes de la resolución).
2. **Shader a 60 FPS (`light_shaders.js`)**:
   - Aplica encendido secuencial de 4 circuitos de balasto magnético (`G0..G3`), micro-parpadeo de gas a 37 Hz, barrido especular Cromo CPS y rueda dicroica halógena (`color_wheels.js`).
3. **Proyección Volumétrica 3D (`projector_3d.js`)**:
   - Soporta `2d`, `spin360` (giro 360° de doble cara con grosor extruido, borde Fresnel y destello especular), `gimbal` y `cube4` (torre giratoria de 4 caras estilo Akihabara).
4. **Blitter Físico HUB75 (`hub75_blitter.js`)**:
   - Cuantifica a **RGB565** de hardware (`5-6-5` bits), simula la difusión óptica entre LEDs y aplica la LUT circular SMD2121 en una sola pasada `ImageData` sin asignaciones en el recolector de basura.
