# ArcadeMatrix Sign Studio

🇬🇧 **English** | 🇫🇷 [Français](README_FR.md) | 🇪🇸 [Español](README_ES.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00c8ff.svg)](LICENSE)
[![CI](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml)
[![Docker GHCR](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/pkgs/container/arcadematrix_sign_studio)

**ArcadeMatrix Sign Studio** is a zero-dependency Web Studio, isomorphic **`VSG1` vector sign compiler**, **60 FPS 3D HUB75 LED simulator**, and **canonical catalog of 42 iconic video-game publisher, console, and Japanese Arcade Game Center signs** designed for [`ArcadeMatrix`](https://github.com/red77290/ArcadeMatrix) (`ESP32` / `ESP32-S3`) and [`ArcadeMatrix_RPI`](https://github.com/red77290/ArcadeMatrix_RPI) (Raspberry Pi).

---

## ✨ Key Capabilities

1. **Only a Simple Flat 2D `.svg` Is Required**:
   - Drop any flat 2D `.svg` logo (or vectorize a skewed storefront photo using the built-in **4-Corner Perspective Rectifier**).
   - **Everything else is computed dynamically by the engine** at any HUB75 matrix resolution (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE):
     - Exact 2-pass Euclidean Distance Transform (**EDT**) gas neon glow & magnetic ballast starter flicker (`G0..G3`).
     - Thermoformed backlit acrylic lightbox (`bgBox`) & diagonal **CPS metallic chrome** sweep.
     - Rotating halogen dichroic **fiber-optic wheels** (`contour`, `starburst`, `stars`, Broadway chasing `bulbs`, plus an interactive **HUB75 Fiber-Optic Brush**).
     - Real-time **3D volumetric projection**: `2D Front`, `3D 360° Double-Sided Extruded Spin`, `3D Gimbal`, and `3D 4-Face Akihabara Rooftop Cube` (plus direct mouse/touch drag).
2. **42 Authentic Video-Game & Japanese Game Center Vector Signs (`65.8 KB` Total!)**:
   - **Tokyo Game Centers**: Takadanobaba Game Center **Mikado** Storefront Lightbox (`高田馬場ゲーセン ミカド`), Official **Mikado** Neon (`ゲーセン ミカド`), **Taito Station**, **HEY Akihabara**, **Club SEGA / GiGO**, **SEGA Akihabara Red Tower**, `100¥ 1PLAY Insert Coin`.
   - **Publishers & Shmup Legends**: **SEGA** (Classic, Twin-Stripe Fiber-Optic, Exposed Glass Neon), **Cave** (`株式会社ケイブ` Danmaku), **Capcom** (CPS-1 Chrome & CPS-2 Lightbox), **Taito** (1988 Boomerang), **Namco**, **SNK**, **Neo-Geo** (AES Gold 100 Mega Shock & MVS 330 Mega), **Konami** (1986 Twin-Wave), **Irem**, **Toaplan**, **Psikyo** (`彩京`), **Data East**, **Midway**, **Tecmo**, **Jaleco**, **Atari** (Fuji Fiber-Optic), **Bandai**.
   - **Consoles**: **Nintendo** (Red Lightbox, World of Nintendo Fiber-Optic, 1987 Dual Blue/Ruby Dealer Neon, Super Famicom, SNES, GameCube 3D), **PlayStation** (1994 3D Emblem, `△ ○ × □` Dealer Window Neon, PS2 Wireframe), **Dreamcast** (Orange Fiber Swirl & PAL Blue Swirl), **Mega Drive JP**, **Genesis**, **PC Engine**, **Xbox**.
3. **Live Zero-Packaging `_catalog/` for `ESP32`, `ESP32-S3` & `RPi`**:
   - Every push to `main` automatically compiles `signs/<category>/<slug>/{logo.svg,recipe.json}` into `_catalog/signs/<slug>.vsg` (`~1.5 KB` per sign), `_catalog/signs.tsv`, and `_catalog/signs.json`.
   - `ArcadeMatrix` and `ArcadeMatrix_RPI` fetch `.vsg` assets directly from GitHub (`raw.githubusercontent.com` or GitHub Pages) — including on **`esp32dev` (4 MB Flash, 0 PSRAM)** via a dedicated DMD-blanked sync session with a live browser progress bar.
4. **100% Trilingual (`EN` / `FR` / `ES`) & Run Anywhere**:
   - Pure ES Modules (`0` external npm dependencies) usable directly on **GitHub Pages**, via **Docker / GHCR** (`amd64` + `arm64`), or locally with Node.js 22+.

---

## 🚀 Quick Start (3 Ways to Run)

### 1. Online Web Studio (GitHub Pages — Zero Install)
Open **`https://red77290.github.io/arcadematrix_sign_studio/`** directly in any modern desktop or mobile browser.

### 2. Docker / Docker Compose (Multi-Arch `amd64` & `arm64`, matching `dmd_media_showcase`)
```bash
docker run -d --name arcadematrix_sign_studio -p 8896:8896 ghcr.io/red77290/arcadematrix_sign_studio:latest
```
Or with `docker compose`:
```bash
docker compose up -d
```
Then open `http://localhost:8896` (healthcheck endpoint: `http://localhost:8896/api/v1/health`).

### 3. Local Pure Node.js (`0` `npm install` needed!)
```bash
git clone https://github.com/red77290/arcadematrix_sign_studio.git
cd arcadematrix_sign_studio
npm start          # Starts HTTP server on http://0.0.0.0:8896
npm run build:catalog
npm test
```

---

## 🔗 ArcadeMatrix Dual-Mode Integration (Preemption + Multi-Instance Rotation)

Just like `FrontendSyncEngine`, vector signs operate in **two complementary modes** on `ArcadeMatrix` (`ESP32` / `ESP32-S3`) and `ArcadeMatrix_RPI` (Rust):

1. **Dedicated `Signs` WebUI Section (Catalog Sync & Max-Priority Preemption)**:
   - Sync `_catalog/signs.tsv` + `.vsg` binaries from GitHub onto microSD `/signs/` (on `esp32dev`, the firmware blanks the DMD LEDs during TLS sync and streams progress to the browser progress bar).
   - Upload custom `.vsg` signs created in Sign Studio directly over LAN.
   - **Pin any sign in Max-Priority Preemption** (`DisplayArbiter` `PREEMPT` / `RESUME`) to turn your cabinet marquee into a permanent lighted collector sign on demand.
2. **Standard Multi-Instance `SignEngine` in `Engines` Rotation (`allowRotation = true`)**:
   - Add **as many `SignEngine` instances as you want** inside your normal engine rotation playlist (e.g., *Instance #1: Mikado Takadanobaba 2D* → *Clock* → *Instance #2: SEGA Fiber-Optic 3D 360°* → *Weather* → *Instance #3: Cave Danmaku*).

---

## 📚 Documentation

- [Architecture & Rendering Pipeline (`EN`)](docs/ARCHITECTURE.md) | [Français](docs/ARCHITECTURE_FR.md) | [Español](docs/ARCHITECTURE_ES.md)
- [`VSG1` Binary Format & ESP32/RPi Sync Contract (`EN`)](docs/VSG_BINARY_CONTRACT.md) | [Français](docs/VSG_BINARY_CONTRACT_FR.md) | [Español](docs/VSG_BINARY_CONTRACT_ES.md)
- [Contributing Guide (`EN`)](CONTRIBUTING.md) | [Français](CONTRIBUTING_FR.md) | [Español](CONTRIBUTING_ES.md)

## 📄 License

Distributed under the **[MIT License](LICENSE)**. Brand logos in `signs/` are vector recreations of historical video-game & arcade signage for personal hardware display simulation; respective trademarks belong to their owners.
