# ArcadeMatrix Sign Studio

🇬🇧 [English](README.md) | 🇫🇷 **Français** | 🇪🇸 [Español](README_ES.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-00c8ff.svg)](LICENSE)
[![CI](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/ci.yml)
[![Docker GHCR](https://github.com/red77290/arcadematrix_sign_studio/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/red77290/arcadematrix_sign_studio/pkgs/container/arcadematrix_sign_studio)

**ArcadeMatrix Sign Studio** est un studio Web zéro-dépendance, un **compilateur vectoriel isomorphe `VSG1`**, un **simulateur LED HUB75 60 FPS 2D/3D** et un **catalogue canonique de 42 enseignes mythiques d'éditeurs de jeux vidéo, de consoles et de Game Centers japonais** conçu pour [`ArcadeMatrix`](https://github.com/red77290/ArcadeMatrix) (`ESP32` / `ESP32-S3`) et [`ArcadeMatrix_RPI`](https://github.com/red77290/ArcadeMatrix_RPI) (Raspberry Pi).

---

## ✨ Fonctionnalités Clés

1. **Un Simple Logo SVG 2D Plat Suffit** :
   - Glissez-déposez n'importe quel fichier `.svg` 2D plat (ou vectorisez une photo de façade prise de biais grâce au **Redresseur de Perspective 4 Coins** intégré).
   - **Tout le reste est calculé dynamiquement par l'engine** à n'importe quelle résolution HUB75 (`64×32`, `128×32`, `128×64`, `256×64`, `64×64`, `64×128` TATE) :
     - Halo gaz néon physique par transformée de distance euclidienne exacte (**EDT**) et allumage starter ballast magnétique (`G0..G3`).
     - Caisson lumineux acrylique thermoformé (`bgBox`) et balayage métallique **Chrome CPS**.
     - **Roues halogènes dichroïques de fibre optique** (`contour`, `starburst`, `stars`, ampoules foraines `bulbs`, plus un **Pinceau Fibre Optique interactif** directement sur la dalle LED).
     - **Projection volumétrique 3D temps réel** : `2D Face`, `3D Rotation 360°` (double-face avec tranche extrudée), `3D Cardan` et `3D Cube Toit d'Akihabara 4 Faces` (ainsi que la rotation libre à la souris ou au doigt).
2. **42 Enseignes Authentiques Jeux Vidéo & Salles d'Arcade (`65.8 Ko` au total !)** :
   - **Game Centers Tokyo** : Caisson historique **Takadanobaba Game Center Mikado** (`高田馬場ゲーセン ミカド`), Néon officiel **Mikado** (`ゲーセン ミカド`), **Taito Station**, **HEY Akihabara**, **Club SEGA / GiGO**, **SEGA Akihabara Tour Rouge**, `100¥ 1PLAY Insert Coin`.
   - **Éditeurs & Légendes du Shmup** : **SEGA** (Classique, Fibre Optique Double-Rail 1992, Tube Néon Verre), **Cave** (`株式会社ケイブ` Danmaku), **Capcom** (Chrome CPS-1 & Caisson CPS-2), **Taito** (Boomerang 1988), **Namco**, **SNK**, **Neo-Geo** (AES Or 100 Mega Shock & MVS 330 Mega), **Konami** (Double Vague 1986), **Irem**, **Toaplan**, **Psikyo** (`彩京`), **Data East**, **Midway**, **Tecmo**, **Jaleco**, **Atari** (Fuji Fibre Optique), **Bandai**.
   - **Consoles** : **Nintendo** (Caisson Rouge `#E60012`, World of Nintendo Fibre Optique, Double Néon Bleu/Rubis 1987, Super Famicom, SNES, GameCube 3D), **PlayStation** (Emblème 3D 1994, Vitrine Néon `△ ○ × □`, PS2 Filaire), **Dreamcast** (Spirale Orange Fibre & Spirale Bleue PAL), **Mega Drive JP**, **Genesis**, **PC Engine**, **Xbox**.
3. **Catalogue `_catalog/` Temps Réel sans Packaging Manuel (`ESP32`, `ESP32-S3`, `RPi`)** :
   - Chaque push sur `main` compile automatiquement `signs/<categorie>/<slug>/{logo.svg,recipe.json}` vers `_catalog/signs/<slug>.vsg` (`~1.5 Ko` par enseigne), `_catalog/signs.tsv` et `_catalog/signs.json`.
   - `ArcadeMatrix` et `ArcadeMatrix_RPI` récupèrent directement ces fichiers sur GitHub — y compris sur **`esp32dev` (4 Mo Flash, 0 PSRAM)** en éteignant temporairement les LEDs DMD avec une barre de progression en direct sur le navigateur.
4. **100 % Trilingue (`EN` / `FR` / `ES`) & Utilisable Partout** :
   - Pur ES Modules JavaScript (`0` dépendance npm externe), exécutable sur **GitHub Pages**, en conteneur **Docker / GHCR** (`amd64` + `arm64`, même packaging que `dmd_media_showcase`) ou en local via Node.js 22+.

---

## 🚀 Démarrage Rapide (3 Modes d'Exécution)

### 1. Studio Web en Ligne (GitHub Pages — Zéro Installation)
Ouvrez directement **`https://red77290.github.io/arcadematrix_sign_studio/`** dans votre navigateur.

### 2. Docker / Docker Compose (Multi-Arch `amd64` & `arm64`, aligné sur `dmd_media_showcase`)
```bash
docker run -d --name arcadematrix_sign_studio -p 8896:8896 ghcr.io/red77290/arcadematrix_sign_studio:latest
```
Ou avec `docker compose` :
```bash
docker compose up -d
```
Puis ouvrez `http://localhost:8896` (endpoint healthcheck : `http://localhost:8896/api/v1/health`).

### 3. Local Pur Node.js (`0` `npm install` requis !)
```bash
git clone https://github.com/red77290/arcadematrix_sign_studio.git
cd arcadematrix_sign_studio
npm start          # Lance le serveur HTTP sur http://0.0.0.0:8896
npm run build:catalog
npm test
```

---

## 🔗 Intégration Bi-Mode sur ArcadeMatrix (Préemption + Rotation Multi-Instance)

Exactement comme `FrontendSyncEngine`, les enseignes vectorielles fonctionnent selon **deux modes complémentaires** dans l'écosystème `ArcadeMatrix` (`ESP32` / `ESP32-S3`) et `ArcadeMatrix_RPI` (Rust) :

1. **Section WebUI Dédiée `Enseignes` (`Signs`) — Sync Catalogue & Préemption Priorité Max** :
   - Synchronise `_catalog/signs.tsv` + `.vsg` depuis GitHub vers la microSD `/signs/` (sur `esp32dev`, le firmware éteint les LEDs DMD pendant le téléchargement TLS et alimente la barre de progression du navigateur).
   - Permet d'envoyer en 1 clic un `.vsg` personnalisé créé dans Sign Studio.
   - Permet d'**épingler une enseigne en Préemption Priorité Max** (`DisplayArbiter` `PREEMPT` / `RESUME`) pour transformer instantanément la dalle en véritable enseigne lumineuse de salle d'arcade.
2. **Moteur `SignEngine` Multi-Instance dans `Engines` (`allowRotation = true`)** :
   - Permet de créer **plusieurs instances distinctes d'enseignes** dans la playlist de rotation normale (ex. *Instance #1 : Mikado Takadanobaba 2D* → *Horloge* → *Instance #2 : SEGA Fibre Optique Rotation 3D* → *Météo* → *Instance #3 : Cave Danmaku*).

---

## 📚 Documentation

- [Architecture & Pipeline de Rendu (`FR`)](docs/ARCHITECTURE_FR.md) | [English](docs/ARCHITECTURE.md) | [Español](docs/ARCHITECTURE_ES.md)
- [Contrat Binaire `VSG1` & Protocole Sync ESP32/RPi (`FR`)](docs/VSG_BINARY_CONTRACT_FR.md) | [English](docs/VSG_BINARY_CONTRACT.md) | [Español](docs/VSG_BINARY_CONTRACT_ES.md)
- [Guide de Contribution (`FR`)](CONTRIBUTING_FR.md) | [English](CONTRIBUTING.md) | [Español](CONTRIBUTING_ES.md)

## 📄 Licence

Distribué sous **[Licence MIT](LICENSE)**. Les logotypes présents dans `signs/` sont des recréations vectorielles d'enseignes historiques de jeux vidéo et salles d'arcade à des fins de simulation personnelle sur afficheur LED ; les marques citées appartiennent à leurs propriétaires respectifs.
