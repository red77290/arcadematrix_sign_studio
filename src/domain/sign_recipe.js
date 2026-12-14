/**
 * @file src/domain/sign_recipe.js
 * @brief Pure domain Value Objects, hardware limits, and material recipe normalization
 *        for ArcadeMatrix Vintage & Arcade Vector Signs (`VSG1`).
 *        Zero Node.js, filesystem, or Browser DOM dependencies.
 */

export const VSG_MAGIC = 0x31475356; // Little-Endian "VSG1"
export const VSG_VERSION = 1;
export const VSG_COORD_MAX = 4096;

/**
 * Strict embedded safety limits ensuring every `.vsg` asset decodes cleanly
 * inside the `esp32dev` (no-PSRAM) Sandbox Zone as well as `ESP32-S3` and `RPi`.
 */
export const VSG_LIMITS = Object.freeze({
  MAX_FILE_BYTES: 12288,
  RECOMMENDED_BYTES: 4096,
  MAX_LAYERS: 64,
  MAX_RINGS_PER_LAYER: 128,
  MAX_TOTAL_VERTICES: 2600,
  MAX_CUSTOM_FIBERS: 255,
});

export const FIBER_STYLES = Object.freeze(['none', 'contour', 'starburst', 'stars', 'bulbs', 'custom']);
export const WHEEL_MODES = Object.freeze(['rainbow', 'sega', 'gold_cyan', 'danmaku', 'xbox']);
export const MODES_3D = Object.freeze(['2d', 'spin360', 'gimbal', 'cube4']);
export const SIGN_CATEGORIES = Object.freeze(['arcade_jp', 'publishers', 'consoles', 'custom']);

export const VARIANT_MASKS = Object.freeze({
  all: 0,
  std: 1,
  wide: 2,
  compact: 4,
  tate: 8,
});

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;

/**
 * Validates a canonical sign slug used in `/signs/<slug>.vsg` and `_catalog/signs.tsv`.
 * @param {string} slug
 * @returns {boolean}
 */
export function isValidSignSlug(slug) {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

/**
 * Parses a `#RRGGBB` or `#RGB` hex color string into `[r, g, b]` (`0..255`).
 * @param {string} hex
 * @param {[number, number, number]} [fallback=[255, 255, 255]]
 * @returns {[number, number, number]}
 */
export function parseHexRgb(hex, fallback = [255, 255, 255]) {
  if (typeof hex !== 'string') return fallback;
  const s = hex.trim().replace(/^#/, '');
  if (s.length === 3) {
    const v = parseInt(s[0] + s[0] + s[1] + s[1] + s[2] + s[2], 16);
    if (Number.isNaN(v)) return fallback;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  if (s.length === 6) {
    const v = parseInt(s, 16);
    if (Number.isNaN(v)) return fallback;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  return fallback;
}

/**
 * Formats `[r, g, b]` into `#rrggbb`.
 * @param {number[]} rgb
 * @returns {string}
 */
export function rgbToHex(rgb) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0] || 0)));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1] || 0)));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2] || 0)));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/**
 * Packs `[r, g, b]` (`0..255`) into 16-bit RGB565 unsigned integer (`RRRRRGGGGGGBBBBB`).
 * @param {number[]} rgb
 * @returns {number}
 */
export function packRgb565(rgb) {
  const r5 = (Math.max(0, Math.min(255, rgb[0] | 0)) >> 3) & 0x1F;
  const g6 = (Math.max(0, Math.min(255, rgb[1] | 0)) >> 2) & 0x3F;
  const b5 = (Math.max(0, Math.min(255, rgb[2] | 0)) >> 3) & 0x1F;
  return ((r5 << 11) | (g6 << 5) | b5) >>> 0;
}

/**
 * Unpacks 16-bit RGB565 integer back to `[r, g, b]` (`0..255`) with bit replication.
 * @param {number} c565
 * @returns {[number, number, number]}
 */
export function unpackRgb565(c565) {
  const r5 = (c565 >>> 11) & 0x1F;
  const g6 = (c565 >>> 5) & 0x3F;
  const b5 = c565 & 0x1F;
  return [
    (r5 << 3) | (r5 >>> 2),
    (g6 << 2) | (g6 >>> 4),
    (b5 << 3) | (b5 >>> 2),
  ];
}

/**
 * Normalizes and validates a `recipe.json` sign metadata object.
 * @param {object} raw
 * @returns {object}
 */
export function normalizeSignRecipe(raw = {}) {
  const id = String(raw.id || 'custom_sign').trim().toLowerCase();
  const category = SIGN_CATEGORIES.includes(raw.category) ? raw.category : 'publishers';
  const fiberStyle = FIBER_STYLES.includes(raw.fiberStyle) ? raw.fiberStyle : 'none';
  const wheelMode = WHEEL_MODES.includes(raw.wheelMode) ? raw.wheelMode : 'rainbow';
  const default3d = MODES_3D.includes(raw.default3d) ? raw.default3d : '2d';

  let bgBox = null;
  if (raw.bgBox && typeof raw.bgBox === 'object') {
    bgBox = {
      fill: rgbToHex(parseHexRgb(raw.bgBox.fill, [230, 0, 18])),
      edge: rgbToHex(parseHexRgb(raw.bgBox.edge, [130, 0, 10])),
      border: rgbToHex(parseHexRgb(raw.bgBox.border, [255, 255, 255])),
      neonRim: rgbToHex(parseHexRgb(raw.bgBox.neonRim || raw.bgBox.border, [255, 42, 60])),
    };
  }

  const title = raw.title && typeof raw.title === 'object'
    ? {
        en: String(raw.title.en || raw.tab || id),
        fr: String(raw.title.fr || raw.title.en || raw.tab || id),
        es: String(raw.title.es || raw.title.en || raw.tab || id),
      }
    : {
        en: String(raw.fullTitle || raw.tab || id),
        fr: String(raw.fullTitle || raw.tab || id),
        es: String(raw.fullTitle || raw.tab || id),
      };

  const tech = raw.tech && typeof raw.tech === 'object'
    ? {
        en: String(raw.tech.en || ''),
        fr: String(raw.tech.fr || raw.tech.en || ''),
        es: String(raw.tech.es || raw.tech.en || ''),
      }
    : {
        en: String(raw.tech || ''),
        fr: String(raw.tech || ''),
        es: String(raw.tech || ''),
      };

  return {
    id,
    category,
    tab: String(raw.tab || id),
    title,
    tech,
    fiberStyle,
    wheelMode,
    default3d,
    neonColor: rgbToHex(parseHexRgb(raw.neonColor, [0, 180, 255])),
    chrome: Boolean(raw.chrome),
    bgBox,
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
  };
}
