/**
 * @file src/engine/edt_distance.js
 * @brief Exact 2-pass O(W*H) Felzenszwalb-Huttenlocher parabolic Euclidean Distance Transform (EDT).
 *        Computes exact nearest-tube distance and nearest-seed index for physical neon gas falloff.
 */

const INF_DIST = 1e12;

/**
 * Computes the exact Euclidean distance and nearest seed pixel index for every pixel in `W x H`.
 * @param {Uint8Array} seedMask `1` on neon / silhouette pixels, `0` outside
 * @param {number} W
 * @param {number} H
 * @returns {{ dist: Float32Array, nearestIdx: Int32Array }}
 */
export function computeExactEdt(seedMask, W, H) {
  const N = W * H;
  const g = new Float32Array(N);
  const colSeedY = new Int32Array(N);

  for (let x = 0; x < W; x++) {
    let lastY = -1;
    for (let y = 0; y < H; y++) {
      const idx = y * W + x;
      if (seedMask[idx]) lastY = y;
      if (lastY >= 0) {
        const dy = y - lastY;
        g[idx] = dy * dy;
        colSeedY[idx] = lastY;
      } else {
        g[idx] = INF_DIST;
        colSeedY[idx] = -1;
      }
    }
    lastY = -1;
    for (let y = H - 1; y >= 0; y--) {
      const idx = y * W + x;
      if (seedMask[idx]) lastY = y;
      if (lastY >= 0) {
        const dy = lastY - y;
        const d2 = dy * dy;
        if (d2 < g[idx]) {
          g[idx] = d2;
          colSeedY[idx] = lastY;
        }
      }
    }
  }

  const dist = new Float32Array(N);
  const nearestIdx = new Int32Array(N);
  const v = new Int32Array(W);
  const z = new Float32Array(W + 1);

  for (let y = 0; y < H; y++) {
    const rowOff = y * W;
    let k = 0;
    v[0] = 0;
    z[0] = -INF_DIST;
    z[1] = INF_DIST;

    for (let q = 1; q < W; q++) {
      let s = ((g[rowOff + q] + q * q) - (g[rowOff + v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((g[rowOff + q] + q * q) - (g[rowOff + v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF_DIST;
    }

    k = 0;
    for (let q = 0; q < W; q++) {
      while (z[k + 1] < q) k++;
      const bx = v[k];
      const dx = q - bx;
      const d2 = dx * dx + g[rowOff + bx];
      dist[rowOff + q] = d2 >= INF_DIST * 0.5 ? 999 : Math.sqrt(d2);
      const by = colSeedY[rowOff + bx];
      nearestIdx[rowOff + q] = by >= 0 ? by * W + bx : 0;
    }
  }

  return { dist, nearestIdx };
}
