# Contrat Normatif Binaire `VSG1` & Intégration Bi-Mode ESP32 / RPi

🇬🇧 [English](VSG_BINARY_CONTRACT.md) | 🇫🇷 **Français** | 🇪🇸 [Español](VSG_BINARY_CONTRACT_ES.md)

Ce document définit le contrat normatif inter-dépôts entre **`arcadematrix_sign_studio`**, **`ArcadeMatrix`** (firmware C++17 `ESP32` / `ESP32-S3`) et **`ArcadeMatrix_RPI`** (démon Linux `Rust`).

---

## 1. Pourquoi `VSG1` ? (Sobriété Flash Dual-OTA & Zéro-PSRAM sur `esp32dev`)

Sur `esp32dev` (`4 Mo` de Flash avec partitions Dual-OTA `0x1F0000` obligatoires selon `ADR-0006`, `0` PSRAM), la marge Flash restante du firmware unifié est d'environ `~43 Ko`. Embarquer un parseur XML/SVG W3C et un moteur de tessellation Bézier/Arcs saturerait la Flash et fragmenterait la DRAM interne.

**`VSG1` déporte toute l'analyse XML, les transformations affines et l'aplatissement des courbes en amont** dans `arcadematrix_sign_studio` :
- Les courbes sont pré-aplaties et simplifiées (Ramer-Douglas-Peucker) en anneaux polygonaux normalisés **`uint16_t [0..4096]`**.
- La taille moyenne d'une enseigne compilée sur les 42 modèles du catalogue est de **`1.56 Ko`** (`65.8 Ko` au total pour les 42 enseignes ; plafond strict `12 288` octets, `<= 2 600` sommets).
- Le firmware n'a besoin que d'un rastériseur entier scanline + EDT 2 passes (`~8–10 Ko` de code C++) logé dans la Sandbox Zone existante, ce qui conserve **un unique firmware `esp32dev` complet** sans sacrifier Showcase ni le Dual-OTA.

---

## 2. Spécification Octet par Octet du Format `VSG1` (Little-Endian)

### 2.1 En-Tête Fixe (`24` octets)

| Offset | Type | Champ | Description |
| :--- | :--- | :--- | :--- |
| `0..3` | `uint32` | `magic` | `0x31475356` (`"VSG1"` en ASCII Little-Endian) |
| `4` | `uint8` | `version` | `1` |
| `5` | `uint8` | `flags` | `bit0` : `hasBgBox`, `bit1` : `chrome`, `bits2..4` : `fiberStyle` (`0..5`), `bits5..7` : `wheelMode` (`0..4`) |
| `6` | `uint8` | `mode3dHint` | `0=2d`, `1=spin360`, `2=gimbal`, `3=cube4` |
| `7` | `uint8` | `layerCount` | `1..64` |
| `8..9` | `uint16` | `aspectQ8` | `round((bboxWidth / bboxHeight) * 256)` |
| `10..11` | `uint16` | `customFiberCount` | `0..255` |
| `12..13` | `uint16` | `neonColor565` | Couleur néon principale RGB565 |
| `14..15` | `uint16` | `boxFill565` | Centre du caisson RGB565 (`0` si `!hasBgBox`) |
| `16..17` | `uint16` | `boxEdge565` | Bord du caisson RGB565 |
| `18..19` | `uint16` | `boxBorder565` | Cadre du caisson RGB565 |
| `20..21` | `uint16` | `boxRim565` | Liseré néon externe du caisson RGB565 |
| `22..23` | `uint16` | `reserved` | `0` |

Index des énumérations :
- `fiberStyle` : `0=none`, `1=contour`, `2=starburst`, `3=stars`, `4=bulbs`, `5=custom`
- `wheelMode` : `0=rainbow`, `1=sega`, `2=gold_cyan`, `3=danmaku`, `4=xbox`

### 2.2 Flux des Calques (`layerCount` entrées)

Chaque calque débute par un en-tête de `8` octets suivi de `ringCount` anneaux :
- `0` (`uint8` `layerFlags`) :
  - `bits0..1` : `ballastGroup` (`0..3`)
  - `bit2` : `evenOdd` (`1 = evenodd`, `0 = nonzero`)
  - `bit3` : `strokeOnly` (`1 = contour ouvert/fermé`, `0 = polygone plein`)
  - `bits4..7` : `variantMask` (`0=all`, `1=std`, `2=wide`, `4=compact`, `8=tate`)
- `1..3` (`uint8[3]` `rgb888`) : `R, G, B` (`0..255`)
- `4..5` (`uint16` `strokeWidthQ4`) : épaisseur dans l'espace `[0..4096]` $\times 16$ (`0` si rempli)
- `6..7` (`uint16` `ringCount`) : `1..128`

Chaque anneau :
- `0..1` (`uint16` `ringHeader`) : `bits0..14 = vertexCount`, `bit15 = closedRing` (`0x8000` fermé, `0x0000` ouvert)
- `vertexCount` sommets de `4` octets chacun : `uint16 x` (`0..4096`), `uint16 y` (`0..4096`).

### 2.3 Table des Fibres Optiques Peintes (`customFiberCount` $\times 6$ octets)

- `0..1` (`uint16` `x`) : coordonnée normalisée `[0..4096]`
- `2..3` (`uint16` `y`) : coordonnée normalisée `[0..4096]`
- `4..5` (`uint16` `phaseQ12`) : phase sur la roue `[0..4095]` (`phase = phaseQ12 / 4095.0f`)

### 2.4 Pied d'Intégrité (`4` octets)

- `len-4 .. len-1` (`uint32` `crc32`) : CRC-32 IEEE 802.3 (`0xEDB88320`) calculé sur `[0 .. len-5]`. Tout binaire altéré DOIT être rejeté avant décodage.

---

## 3. Architecture Bi-Mode WebUI & Engine (Préemption + Rotation Multi-Instance)

Les enseignes DOIVENT fonctionner à la fois en **préemption priorité max** (comme `FrontendSyncEngine`) et en **rotation d'engines multi-instances** :

1. **Section Dédiée `Enseignes` (`Signs`) dans la WebUI ArcadeMatrix** :
   - Gère la bibliothèque locale microSD `/signs/*.vsg`, l'envoi de `.vsg` personnalisés et la synchronisation directe depuis le `_catalog/` GitHub.
   - Offre le bouton d'**Épinglage en Préemption Priorité Max** (`DisplayArbiter` `PREEMPT` / `RESUME`) : fige immédiatement l'enseigne choisie par-dessus la rotation normale, et reprend la rotation dès relâchement.
2. **Moteur `SignEngine` Multi-Instance dans la Section `Engines` (`EngineRegistry`, `allowRotation = true`)** :
   - Enregistré comme engine instanciable dans la playlist afin que l'utilisateur puisse définir **plusieurs instances distinctes d'enseignes** en rotation (ex. *Instance #1 : `mikado_tokyo` 2D 20s* → *Horloge 15s* → *Instance #2 : `sega_fo` Rotation 3D 25s* → *Météo*).
   - Configuration par instance sobre : `sign_id` (slug dans `/signs/`), `mode_3d` (`auto` / `2d` / `spin360` / `gimbal` / `cube4`) et `wheel_mode` (`auto` ou palette forcée).

---

## 4. Synchronisation GitHub `_catalog/` & Protocole `esp32dev` (LEDs DMD Éteintes + Barre de Progression)

### 4.1 Endpoints Catalogue GitHub (Zéro Packaging Manuel)

- Manifeste TSV compact trié ASCII (`~2.2 Ko`, lecture flux ligne à ligne `0` RAM) :
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.tsv`
  Format : `<slug>\t<crc32_hex8>\t<bytes>\t<category>\t<tab>\n`
- Manifeste JSON riche pour la WebUI :
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs.json`
- Binaire `VSG1` individuel :
  `https://raw.githubusercontent.com/red77290/arcadematrix_sign_studio/main/_catalog/signs/<slug>.vsg`

### 4.2 Chronologie Matérielle de Synchronisation

- **En Rotation Normale ou Préemption (`TOUTES` cibles)** :
  - `SignEngine::activate()` lit exclusivement `/signs/<slug>.vsg` depuis la microSD en `< 3 ms` sous `SdLockGuard` borné (`0` tâche TLS de fond sur `esp32dev`).
- **Lors d'une Synchronisation Catalogue Lancée depuis la WebUI (`POST /api/signs/sync`)** :
  - **Sur `esp32dev` (Sans PSRAM)** :
    1. Passe en mode quiescent (même pattern que `WebUiSyncEngine` / OTA) : **évince l'engine Sandbox actif et éteint les LEDs DMD HUB75** (`dmdBlanked = true`) pour libérer toute la DRAM interne contiguë nécessaire à mbedTLS + écriture SD sans conflit DMA/Wi-Fi.
    2. Ouvre **une seule** session HTTPS Keep-Alive `SecureHttpSession` (`ScopedTlsHandshakeLock`) vers `raw.githubusercontent.com:443`.
    3. Lit `_catalog/signs.tsv` ligne par ligne, compare chaque `<crc32_hex8>` aux fichiers `/signs/<slug>.vsg` locaux et ne télécharge que les `.vsg` nouveaux ou modifiés (`65.8 Ko` au total à froid -> `< 3 secondes` en Keep-Alive).
    4. Met à jour `GET /api/signs/sync-status` à chaque fichier pour piloter la **barre de progression en temps réel sur le navigateur** (`dmdBlanked: true`, `completed`, `total`, `currentSlug`).
    5. Ferme proprement la session TLS puis rallume la dalle LED DMD.
  - **Sur `ESP32-S3` (8 Mo PSRAM) & `ArcadeMatrix_RPI` (Rust)** :
    - Synchronisation en arrière-plan et téléchargement à la volée (`dmdBlanked = false`) sans éteindre les LEDs DMD.

### 4.3 Endpoints HTTP Normatifs sur la Dalle

| Méthode & Route | Rôle |
| :--- | :--- |
| `GET /api/signs/catalog` | Liste les `/signs/*.vsg` présents sur la dalle + état de préemption actif |
| `POST /api/signs/preempt` | Corps `{"id":"mikado_tokyo","mode3d":"spin360"}` — épingle en priorité max |
| `DELETE /api/signs/preempt` | Relâche la préemption et reprend la rotation normale des engines |
| `POST /api/signs/upload?id=<slug>` | Upload binaire `VSG1` (`application/octet-stream`), vérifie magic + CRC-32 avant écriture SD atomique |
| `POST /api/signs/sync` | Lance la synchronisation différentielle `_catalog/signs.tsv` (éteint le DMD sur `esp32dev`) |
| `GET /api/signs/sync-status` | Retourne `{"state":"syncing\|done\|error","dmdBlanked":true,"completed":18,"total":42,"currentSlug":"mikado_tokyo"}` |
