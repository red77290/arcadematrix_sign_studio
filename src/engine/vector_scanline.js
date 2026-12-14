/**
 * @file src/engine/vector_scanline.js
 * @brief Zero-GC, zero-DOM pure TypedArray supersampled vector polygon & capsule-stroke rasterizer.
 *        Renders projected 2D/3D vector rings (`evenodd`, `nonzero`, convex 3D extrusion quads,
 *        and round-join strokes) in real time at 60 FPS without any intermediate bitmap image
 *        or GPU-to-CPU `getImageData` readback stall.
 */

const MAX_INTERSECTIONS = 256;

/**
 * Allocates reusable supersampled scanline buffers for logical HUB75 resolution `(W, H)`.
 * @param {number} W
 * @param {number} H
 * @returns {object}
 */
export function createScanlineSurface(W, H) {
  const SS = W >= 256 || H >= 192 ? 2 : W >= 128 || H >= 128 ? 3 : 4;
  const sw = W * SS;
  const sh = H * SS;
  return {
    W,
    H,
    SS,
    sw,
    sh,
    rgb: new Uint8Array(sw * sh * 3),
    cov: new Uint8Array(sw * sh),
    xInts: new Float32Array(MAX_INTERSECTIONS),
    dirs: new Int8Array(MAX_INTERSECTIONS),
  };
}

export function clearScanlineSurface(surf) {
  surf.rgb.fill(0);
  surf.cov.fill(0);
}

/**
 * Fills a compound multi-ring vector polygon (`evenodd` or `nonzero`) using the exact
 * top-left pixel-center rule (`yc = y + 0.5`, `xc = x + 0.5`) so adjacent 3D extruded
 * quads weld seamlessly with zero 1-pixel gaps or overlaps.
 *
 * @param {object} surf
 * @param {Array<{closed?:boolean, pts:Array<[number,number]>}>} rings
 * @param {boolean} evenOdd
 * @param {number} r8 `0..255`
 * @param {number} g8 `0..255`
 * @param {number} b8 `0..255`
 */
export function fillCompoundRings(surf, rings, evenOdd, r8, g8, b8) {
  const { sw, sh, rgb, cov, xInts, dirs } = surf;
  let minY = sh, maxY = -1;

  for (let r = 0; r < rings.length; r++) {
    const pts = rings[r].pts;
    for (let i = 0; i < pts.length; i++) {
      const y = pts[i][1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const yStart = Math.max(0, Math.ceil(minY - 0.5));
  const yEnd = Math.min(sh - 1, Math.floor(maxY - 0.5));
  if (yStart > yEnd) return;

  const rc = Math.max(0, Math.min(255, r8 | 0));
  const gc = Math.max(0, Math.min(255, g8 | 0));
  const bc = Math.max(0, Math.min(255, b8 | 0));

  for (let y = yStart; y <= yEnd; y++) {
    const yc = y + 0.5;
    let count = 0;

    for (let r = 0; r < rings.length; r++) {
      const pts = rings[r].pts;
      const n = pts.length;
      if (n < 3) continue;
      let prev = pts[n - 1];
      for (let i = 0; i < n; i++) {
        const cur = pts[i];
        const y0 = prev[1];
        const y1 = cur[1];
        if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) {
          if (count < MAX_INTERSECTIONS) {
            const t = (yc - y0) / (y1 - y0);
            const xVal = prev[0] + t * (cur[0] - prev[0]);
            const dVal = y1 > y0 ? 1 : -1;
            // In-place insertion sort keeps xInts sorted with zero heap allocation
            let pos = count;
            while (pos > 0 && xInts[pos - 1] > xVal) {
              xInts[pos] = xInts[pos - 1];
              dirs[pos] = dirs[pos - 1];
              pos--;
            }
            xInts[pos] = xVal;
            dirs[pos] = dVal;
            count++;
          }
        }
        prev = cur;
      }
    }

    if (count < 2) continue;
    const rowOff = y * sw;

    if (evenOdd) {
      for (let k = 0; k + 1 < count; k += 2) {
        const xs = Math.max(0, Math.ceil(xInts[k] - 0.5));
        const xe = Math.min(sw - 1, Math.floor(xInts[k + 1] - 0.5));
        for (let x = xs; x <= xe; x++) {
          const idx = rowOff + x;
          const i3 = idx * 3;
          cov[idx] = 255;
          rgb[i3] = rc;
          rgb[i3 + 1] = gc;
          rgb[i3 + 2] = bc;
        }
      }
    } else {
      let winding = 0;
      for (let k = 0; k < count - 1; k++) {
        winding += dirs[k];
        if (winding !== 0) {
          const xs = Math.max(0, Math.ceil(xInts[k] - 0.5));
          const xe = Math.min(sw - 1, Math.floor(xInts[k + 1] - 0.5));
          for (let x = xs; x <= xe; x++) {
            const idx = rowOff + x;
            const i3 = idx * 3;
            cov[idx] = 255;
            rgb[i3] = rc;
            rgb[i3 + 1] = gc;
            rgb[i3 + 2] = bc;
          }
        }
      }
    }
  }
}

/**
 * Fills a projected 3D thermoformed acrylic lightbox face quad with a smooth radial center-to-edge glow.
 */
export function fillRadialAcrylicQuad(surf, quadPts, centerPt, radiusPx, fillRgb, edgeRgb) {
  const { sw, sh, rgb, cov, xInts } = surf;
  let minY = sh, maxY = -1;
  for (let i = 0; i < 4; i++) {
    if (quadPts[i][1] < minY) minY = quadPts[i][1];
    if (quadPts[i][1] > maxY) maxY = quadPts[i][1];
  }
  const yStart = Math.max(0, Math.ceil(minY - 0.5));
  const yEnd = Math.min(sh - 1, Math.floor(maxY - 0.5));
  const invR = 1.0 / Math.max(1.0, radiusPx);

  for (let y = yStart; y <= yEnd; y++) {
    const yc = y + 0.5;
    let count = 0;
    let prev = quadPts[3];
    for (let i = 0; i < 4; i++) {
      const cur = quadPts[i];
      const y0 = prev[1], y1 = cur[1];
      if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) {
        const xVal = prev[0] + ((yc - y0) / (y1 - y0)) * (cur[0] - prev[0]);
        let pos = count;
        while (pos > 0 && xInts[pos - 1] > xVal) { xInts[pos] = xInts[pos - 1]; pos--; }
        xInts[pos] = xVal;
        count++;
      }
      prev = cur;
    }
    if (count < 2) continue;
    const xs = Math.max(0, Math.ceil(xInts[0] - 0.5));
    const xe = Math.min(sw - 1, Math.floor(xInts[count - 1] - 0.5));
    const dy = (yc - centerPt[1]) * 1.35;
    const rowOff = y * sw;

    for (let x = xs; x <= xe; x++) {
      const dx = x + 0.5 - centerPt[0];
      const t = Math.min(1.0, Math.hypot(dx, dy) * invR);
      const idx = rowOff + x;
      const i3 = idx * 3;
      cov[idx] = 255;
      rgb[i3] = (fillRgb[0] * (1 - t) + edgeRgb[0] * t) | 0;
      rgb[i3 + 1] = (fillRgb[1] * (1 - t) + edgeRgb[1] * t) | 0;
      rgb[i3 + 2] = (fillRgb[2] * (1 - t) + edgeRgb[2] * t) | 0;
    }
  }
}

/**
 * Strokes projected open or closed vector rings using exact round-cap / round-join capsules.
 */
export function strokeProjectedRings(surf, rings, strokeWidthPx, r8, g8, b8) {
  const { sw, sh, rgb, cov } = surf;
  const hw = Math.max(0.75, strokeWidthPx * 0.5);
  const hwSq = hw * hw;
  const rc = Math.max(0, Math.min(255, r8 | 0));
  const gc = Math.max(0, Math.min(255, g8 | 0));
  const bc = Math.max(0, Math.min(255, b8 | 0));

  for (let r = 0; r < rings.length; r++) {
    const { pts, closed } = rings[r];
    const n = pts.length;
    if (n < 2) continue;
    const segCount = closed ? n : n - 1;

    for (let i = 0; i < segCount; i++) {
      const ax = pts[i][0], ay = pts[i][1];
      const bx = pts[(i + 1) % n][0], by = pts[(i + 1) % n][1];
      const vx = bx - ax, vy = by - ay;
      const lenSq = vx * vx + vy * vy;

      const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw));
      const x1 = Math.min(sw - 1, Math.ceil(Math.max(ax, bx) + hw));
      const y0 = Math.max(0, Math.floor(Math.min(ay, by) - hw));
      const y1 = Math.min(sh - 1, Math.ceil(Math.max(ay, by) + hw));

      for (let y = y0; y <= y1; y++) {
        const py = y + 0.5 - ay;
        const rowOff = y * sw;
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5 - ax;
          const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, (px * vx + py * vy) / lenSq)) : 0;
          const dx = px - t * vx;
          const dy = py - t * vy;
          if (dx * dx + dy * dy <= hwSq) {
            const idx = rowOff + x;
            const i3 = idx * 3;
            cov[idx] = 255;
            rgb[i3] = rc;
            rgb[i3 + 1] = gc;
            rgb[i3 + 2] = bc;
          }
        }
      }
    }
  }
}

/**
 * Box-filter downsamples supersampled `(sw, sh)` vector canvas into anti-aliased `(W, H)` buffers.
 */
export function downsampleScanlineSurface(surf, bodyRgb, alphaCov) {
  const { W, H, SS, sw, rgb, cov } = surf;
  const invSS2 = 1.0 / (SS * SS);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let rSum = 0, gSum = 0, bSum = 0, cSum = 0;
      for (let dy = 0; dy < SS; dy++) {
        const row = (y * SS + dy) * sw + x * SS;
        for (let dx = 0; dx < SS; dx++) {
          const p = row + dx;
          if (cov[p]) {
            const p3 = p * 3;
            rSum += rgb[p3];
            gSum += rgb[p3 + 1];
            bSum += rgb[p3 + 2];
            cSum++;
          }
        }
      }
      const idx = y * W + x;
      alphaCov[idx] = cSum * invSS2;
      const i3 = idx * 3;
      if (cSum > 0) {
        const invC = 1.0 / cSum;
        bodyRgb[i3] = rSum * invC;
        bodyRgb[i3 + 1] = gSum * invC;
        bodyRgb[i3 + 2] = bSum * invC;
      } else {
        bodyRgb[i3] = 0;
        bodyRgb[i3 + 1] = 0;
        bodyRgb[i3 + 2] = 0;
      }
    }
  }
}
