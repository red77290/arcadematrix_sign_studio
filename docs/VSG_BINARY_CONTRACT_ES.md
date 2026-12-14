# Contrato Binario Normativo `VSG1` e Integración Dual ESP32 / RPi

🇬🇧 [English](VSG_BINARY_CONTRACT.md) | 🇫🇷 [Français](VSG_BINARY_CONTRACT_FR.md) | 🇪🇸 **Español**

Este documento define el contrato normativo entre **`arcadematrix_sign_studio`**, **`ArcadeMatrix`** (firmware C++17 `ESP32` / `ESP32-S3`) y **`ArcadeMatrix_RPI`** (demonio Linux en `Rust`).

---

## 1. ¿Por Qué `VSG1`? (Sobriedad Flash Dual-OTA y Sin PSRAM en `esp32dev`)

En `esp32dev` (`4 MB` de Flash con particiones Dual-OTA `0x1F0000` obligatorias según `ADR-0006`, `0` PSRAM), el margen libre de Flash es de `~43 KB`. Incluir un analizador XML/SVG W3C y teselación Bézier/Arcos en el firmware superaría la Flash y fragmentaría la DRAM interna.

**`VSG1` realiza todo el análisis XML, transformaciones afines y aplanado de curvas por adelantado** en `arcadematrix_sign_studio`:
- Las curvas se pre-aplanan y simplifican (Ramer-Douglas-Peucker) en anillos poligonales normalizados **`uint16_t [0..4096]`**.
- El tamaño medio de los 42 rótulos del catálogo es **`1.56 KB`** (`65.8 KB` en total para los 42 rótulos; límite estricto `12,288` bytes, `<= 2,600` vértices).
- El firmware solo requiere un rasterizador entero scanline + EDT en 2 pasadas (`~8–10 KB` de C++) dentro de la Sandbox Zone existente, manteniendo **un único firmware `esp32dev` unificado** sin sacrificar Showcase ni Dual-OTA.

---

## 2. Disposición Binaria `VSG1` Byte a Byte (Little-Endian)

### 2.1 Cabecera Fija (`24` bytes)

| Offset | Tipo | Campo | Descripción |
| :--- | :--- | :--- | :--- |
| `0..3` | `uint32` | `magic` | `0x31475356` (`"VSG1"` en ASCII Little-Endian) |
| `4` | `uint8` | `version` | `1` |
| `5` | `uint8` | `flags` | `bit0`: `hasBgBox`, `bit1`: `chrome`, `bits2..4`: `fiberStyle` (`0..5`), `bits5..7`: `wheelMode` (`0..4`) |
| `6` | `uint8` | `mode3dHint` | `0=2d`, `1=spin360`, `2=gimbal`, `3=cube4` |
| `7` | `uint8` | `layerCount` | `1..64` |
| `8..9` | `uint16` | `aspectQ8` | `round((bboxWidth / bboxHeight) * 256)` |
| `10..11` | `uint16` | `customFiberCount` | `0..255` |
| `12..13` | `uint16` | `neonColor565` | Color neón principal RGB565 |
| `14..15` | `uint16` | `boxFill565` | Centro de caja luminosa RGB565 (`0` si `!hasBgBox`) |
| `16..17` | `uint16` | `boxEdge565` | Borde de caja luminosa RGB565 |
| `18..19` | `uint16` | `boxBorder565` | Marco de caja luminosa RGB565 |
| `20..21` | `uint16` | `boxRim565` | Halo exterior de caja RGB565 |
| `22..23` | `uint16` | `reserved` | `0` |

Índices de enumeración:
- `fiberStyle`: `0=none`, `1=contour`, `2=starburst`, `3=stars`, `4=bulbs`, `5=custom`
- `wheelMode`: `0=rainbow`, `1=sega`, `2=gold_cyan`, `3=danmaku`, `4=xbox`

### 2.2 Flujo de Capas (`layerCount` entradas)

Cada capa comienza con `8` bytes seguidos de `ringCount` anillos:
- `0` (`uint8` `layerFlags`):
  - `bits0..1`: `ballastGroup` (`0..3`)
  - `bit2`: `evenOdd` (`1 = evenodd`, `0 = nonzero`)
  - `bit3`: `strokeOnly` (`1 = trazo`, `0 = polígono relleno`)
  - `bits4..7`: `variantMask` (`0=all`, `1=std`, `2=wide`, `4=compact`, `8=tate`)
- `1..3` (`uint8[3]` `rgb888`): `R, G, B` (`0..255`)
- `4..5` (`uint16` `strokeWidthQ4`): grosor en espacio `[0..4096]` $\times 16$ (`0` si es relleno)
- `6..7` (`uint16` `ringCount`): `1..128`

Cada anillo:
- `0..1` (`uint16` `ringHeader`): `bits0..14 = vertexCount`, `bit15 = closedRing` (`0x8000` cerrado, `0x0000` abierto)
- `vertexCount` vértices de `4` bytes cada uno: `uint16 x` (`0..4096`), `uint16 y` (`0..4096`).

### 2.3 Tabla de Fibras Ópticas Personalizadas (`customFiberCount` $\times 6$ bytes)

- `0..1` (`uint16` `x`): coordenada normalizada `[0..4096]`
- `2..3` (`uint16` `y`): coordenada normalizada `[0..4096]`
- `4..5` (`uint16` `phaseQ12`): fase `[0..4095]` (`phase = phaseQ12 / 4095.0f`)

### 2.4 Cola de Integridad (`4` bytes)

- `len-4 .. len-1` (`uint32` `crc32`): CRC-32 IEEE 802.3 (`0xEDB88320`) calculado sobre `[0 .. len-5]`. Todo archivo corrupto DEBE rechazarse antes de decodificar.

---

## 3. Arquitectura Dual WebUI y Motor (Preempción + Rotación Multi-Instancia)

Los rótulos DEBEN funcionar tanto en **preempción de prioridad máxima** (como `FrontendSyncEngine`) como en **rotación multi-instancia**:

1. **Sección Dedicada `Rótulos` (`Signs`) en la WebUI de ArcadeMatrix**:
   - Gestiona el almacenamiento local microSD `/signs/*.vsg`, la subida de archivos `.vsg` personalizados y la sincronización directa con el `_catalog/` de GitHub.
   - Ofrece **Preempción de Prioridad Máxima en 1 clic** (`DisplayArbiter` `PREEMPT` / `RESUME`) para fijar un rótulo permanentemente sobre la rotación normal y reanudarla al liberarlo.
2. **Motor `SignEngine` Multi-Instancia en `Engines` (`EngineRegistry`, `allowRotation = true`)**:
   - Registrado como motor instanciable en la lista de rotación para que el usuario pueda definir **múltiples instancias distintas de rótulos** en su rotación (ej. *Instancia #1: `mikado_tokyo` 2D 20s* → *Reloj 15s* → *Instancia #2: `sega_fo` Giro 3D 25s* → *Clima*).
   - Configuración mínima por instancia: `sign_id`, `mode_3d` (`auto` / `2d` / `spin360` / `gimbal` / `cube4`) y `wheel_mode` (`auto` o paleta forzada).

---

## 4. Sincronización GitHub `_catalog/` y Protocolo `esp32dev` (LEDs DMD Apagados + Barra de Progreso)

### 4.1 Endpoints del Catálogo en GitHub (Sin Empaquetado Manual)

- Manifiesto TSV compacto ordenado en ASCII (`~2.2 KB`, lectura línea a línea con `0` RAM):
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.tsv`
  Formato: `<slug>\t<crc32_hex8>\t<bytes>\t<category>\t<tab>\n`
- Manifiesto JSON completo para WebUI:
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.json`
- Binario `VSG1` individual:
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs/<slug>.vsg`

### 4.2 Cronología de Sincronización según Hardware

- **Durante la Rotación Normal o Preempción (`TODOS` los perfiles)**:
  - `SignEngine::activate()` lee `/signs/<slug>.vsg` desde microSD en `< 3 ms` bajo `SdLockGuard` acotado (`0` tareas TLS en segundo plano en `esp32dev`).
- **Al Iniciar Sincronización desde WebUI (`POST /api/signs/sync`)**:
  - **En `esp32dev` (Sin PSRAM)**:
    1. Entra en modo quiescente (idéntico a `WebUiSyncEngine` / OTA): **desaloja el motor Sandbox activo y apaga los LEDs DMD HUB75** (`dmdBlanked = true`) garantizando DRAM interna contigua máxima para mbedTLS + escritura SD sin contención DMA/Wi-Fi.
    2. Abre **una única** sesión HTTPS Keep-Alive `SecureHttpSession` (`ScopedTlsHandshakeLock`) hacia `raw.githubusercontent.com:443`.
    3. Recorre `_catalog/signs.tsv` línea por línea, compara `<crc32_hex8>` con `/signs/<slug>.vsg` en la microSD y descarga únicamente los `.vsg` nuevos o modificados (`65.8 KB` en total en frío -> `< 3 segundos` por Keep-Alive).
    4. Actualiza `GET /api/signs/sync-status` tras cada archivo para mostrar la **barra de progreso en vivo en el navegador** (`dmdBlanked: true`, `completed`, `total`, `currentSlug`).
    5. Cierra la sesión TLS y vuelve a encender los LEDs DMD.
  - **En `ESP32-S3` (8 MB PSRAM) y `ArcadeMatrix_RPI` (Rust)**:
    - Sincronización en segundo plano y descarga bajo demanda (`dmdBlanked = false`) sin apagar los LEDs DMD.

### 4.3 Endpoints HTTP Normativos en el Panel

| Método y Ruta | Función |
| :--- | :--- |
| `GET /api/signs/catalog` | Lista los `/signs/*.vsg` instalados + estado activo de preempción |
| `POST /api/signs/preempt` | Cuerpo `{"id":"mikado_tokyo","mode3d":"spin360"}` — fija en prioridad máxima |
| `DELETE /api/signs/preempt` | Libera la preempción y reanuda la rotación normal de motores |
| `POST /api/signs/upload?id=<slug>` | Subida binaria `VSG1` (`application/octet-stream`), valida magic + CRC-32 antes de renombrado atómico en SD |
| `POST /api/signs/sync` | Inicia sincronización diferencial `_catalog/signs.tsv` (apaga DMD en `esp32dev`) |
| `GET /api/signs/sync-status` | Devuelve `{"state":"syncing\|done\|error","dmdBlanked":true,"completed":18,"total":42,"currentSlug":"mikado_tokyo"}` |
