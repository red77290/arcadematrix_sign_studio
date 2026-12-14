/**
 * @file src/domain/vsg_contract.js
 * @brief Normative binary encoder and decoder for the `VSG1` (`0x31475356`) vector sign format
 *        consumed by ArcadeMatrix (`ESP32`, `ESP32-S3`) and `ArcadeMatrix_RPI` (Rust).
 *
 * Binary Layout (Little-Endian):
 *   Header (24 bytes):
 *     0..3   uint32  magic            = 0x31475356 ("VSG1")
 *     4      uint8   version          = 1
 *     5      uint8   flags            bit0: hasBgBox, bit1: chrome, bits2..4: fiberStyle, bits5..7: wheelMode
 *     6      uint8   mode3dHint       0=2d, 1=spin360, 2=gimbal, 3=cube4
 *     7      uint8   layerCount       1..64
 *     8..9   uint16  aspectQ8         round((bboxWidth / bboxHeight) * 256)
 *     10..11 uint16  customFiberCount 0..255
 *     12..13 uint16  neonColor565
 *     14..15 uint16  boxFill565
 *     16..17 uint16  boxEdge565
 *     18..19 uint16  boxBorder565
 *     20..21 uint16  boxRim565
 *     22..23 uint16  reserved         = 0
 *
 *   Per Layer (`layerCount` entries):
 *     0      uint8   layerFlags       bits0..1: ballastGroup(0..3), bit2: evenodd, bit3: strokeOnly, bits4..7: variantMask
 *     1..3   uint8[3] rgb888          r, g, b (0..255)
 *     4..5   uint16  strokeWidthQ4    stroke width in [0..4096] space * 16 (0 if filled)
 *     6..7   uint16  ringCount        number of polygon/polyline contours in this layer
 *     Per Ring (`ringCount` entries):
 *       0..1 uint16  ringHeader       bits0..14: vertexCount, bit15: closedRing (1=closed, 0=open)
 *       Per Vertex (`vertexCount` entries):
 *         0..1 uint16 x               normalized [0..4096]
 *         2..3 uint16 y               normalized [0..4096]
 *
 *   Custom Fiber Points (`customFiberCount` entries):
 *     0..1   uint16  x                normalized [0..4096]
 *     2..3   uint16  y                normalized [0..4096]
 *     4..5   uint16  phaseQ12         phase [0..4095]
 *
 *   Trailer (4 bytes):
 *     uint32 crc32                    IEEE 802.3 CRC-32 over all preceding bytes [0 .. len-5]
 */

import { computeCrc32, toHex8 } from './crc32.js';
import {
  FIBER_STYLES,
  MODES_3D,
  VSG_COORD_MAX,
  VSG_LIMITS,
  VSG_MAGIC,
  VSG_VERSION,
  WHEEL_MODES,
  normalizeSignRecipe,
  packRgb565,
  parseHexRgb,
  rgbToHex,
  unpackRgb565,
} from './sign_recipe.js';

const HEADER_BYTES = 24;
const TRAILER_BYTES = 4;

function clampCoord(v) {
  return Math.max(0, Math.min(VSG_COORD_MAX, Math.round(v)));
}

/**
 * Encodes a compiled vector sign structure `{ recipe, aspect, layers, customFibers }`
 * into a deterministic `VSG1` `Uint8Array`.
 *
 * @param {object} signData
 * @returns {Uint8Array}
 */
export function encodeVsg(signData) {
  const recipe = normalizeSignRecipe(signData.recipe || {});
  const layers = Array.isArray(signData.layers) ? signData.layers : [];
  const customFibers = Array.isArray(signData.customFibers) ? signData.customFibers : [];

  if (layers.length === 0 || layers.length > VSG_LIMITS.MAX_LAYERS) {
    throw new Error(`VSG1 layerCount out of range [1..${VSG_LIMITS.MAX_LAYERS}]: ${layers.length}`);
  }
  if (customFibers.length > VSG_LIMITS.MAX_CUSTOM_FIBERS) {
    throw new Error(`VSG1 customFiberCount exceeds ${VSG_LIMITS.MAX_CUSTOM_FIBERS}`);
  }

  let totalVertices = 0;
  let bodyBytes = 0;
  for (const ly of layers) {
    const rings = Array.isArray(ly.rings) ? ly.rings : [];
    if (rings.length > VSG_LIMITS.MAX_RINGS_PER_LAYER) {
      throw new Error(`VSG1 ringCount exceeds ${VSG_LIMITS.MAX_RINGS_PER_LAYER}`);
    }
    bodyBytes += 8;
    for (const r of rings) {
      const pts = Array.isArray(r.points) ? r.points : [];
      totalVertices += pts.length;
      bodyBytes += 2 + pts.length * 4;
    }
  }

  if (totalVertices > VSG_LIMITS.MAX_TOTAL_VERTICES) {
    throw new Error(`VSG1 totalVertices (${totalVertices}) exceeds budget ${VSG_LIMITS.MAX_TOTAL_VERTICES}`);
  }

  bodyBytes += customFibers.length * 6;
  const totalBytes = HEADER_BYTES + bodyBytes + TRAILER_BYTES;
  if (totalBytes > VSG_LIMITS.MAX_FILE_BYTES) {
    throw new Error(`VSG1 binary (${totalBytes} B) exceeds MAX_FILE_BYTES (${VSG_LIMITS.MAX_FILE_BYTES} B)`);
  }

  const buf = new ArrayBuffer(totalBytes);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);

  const fiberIdx = Math.max(0, FIBER_STYLES.indexOf(recipe.fiberStyle));
  const wheelIdx = Math.max(0, WHEEL_MODES.indexOf(recipe.wheelMode));
  const mode3dIdx = Math.max(0, MODES_3D.indexOf(recipe.default3d));
  const hasBox = Boolean(recipe.bgBox);
  const flags =
    (hasBox ? 1 : 0) |
    (recipe.chrome ? 2 : 0) |
    ((fiberIdx & 0x07) << 2) |
    ((wheelIdx & 0x07) << 5);

  const aspect = Math.max(0.15, Math.min(12.0, Number(signData.aspect) || 2.0));
  const aspectQ8 = Math.max(32, Math.min(65535, Math.round(aspect * 256)));

  view.setUint32(0, VSG_MAGIC, true);
  view.setUint8(4, VSG_VERSION);
  view.setUint8(5, flags);
  view.setUint8(6, mode3dIdx);
  view.setUint8(7, layers.length);
  view.setUint16(8, aspectQ8, true);
  view.setUint16(10, customFibers.length, true);
  view.setUint16(12, packRgb565(parseHexRgb(recipe.neonColor)), true);

  if (hasBox) {
    view.setUint16(14, packRgb565(parseHexRgb(recipe.bgBox.fill)), true);
    view.setUint16(16, packRgb565(parseHexRgb(recipe.bgBox.edge)), true);
    view.setUint16(18, packRgb565(parseHexRgb(recipe.bgBox.border)), true);
    view.setUint16(20, packRgb565(parseHexRgb(recipe.bgBox.neonRim)), true);
  }
  view.setUint16(22, 0, true);

  let off = HEADER_BYTES;
  for (const ly of layers) {
    const grp = (ly.group || 0) & 0x03;
    const evenOdd = ly.fillRule === 'evenodd' ? 1 : 0;
    const strokeOnly = ly.strokeOnly ? 1 : 0;
    const vMask = (ly.variantMask || 0) & 0x0F;
    const lFlags = grp | (evenOdd << 2) | (strokeOnly << 3) | (vMask << 4);
    const rgb = Array.isArray(ly.rgb) ? ly.rgb : parseHexRgb(ly.color || '#ffffff');
    const swQ4 = Math.max(0, Math.min(65535, Math.round((ly.strokeWidth || 0) * 16)));
    const rings = Array.isArray(ly.rings) ? ly.rings : [];

    view.setUint8(off, lFlags);
    view.setUint8(off + 1, rgb[0] & 255);
    view.setUint8(off + 2, rgb[1] & 255);
    view.setUint8(off + 3, rgb[2] & 255);
    view.setUint16(off + 4, swQ4, true);
    view.setUint16(off + 6, rings.length, true);
    off += 8;

    for (const r of rings) {
      const pts = r.points || [];
      const closedBit = r.closed !== false ? 0x8000 : 0x0000;
      view.setUint16(off, (pts.length & 0x7FFF) | closedBit, true);
      off += 2;
      for (let i = 0; i < pts.length; i++) {
        view.setUint16(off, clampCoord(pts[i][0]), true);
        view.setUint16(off + 2, clampCoord(pts[i][1]), true);
        off += 4;
      }
    }
  }

  for (const fp of customFibers) {
    view.setUint16(off, clampCoord(fp.x), true);
    view.setUint16(off + 2, clampCoord(fp.y), true);
    const ph = Math.max(0, Math.min(4095, Math.round(((fp.phase || 0) % 1) * 4095)));
    view.setUint16(off + 4, ph, true);
    off += 6;
  }

  const crc = computeCrc32(u8, 0, off);
  view.setUint32(off, crc, true);
  return u8;
}

/**
 * Decodes and validates a `VSG1` binary buffer back into normalized layers and recipe metadata.
 * Throws an explicit Error if magic, version, bounds, or CRC-32 check fails.
 *
 * @param {Uint8Array} bytes
 * @returns {object}
 */
export function decodeVsg(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < HEADER_BYTES + TRAILER_BYTES) {
    throw new Error('VSG1 buffer too short');
  }
  if (bytes.byteLength > VSG_LIMITS.MAX_FILE_BYTES) {
    throw new Error(`VSG1 buffer exceeds MAX_FILE_BYTES (${bytes.byteLength})`);
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== VSG_MAGIC) {
    throw new Error(`Invalid VSG magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint8(4);
  if (version !== VSG_VERSION) {
    throw new Error(`Unsupported VSG version: ${version}`);
  }

  const expectedCrc = view.getUint32(bytes.byteLength - 4, true);
  const actualCrc = computeCrc32(bytes, 0, bytes.byteLength - 4);
  if (expectedCrc !== actualCrc) {
    throw new Error(`VSG1 CRC32 mismatch: expected 0x${toHex8(expectedCrc)}, got 0x${toHex8(actualCrc)}`);
  }

  const flags = view.getUint8(5);
  const hasBox = Boolean(flags & 1);
  const chrome = Boolean(flags & 2);
  const fiberStyle = FIBER_STYLES[(flags >>> 2) & 0x07] || 'none';
  const wheelMode = WHEEL_MODES[(flags >>> 5) & 0x07] || 'rainbow';
  const default3d = MODES_3D[view.getUint8(6)] || '2d';
  const layerCount = view.getUint8(7);
  const aspect = view.getUint16(8, true) / 256;
  const customFiberCount = view.getUint16(10, true);
  const neonColor = rgbToHex(unpackRgb565(view.getUint16(12, true)));

  let bgBox = null;
  if (hasBox) {
    bgBox = {
      fill: rgbToHex(unpackRgb565(view.getUint16(14, true))),
      edge: rgbToHex(unpackRgb565(view.getUint16(16, true))),
      border: rgbToHex(unpackRgb565(view.getUint16(18, true))),
      neonRim: rgbToHex(unpackRgb565(view.getUint16(20, true))),
    };
  }

  let off = HEADER_BYTES;
  const limitOff = bytes.byteLength - TRAILER_BYTES;
  const layers = [];
  let totalVertices = 0;

  for (let l = 0; l < layerCount; l++) {
    if (off + 8 > limitOff) throw new Error('Truncated VSG1 layer header');
    const lFlags = view.getUint8(off);
    const rgb = [view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3)];
    const strokeWidth = view.getUint16(off + 4, true) / 16;
    const ringCount = view.getUint16(off + 6, true);
    off += 8;

    const rings = [];
    for (let r = 0; r < ringCount; r++) {
      if (off + 2 > limitOff) throw new Error('Truncated VSG1 ring header');
      const rHdr = view.getUint16(off, true);
      const closed = Boolean(rHdr & 0x8000);
      const vCount = rHdr & 0x7FFF;
      off += 2;
      if (off + vCount * 4 > limitOff) throw new Error('Truncated VSG1 vertex array');
      const points = new Array(vCount);
      for (let v = 0; v < vCount; v++) {
        points[v] = [view.getUint16(off, true), view.getUint16(off + 2, true)];
        off += 4;
      }
      totalVertices += vCount;
      rings.push({ closed, points });
    }

    layers.push({
      group: lFlags & 0x03,
      fillRule: (lFlags & 0x04) ? 'evenodd' : 'nonzero',
      strokeOnly: Boolean(lFlags & 0x08),
      variantMask: (lFlags >>> 4) & 0x0F,
      rgb,
      color: rgbToHex(rgb),
      strokeWidth,
      rings,
    });
  }

  const customFibers = [];
  for (let f = 0; f < customFiberCount; f++) {
    if (off + 6 > limitOff) throw new Error('Truncated VSG1 custom fiber table');
    customFibers.push({
      x: view.getUint16(off, true),
      y: view.getUint16(off + 2, true),
      phase: view.getUint16(off + 4, true) / 4095,
    });
    off += 6;
  }

  return {
    byteLength: bytes.byteLength,
    crcHex: toHex8(actualCrc),
    aspect,
    totalVertices,
    recipe: {
      fiberStyle,
      wheelMode,
      default3d,
      neonColor,
      chrome,
      bgBox,
    },
    layers,
    customFibers,
  };
}
