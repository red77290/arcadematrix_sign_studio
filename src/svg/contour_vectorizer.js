/**
 * @file src/svg/contour_vectorizer.js
 * @brief Pure isomorphic Bitmap / Storefront Photo -> Clean 2D Vector SVG Tracer.
 *        Includes 4-corner perspective homography rectification, color-band segmentation,
 *        8-connected boundary loop tracing, Chaikin smoothing, and RDP simplification.
 */

import { rgbToHex } from '../domain/sign_recipe.js';
import { simplifyRing } from './svg_path_flattener.js';

/**
 * Solves 8x8 linear system for 4-point projective homography mapping destination `[0..dstW]x[0..dstH]`
 * back into source quadrilateral `corners = [[x0,y0], [x1,y1], [x2,y2], [x3,y3]]` (NW, NE, SE, SW).
 */
function solveHomography(dstW, dstH, corners) {
  const src = [
    [0, 0],
    [dstW, 0],
    [dstW, dstH],
    [0, dstH],
  ];
  const A = [];
  const B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = corners[i];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
    B.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
    B.push(v);
  }

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let row = col + 1; row < 8; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    [A[col], A[pivot]] = [A[pivot], A[col]];
    [B[col], B[pivot]] = [B[pivot], B[col]];
    const div = A[col][col] || 1e-12;
    for (let j = col; j < 8; j++) A[col][j] /= div;
    B[col] /= div;
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < 8; j++) A[row][j] -= factor * A[col][j];
      B[row] -= factor * B[col];
    }
  }
  return [...B, 1];
}

/**
 * Rectifies a skewed storefront sign image (`RGBA Uint8ClampedArray`) from 4 quad corners (NW, NE, SE, SW).
 */
export function rectifyPerspectiveRgba(srcRgba, srcW, srcH, corners, dstW = 256, dstH = 144) {
  const H = solveHomography(dstW, dstH, corners);
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const denom = H[6] * x + H[7] * y + 1;
      const sx = Math.round((H[0] * x + H[1] * y + H[2]) / denom);
      const sy = Math.round((H[3] * x + H[4] * y + H[5]) / denom);
      const dOff = (y * dstW + x) * 4;
      if (sx >= 0 && sx < srcW && sy >= 0 && sy < srcH) {
        const sOff = (sy * srcW + sx) * 4;
        out[dOff] = srcRgba[sOff];
        out[dOff + 1] = srcRgba[sOff + 1];
        out[dOff + 2] = srcRgba[sOff + 2];
        out[dOff + 3] = srcRgba[sOff + 3];
      }
    }
  }
  return { data: out, width: dstW, height: dstH };
}

/**
 * Traces binary mask (`Uint8Array` of length `w * h`, `1` = foreground) into SVG `<path d>` string.
 */
export function traceBinaryMaskToSvgPath(mask, w, h, epsilon = 0.85, minArea = 8.0) {
  const adj = new Map();
  const keyOf = (x, y) => (y << 16) | x;

  function addEdge(x1, y1, x2, y2) {
    const k = keyOf(x1, y1);
    let list = adj.get(k);
    if (!list) {
      list = [];
      adj.set(k, list);
    }
    list.push([x2, y2]);
  }

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (!mask[row + x]) continue;
      if (y === 0 || !mask[(y - 1) * w + x]) addEdge(x, y, x + 1, y);
      if (x === w - 1 || !mask[row + x + 1]) addEdge(x + 1, y, x + 1, y + 1);
      if (y === h - 1 || !mask[(y + 1) * w + x]) addEdge(x + 1, y + 1, x, y + 1);
      if (x === 0 || !mask[row + x - 1]) addEdge(x, y + 1, x, y);
    }
  }

  const subpaths = [];
  while (adj.size > 0) {
    const firstKey = adj.keys().next().value;
    const sx = firstKey & 0xFFFF;
    const sy = firstKey >>> 16;
    const loop = [[sx, sy]];
    let cx = sx, cy = sy;

    while (true) {
      const ck = keyOf(cx, cy);
      const list = adj.get(ck);
      if (!list || list.length === 0) break;
      const [nx, ny] = list.pop();
      if (list.length === 0) adj.delete(ck);
      if (nx === sx && ny === sy) break;
      loop.push([nx, ny]);
      cx = nx;
      cy = ny;
    }

    if (loop.length < 6) continue;
    let area2 = 0;
    for (let i = 0; i < loop.length; i++) {
      const [x1, y1] = loop[i];
      const [x2, y2] = loop[(i + 1) % loop.length];
      area2 += x1 * y2 - x2 * y1;
    }
    if (Math.abs(area2) * 0.5 < minArea) continue;

    // 1-pass Chaikin corner smoothing + RDP simplification
    const smooth = [];
    for (let i = 0; i < loop.length; i++) {
      const p0 = loop[i];
      const p1 = loop[(i + 1) % loop.length];
      smooth.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
      smooth.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
    }
    const simp = simplifyRing(smooth, true, epsilon);
    if (simp.length >= 3) {
      subpaths.push(
        'M' + simp.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join('L') + 'Z'
      );
    }
  }

  return subpaths.join(' ');
}

/**
 * Vectorizes an RGBA bitmap (`{ data, width, height }`) into a clean multi-color W3C 2D SVG document.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} img
 * @param {object} [opts={}]
 * @param {'dark_bg'|'light_lightbox'} [opts.mode='dark_bg']
 * @param {number} [opts.threshold=110]
 * @returns {string} Standalone `.svg` XML string
 */
export function vectorizeRgbaToSvg(img, opts = {}) {
  const { data, width: w, height: h } = img;
  const mode = opts.mode || 'dark_bg';
  const thresh = Number(opts.threshold ?? 110);

  if (mode === 'light_lightbox') {
    // Dark calligraphy/ink on light acrylic lightbox (like Takadanobaba Game Center Mikado!)
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const a = data[i * 4 + 3];
      const lum = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
      if (a > 96 && lum < thresh) mask[i] = 1;
    }
    const d = traceBinaryMaskToSvgPath(mask, w, h, 0.85, 7.0);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">\n  <path fill="#110d0a" fill-rule="evenodd" d="${d}"/>\n</svg>\n`;
  }

  // Quantize bright foreground pixels into up to 4 dominant hue buckets
  const buckets = new Map();
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    if (a < 96 || (r + g + b) < thresh) continue;
    const qr = Math.min(255, Math.round(r / 64) * 64);
    const qg = Math.min(255, Math.round(g / 64) * 64);
    const qb = Math.min(255, Math.round(b / 64) * 64);
    const hex = rgbToHex([qr, qg, qb]);
    buckets.set(hex, (buckets.get(hex) || 0) + 1);
  }

  const topColors = [...buckets.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([hex]) => hex);

  if (topColors.length === 0) topColors.push('#ffffff');

  const parsedPalette = topColors.map(hex => ({
    hex,
    rgb: [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)],
    mask: new Uint8Array(w * h),
  }));

  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], a = data[i * 4 + 3];
    if (a < 96 || (r + g + b) < thresh) continue;
    let best = 0, bestD = 1e9;
    for (let c = 0; c < parsedPalette.length; c++) {
      const pr = parsedPalette[c].rgb;
      const dist = (r - pr[0]) ** 2 + (g - pr[1]) ** 2 + (b - pr[2]) ** 2;
      if (dist < bestD) { bestD = dist; best = c; }
    }
    parsedPalette[best].mask[i] = 1;
  }

  const pathTags = [];
  parsedPalette.forEach((entry, idx) => {
    const d = traceBinaryMaskToSvgPath(entry.mask, w, h, 0.85, 6.0);
    if (d) {
      pathTags.push(`  <path fill="${entry.hex}" fill-rule="evenodd" data-group="${idx}" d="${d}"/>`);
    }
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">\n${pathTags.join('\n')}\n</svg>\n`;
}
