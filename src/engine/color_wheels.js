/**
 * @file src/engine/color_wheels.js
 * @brief Dichroic halogen color-wheel palettes and fast RGB interpolation helpers
 *        for 1980s/1990s fiber-optic retail & arcade Game Center signs.
 */

export const DICHROIC_PALETTES = Object.freeze({
  rainbow: Object.freeze([
    [255, 45, 115],
    [255, 165, 20],
    [255, 245, 75],
    [40, 255, 145],
    [0, 220, 255],
    [120, 95, 255],
    [255, 70, 235],
  ]),
  sega: Object.freeze([
    [255, 255, 255],
    [130, 235, 255],
    [0, 175, 255],
    [80, 125, 255],
    [220, 245, 255],
    [255, 215, 95],
  ]),
  gold_cyan: Object.freeze([
    [255, 225, 95],
    [255, 255, 255],
    [85, 235, 255],
    [255, 130, 45],
    [255, 245, 170],
  ]),
  danmaku: Object.freeze([
    [255, 45, 200],
    [255, 110, 255],
    [160, 75, 255],
    [0, 235, 255],
    [255, 235, 110],
  ]),
  xbox: Object.freeze([
    [80, 255, 70],
    [210, 255, 130],
    [255, 255, 255],
    [16, 205, 50],
    [150, 255, 90],
  ]),
});

/**
 * Samples a smooth RGB color `[r, g, b]` along a continuous rotating dichroic glass wheel (`t` in `[0..1)`).
 * @param {string} modeName
 * @param {number} t
 * @returns {[number, number, number]}
 */
export function sampleDichroicWheel(modeName, t) {
  const pal = DICHROIC_PALETTES[modeName] || DICHROIC_PALETTES.rainbow;
  const n = pal.length;
  const u = (((t % 1) + 1) % 1) * n;
  const i0 = Math.floor(u) % n;
  const i1 = (i0 + 1) % n;
  const f = u - Math.floor(u);
  const c0 = pal[i0];
  const c1 = pal[i1];
  return [
    c0[0] + (c1[0] - c0[0]) * f,
    c0[1] + (c1[1] - c0[1]) * f,
    c0[2] + (c1[2] - c0[2]) * f,
  ];
}
