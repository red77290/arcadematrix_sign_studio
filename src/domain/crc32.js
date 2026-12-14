/**
 * @file src/domain/crc32.js
 * @brief Pure zero-dependency IEEE 802.3 CRC32 and deterministic content hash helpers.
 *        100% pure ES2022 domain module (zero Node.js or Browser DOM imports).
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * Computes standard IEEE 802.3 CRC-32 over a byte slice.
 * @param {Uint8Array} bytes
 * @param {number} [start=0]
 * @param {number} [end=bytes.length]
 * @returns {number} Unsigned 32-bit CRC
 */
export function computeCrc32(bytes, start = 0, end = bytes.length) {
  let crc = 0xFFFFFFFF;
  for (let i = start; i < end; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/**
 * Formats an unsigned 32-bit integer as an 8-character lowercase hex digest
 * used in `_catalog/signs.tsv` for lightweight O(log N) version change checks on ESP32.
 * @param {number} u32
 * @returns {string}
 */
export function toHex8(u32) {
  return (u32 >>> 0).toString(16).padStart(8, '0');
}
