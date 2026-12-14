# Normative `VSG1` Binary Format & ESP32 / RPi Dual-Mode Integration Contract

🇬🇧 **English** | 🇫🇷 [Français](VSG_BINARY_CONTRACT_FR.md) | 🇪🇸 [Español](VSG_BINARY_CONTRACT_ES.md)

This document defines the normative inter-repository contract between **`arcadematrix_sign_studio`**, **`ArcadeMatrix`** (`ESP32` / `ESP32-S3` C++17 firmware), and **`ArcadeMatrix_RPI`** (`Rust` Linux daemon).

---

## 1. Why `VSG1`? (`esp32dev` Dual-OTA Flash & No-PSRAM Sobriety)

On `esp32dev` (`4 MB` Flash with mandatory Dual-OTA `0x1F0000` partitions per `ADR-0006`, `0` PSRAM), remaining firmware Flash headroom is `~43 KB`. Shipping an XML/W3C SVG + Bezier/Arc tessellation library in firmware would exceed Flash and fragment internal DRAM.

**`VSG1` moves all XML parsing, affine transforms, and Bezier/elliptical-arc flattening ahead-of-time** into `arcadematrix_sign_studio`:
- Curves are pre-flattened and Ramer-Douglas-Peucker simplified into normalized **`uint16_t [0..4096]`** polygon/polyline rings.
- Average compiled sign size across all 42 catalog signs is **`1.56 KB`** (`65.8 KB` total for all 42 signs; hard cap `12,288` bytes, `<= 2,600` vertices).
- Firmware only needs an `~8–10 KB` integer scanline rasterizer + 2-pass EDT / LUT shader inside the existing Sandbox Zone, preserving a **single unified `esp32dev` firmware** without sacrificing Showcase or Dual-OTA.

---

## 2. Byte-Level `VSG1` Binary Layout (Little-Endian)

### 2.1 Fixed Header (`24` bytes)

| Offset | Type | Field | Description |
| :--- | :--- | :--- | :--- |
| `0..3` | `uint32` | `magic` | `0x31475356` (`"VSG1"` in ASCII Little-Endian) |
| `4` | `uint8` | `version` | `1` |
| `5` | `uint8` | `flags` | `bit0`: `hasBgBox`, `bit1`: `chrome`, `bits2..4`: `fiberStyle` (`0..5`), `bits5..7`: `wheelMode` (`0..4`) |
| `6` | `uint8` | `mode3dHint` | `0=2d`, `1=spin360`, `2=gimbal`, `3=cube4` |
| `7` | `uint8` | `layerCount` | `1..64` |
| `8..9` | `uint16` | `aspectQ8` | `round((bboxWidth / bboxHeight) * 256)` |
| `10..11` | `uint16` | `customFiberCount` | `0..255` |
| `12..13` | `uint16` | `neonColor565` | Primary neon halo RGB565 |
| `14..15` | `uint16` | `boxFill565` | Lightbox center RGB565 (`0` if `!hasBgBox`) |
| `16..17` | `uint16` | `boxEdge565` | Lightbox edge RGB565 |
| `18..19` | `uint16` | `boxBorder565` | Lightbox frame RGB565 |
| `20..21` | `uint16` | `boxRim565` | Lightbox outer neon rim RGB565 |
| `22..23` | `uint16` | `reserved` | `0` |

Enum indices:
- `fiberStyle`: `0=none`, `1=contour`, `2=starburst`, `3=stars`, `4=bulbs`, `5=custom`
- `wheelMode`: `0=rainbow`, `1=sega`, `2=gold_cyan`, `3=danmaku`, `4=xbox`

### 2.2 Layer Stream (`layerCount` entries)

Each layer begins with an `8`-byte header followed by `ringCount` rings:
- `0` (`uint8` `layerFlags`):
  - `bits0..1`: `ballastGroup` (`0..3`)
  - `bit2`: `evenOdd` (`1 = evenodd`, `0 = nonzero`)
  - `bit3`: `strokeOnly` (`1 = polyline stroke`, `0 = filled polygon`)
  - `bits4..7`: `variantMask` (`0=all`, `1=std`, `2=wide`, `4=compact`, `8=tate`)
- `1..3` (`uint8[3]` `rgb888`): `R, G, B` (`0..255`)
- `4..5` (`uint16` `strokeWidthQ4`): stroke width in `[0..4096]` space $\times 16$ (`0` when filled)
- `6..7` (`uint16` `ringCount`): `1..128`

Each ring:
- `0..1` (`uint16` `ringHeader`): `bits0..14 = vertexCount`, `bit15 = closedRing` (`0x8000` closed, `0x0000` open)
- `vertexCount` vertices of `4` bytes each: `uint16 x` (`0..4096`), `uint16 y` (`0..4096`).

### 2.3 Custom Fiber Table (`customFiberCount` $\times 6$ bytes)

Each custom painted fiber emitter:
- `0..1` (`uint16` `x`): normalized `[0..4096]`
- `2..3` (`uint16` `y`): normalized `[0..4096]`
- `4..5` (`uint16` `phaseQ12`): wheel phase `[0..4095]` (`phase = phaseQ12 / 4095.0f`)

### 2.4 Integrity Trailer (`4` bytes)

- `len-4 .. len-1` (`uint32` `crc32`): IEEE 802.3 CRC-32 (`0xEDB88320` reflected polynomial) computed over bytes `[0 .. len-5]`. Decoders MUST reject corrupted files before baking.

---

## 3. Dual-Mode Engine & WebUI Architecture (Preemption + Multi-Instance Rotation)

Vector signs MUST operate in **both** preemption mode (like `FrontendSyncEngine`) and multi-instance rotation mode:

1. **Dedicated `Signs` Section in the ArcadeMatrix WebUI**:
   - Manages local microSD `/signs/*.vsg` storage, custom `.vsg` uploads, and remote GitHub `_catalog/` synchronization.
   - Provides **1-click Max-Priority Preemption** (`DisplayArbiter` `PREEMPT` / `RESUME`): pinning a sign preempts the normal rotation playlist immediately (ideal when using the panel as a dedicated Game Center topper), and releasing resumes rotation cleanly.
2. **Multi-Instance `SignEngine` in the `Engines` Section (`EngineRegistry`, `allowRotation = true`)**:
   - Registered as a standard multi-instance engine in `EngineRegistrar` so users can add **multiple independent sign instances** inside their rotation playlist (e.g., *Slot 1: `mikado_tokyo` 2D 20s* → *Slot 2: Clock 15s* → *Slot 3: `sega_fo` 3D Spin 25s* → *Slot 4: Weather*).
   - Per-instance configuration stays minimal: `sign_id` (slug from `/signs/`), `mode_3d` (`auto` / `2d` / `spin360` / `gimbal` / `cube4`), and `wheel_mode` (`auto` or override).

---

## 4. Remote GitHub `_catalog/` Sync & `esp32dev` DMD-Blanked Progress Protocol

### 4.1 Upstream Catalog Endpoints (Zero Manual Packaging)

- Compact ASCII-sorted TSV manifest (`~2.2 KB`, `O(log N)` / zero-RAM line streaming):
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.tsv`
  Format: `<slug>\t<crc32_hex8>\t<bytes>\t<category>\t<tab>\n`
- Rich WebUI JSON manifest:
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.json`
- Binary `VSG1` asset:
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs/<slug>.vsg`

### 4.2 Hardware-Specific Sync Chronology

- **During Normal Rotation / Preemption (`ALL` targets)**:
  - `SignEngine::activate()` reads `/signs/<slug>.vsg` from microSD (or local cache) in `< 3 ms` under bounded `SdLockGuard` (`0` background network/TLS tasks on `esp32dev`).
- **On User-Initiated Catalog Sync (`POST /api/signs/sync`)**:
  - **`esp32dev` (No PSRAM)**:
    1. Enters quiescent sync mode (same pattern as `WebUiSyncEngine` / OTA): **evicts active Sandbox engines and blanks/turns off the HUB75 DMD LEDs** (`dmdBlanked = true`) to guarantee maximum contiguous internal DRAM for mbedTLS + SD writes and eliminate Wi-Fi/DMA contention.
    2. Opens **one** Keep-Alive `SecureHttpSession` (`ScopedTlsHandshakeLock`) to `raw.githubusercontent.com:443`.
    3. Streams `_catalog/signs.tsv` line-by-line, compares each `<crc32_hex8>` against `/signs/<slug>.vsg` on microSD, and downloads only missing or updated `.vsg` files (`65.8 KB` total on a cold SD card -> `< 3 seconds` over Keep-Alive!).
    4. Updates `GET /api/signs/sync-status` after each file so the browser displays a **live progress bar** (`dmdBlanked: true`, `completed`, `total`, `currentSlug`).
    5. Closes the TLS session and turns the HUB75 DMD LEDs back on.
  - **`ESP32-S3` (8 MB PSRAM) & `ArcadeMatrix_RPI` (Rust)**:
    - Can synchronize `_catalog/` in the background and lazy-fetch missing `.vsg` files on demand (`dmdBlanked = false`) without blanking the LEDs.

### 4.3 Normative Panel HTTP Endpoints

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/signs/catalog` | Lists locally installed `/signs/*.vsg` + active preemption state |
| `POST /api/signs/preempt` | Body `{"id":"mikado_tokyo","mode3d":"spin360"}` — pins sign at max priority |
| `DELETE /api/signs/preempt` | Releases max-priority sign preemption and resumes engine rotation |
| `POST /api/signs/upload?id=<slug>` | Raw `application/octet-stream` `VSG1` upload (validates magic + CRC-32 before atomic SD rename) |
| `POST /api/signs/sync` | Starts GitHub `_catalog/signs.tsv` delta sync (blanks DMD on `esp32dev`) |
| `GET /api/signs/sync-status` | Returns `{"state":"syncing\|done\|error","dmdBlanked":true,"completed":18,"total":42,"currentSlug":"mikado_tokyo"}` |
