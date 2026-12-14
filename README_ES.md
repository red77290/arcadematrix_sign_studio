# ArcadeMatrix Sign Studio

🇬🇧 [English](README.md) | 🇫🇷 [Français](README_FR.md) | 🇪🇸 **Español**

[![License: MIT](https://img.shields.io/badge/License-MIT-00c8ff.svg)](LICENSE)
[![CI](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml)
[![Docker GHCR](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/pkgs/container/arcadematrix_sign_studio)

**ArcadeMatrix Sign Studio** es un estudio Web sin dependencias externas, un **compilador vectorial isomorfo `VSG1`**, un **simulador LED HUB75 a 60 FPS 2D/3D** y un **catálogo canónico de 42 rótulos luminosos icónicos de editores de videojuegos, consolas y Game Centers japoneses** diseñado para [`ArcadeMatrix`](https://github.com/red77290/ArcadeMatrix) (`ESP32` / `ESP32-S3`) y [`ArcadeMatrix_RPI`](https://github.com/red77290/ArcadeMatrix_RPI) (Raspberry Pi).

---

## ✨ Características Principales

1. **Solo Se Necesita un SVG 2D Plano**:
   - Arrastra cualquier archivo `.svg` 2D plano (o vectoriza una foto de fachada en ángulo con el **Corrector de Perspectiva de 4 Esquinas** integrado).
   - **Todo lo demás lo calcula dinámicamente el motor** a cualquier resolución HUB75 (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE):
     - Halo físico de gas neón mediante Transformada de Distancia Euclidiana exacta (**EDT**) y encendido de cebador magnético (`G0..G3`).
     - Caja luminosa acrílica termoformada (`bgBox`) y barrido metálico **Cromo CPS**.
     - **Ruedas dicroicas halógenas de fibra óptica** (`contour`, `starburst`, `stars`, bombillas `bulbs` y **Pincel interactivo de Fibra Óptica** sobre la matriz LED).
     - **Proyección volumétrica 3D en tiempo real**: `2D Frontal`, `3D Giro 360°` (doble cara con grosor extruido), `3D Cardán` y `3D Cubo de Azotea Akihabara de 4 Caras` (más rotación libre con ratón o pantalla táctil).
2. **42 Rótulos Auténticos de Videojuegos y Salones Recreativos (`65.8 KB` en total)**:
   - **Game Centers de Tokio**: Caja luminosa histórica de **Takadanobaba Game Center Mikado** (`高田馬場ゲーセン ミカド`), Neón oficial **Mikado** (`ゲーセン ミカド`), **Taito Station**, **HEY Akihabara**, **Club SEGA / GiGO**, **SEGA Akihabara Torre Roja**, `100¥ 1PLAY Insert Coin`.
   - **Editores y Leyendas del Shmup**: **SEGA** (Clásico, Fibra Óptica Doble Carril 1992, Tubo de Neón), **Cave** (`株式会社ケイブ` Danmaku), **Capcom** (Cromo CPS-1 y Caja CPS-2), **Taito** (Boomerang 1988), **Namco**, **SNK**, **Neo-Geo** (AES Oro 100 Mega Shock y MVS 330 Mega), **Konami** (Doble Ola 1986), **Irem**, **Toaplan**, **Psikyo** (`彩京`), **Data East**, **Midway**, **Tecmo**, **Jaleco**, **Atari** (Fuji Fibra Óptica), **Bandai**.
   - **Consolas**: **Nintendo** (Caja Roja `#E60012`, World of Nintendo Fibra Óptica, Doble Neón Azul/Rubí 1987, Super Famicom, SNES, GameCube 3D), **PlayStation** (Emblema 3D 1994, Neón `△ ○ × □`, PS2 Lineal), **Dreamcast** (Espiral Naranja Fibra y Espiral Azul PAL), **Mega Drive JP**, **Genesis**, **PC Engine**, **Xbox**.
3. **Catálogo `_catalog/` en Vivo sin Empaquetado Manual (`ESP32`, `ESP32-S3`, `RPi`)**:
   - Cada push a `main` compila automáticamente `signs/<categoria>/<slug>/{logo.svg,recipe.json}` hacia `_catalog/signs/<slug>.vsg` (`~1.5 KB` por rótulo), `_catalog/signs.tsv` y `_catalog/signs.json`.
   - `ArcadeMatrix` y `ArcadeMatrix_RPI` descargan directamente estos binarios desde GitHub — incluso en **`esp32dev` (4 MB Flash, 0 PSRAM)** apagando temporalmente los LEDs DMD con una barra de progreso en vivo en el navegador.
4. **100 % Trilingüe (`EN` / `FR` / `ES`) y Ejecutable en Cualquier Lugar**:
   - Módulos ES puros (`0` dependencias npm externas), disponible en **GitHub Pages**, en contenedor **Docker / GHCR** (`amd64` + `arm64`, idéntico a `dmd_media_showcase`) o en local con Node.js 22+.

---

## 🚀 Inicio Rápido (3 Modos de Uso)

### 1. Estudio Web en Línea (GitHub Pages — Sin Instalación)
Abre **`https://red77290.github.io/arcadematrix_sign_studio/`** directamente en tu navegador.

### 2. Docker / Docker Compose (Multi-Arch `amd64` y `arm64`, igual que `dmd_media_showcase`)
```bash
docker run -d --name arcadematrix_sign_studio -p 8896:8896 ghcr.io/red77290/arcadematrix_sign_studio:latest
```
O mediante `docker compose`:
```bash
docker compose up -d
```
Abre `http://localhost:8896` (endpoint de salud: `http://localhost:8896/api/v1/health`).

### 3. Ejecución Local con Node.js Puro (`0` `npm install` necesario)
```bash
git clone https://github.com/red77290/arcadematrix_sign_studio.git
cd arcadematrix_sign_studio
npm start          # Inicia el servidor HTTP en http://0.0.0.0:8896
npm run build:catalog
npm test
```

---

## 🔗 Integración Dual en ArcadeMatrix (Preempción + Rotación Multi-Instancia)

Al igual que `FrontendSyncEngine`, los rótulos vectoriales funcionan en **dos modos complementarios** en `ArcadeMatrix` (`ESP32` / `ESP32-S3`) y `ArcadeMatrix_RPI` (Rust):

1. **Sección WebUI Dedicada `Rótulos` (`Signs`) — Sync de Catálogo y Preempción Prioridad Máx**:
   - Sincroniza `_catalog/signs.tsv` + `.vsg` desde GitHub hacia la microSD `/signs/` (en `esp32dev`, el firmware apaga los LEDs DMD durante la descarga TLS y muestra la barra de progreso en el navegador).
   - Permite subir en 1 clic cualquier `.vsg` creado en Sign Studio.
   - Permite **fijar un rótulo en Preempción Prioridad Máxima** (`DisplayArbiter` `PREEMPT` / `RESUME`) para convertir el panel en un letrero luminoso permanente.
2. **Motor `SignEngine` Multi-Instancia en `Engines` (`allowRotation = true`)**:
   - Permite definir **múltiples instancias independientes de rótulos** dentro de la lista de rotación normal (ej. *Instancia #1: Mikado Takadanobaba 2D* → *Reloj* → *Instancia #2: SEGA Fibra Óptica Giro 3D* → *Clima* → *Instancia #3: Cave Danmaku*).

---

## 📚 Documentación

- [Arquitectura y Pipeline de Renderizado (`ES`)](docs/ARCHITECTURE_ES.md) | [English](docs/ARCHITECTURE.md) | [Français](docs/ARCHITECTURE_FR.md)
- [Contrato Binario `VSG1` y Protocolo Sync ESP32/RPi (`ES`)](docs/VSG_BINARY_CONTRACT_ES.md) | [English](docs/VSG_BINARY_CONTRACT.md) | [Français](docs/VSG_BINARY_CONTRACT_FR.md)
- [Guía de Contribución (`ES`)](CONTRIBUTING_ES.md) | [English](CONTRIBUTING.md) | [Français](CONTRIBUTING_FR.md)

## 📄 Licencia

Distribuido bajo la **[Licencia MIT](LICENSE)**. Los logotipos en `signs/` son recreaciones vectoriales de letreros históricos de videojuegos y salones arcade para simulación personal en pantallas LED; las marcas comerciales pertenecen a sus respectivos propietarios.
