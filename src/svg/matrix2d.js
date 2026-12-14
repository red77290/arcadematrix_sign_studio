/**
 * @file src/svg/matrix2d.js
 * @brief Pure 2D affine transformation matrix utilities `[a, b, c, d, e, f]` for SVG flattening.
 */

export const IDENTITY_2D = Object.freeze([1, 0, 0, 1, 0, 0]);

/**
 * Multiplies two 2D affine matrices `m1 * m2`.
 * @param {number[]} m1
 * @param {number[]} m2
 * @returns {number[]}
 */
export function multiplyMatrix2D(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Applies a 2D affine matrix `m` to point `(x, y)`.
 * @param {number[]} m
 * @param {number} x
 * @param {number} y
 * @returns {[number, number]}
 */
export function applyMatrix2D(m, x, y) {
  return [
    m[0] * x + m[2] * y + m[4],
    m[1] * x + m[3] * y + m[5],
  ];
}

/**
 * Computes average linear scale factor of a 2D matrix (for stroke-width scaling).
 * @param {number[]} m
 * @returns {number}
 */
export function matrixAverageScale(m) {
  const sx = Math.hypot(m[0], m[1]);
  const sy = Math.hypot(m[2], m[3]);
  return (sx + sy) * 0.5;
}

/**
 * Parses an SVG `transform="..."` attribute string (`matrix`, `translate`, `scale`, `rotate`, `skewX`, `skewY`).
 * @param {string} transformStr
 * @returns {number[]}
 */
export function parseSvgTransform(transformStr) {
  let m = [1, 0, 0, 1, 0, 0];
  if (!transformStr || typeof transformStr !== 'string') return m;

  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match;
  while ((match = re.exec(transformStr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = (match[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);

    if (fn === 'matrix' && nums.length === 6) {
      m = multiplyMatrix2D(m, nums);
    } else if (fn === 'translate' && nums.length >= 1) {
      m = multiplyMatrix2D(m, [1, 0, 0, 1, nums[0], nums.length > 1 ? nums[1] : 0]);
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums.length > 1 ? nums[1] : sx;
      m = multiplyMatrix2D(m, [sx, 0, 0, sy, 0, 0]);
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      if (nums.length >= 3) {
        m = multiplyMatrix2D(m, [1, 0, 0, 1, nums[1], nums[2]]);
        m = multiplyMatrix2D(m, [c, s, -s, c, 0, 0]);
        m = multiplyMatrix2D(m, [1, 0, 0, 1, -nums[1], -nums[2]]);
      } else {
        m = multiplyMatrix2D(m, [c, s, -s, c, 0, 0]);
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      m = multiplyMatrix2D(m, [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0]);
    } else if (fn === 'skewy' && nums.length >= 1) {
      m = multiplyMatrix2D(m, [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0]);
    }
  }
  return m;
}
