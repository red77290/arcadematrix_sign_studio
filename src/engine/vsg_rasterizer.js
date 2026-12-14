/**
 * @file src/engine/vsg_rasterizer.js
 * @brief Resolution-independent `VSG1` vector sign rasterizer and pre-baker.
 *        Bakes decoded `VSG1` normalized `[0..4096]` layers directly into supersampled
 *        body masks, thermoformed lightbox acrylic backgrounds, exact EDT neon fields,
 *        and deterministic / custom fiber-optic emitter points.
 */

import { VARIANT_MASKS, VSG_COORD_MAX, parseHexRgb } from '../domain/sign_recipe.js';
import { computeExactEdt } from './edt_distance.js';

/**
 * Computes the destination framing box `{ ox, oy, drawW, drawH, padX, padY, activeVariantBit }`
 * mapping `[0..4096] x [0..4096]` into an `(W, H)` HUB75 LED matrix while preserving aspect ratio.
 *
 * @param {object} decodedVsg
 * @param {number} W
 * @param {number} H
 * @returns {object}
 */
export function computeSignBoxTransform(decodedVsg, W, H) {
  const panelRatio = W / H;
  let activeVariantBit = VARIANT_MASKS.std;
  if (panelRatio >= 3.2) activeVariantBit = VARIANT_MASKS.wide;
  else if (panelRatio < 0.85) activeVariantBit = VARIANT_MASKS.tate;
  else if (panelRatio <= 1.25) activeVariantBit = VARIANT_MASKS.compact;

  const padFracX = decodedVsg.recipe.bgBox ? 0.055 : 0.075;
  const padFracY = decodedVsg.recipe.bgBox ? 0.09 : 0.12;
  const availW = W * (1 - 2 * padFracX);
  const availH = H * (1 - 2 * padFracY);
  const signAspect = Math.max(0.2, Number(decodedVsg.aspect) || 2.2);

  let drawW = availW;
  let drawH = drawW / signAspect;
  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * signAspect;
  }

  const ox = (W - drawW) * 0.5;
  const oy = (H - drawH) * 0.5;
  return { ox, oy, drawW, drawH, activeVariantBit };
}

/**
 * Maps a HUB75 logical pixel `(px, py)` back into `[0..4096]` `VSG1` coordinates.
 */
export function pixelToVsgCoord(px, py, box) {
  const vx = Math.max(0, Math.min(VSG_COORD_MAX, Math.round(((px + 0.5 - box.ox) / box.drawW) * VSG_COORD_MAX)));
  const vy = Math.max(0, Math.min(VSG_COORD_MAX, Math.round(((py + 0.5 - box.oy) / box.drawH) * VSG_COORD_MAX)));
  return { x: vx, y: vy };
}

/**
 * Maps `[0..4096]` `VSG1` coordinates into HUB75 logical pixel coordinates `(px, py)`.
 */
export function vsgCoordToPixel(vx, vy, box) {
  return {
    x: Math.max(0, Math.round(box.ox + (vx / VSG_COORD_MAX) * box.drawW - 0.5)),
    y: Math.max(0, Math.round(box.oy + (vy / VSG_COORD_MAX) * box.drawH - 0.5)),
  };
}

function drawDecodedLayerToContext(ctx, layer, box, SS) {
  ctx.beginPath();
  for (const ring of layer.rings) {
    const pts = ring.points;
    if (!pts || pts.length < 2) continue;
    for (let i = 0; i < pts.length; i++) {
      const sx = (box.ox + (pts[i][0] / VSG_COORD_MAX) * box.drawW) * SS;
      const sy = (box.oy + (pts[i][1] / VSG_COORD_MAX) * box.drawH) * SS;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    if (ring.closed) ctx.closePath();
  }

  if (layer.strokeOnly) {
    const scale = Math.max(box.drawW, box.drawH) / VSG_COORD_MAX;
    ctx.strokeStyle = layer.color;
    ctx.lineWidth = Math.max(1.15 * SS, layer.strokeWidth * scale * SS);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  } else {
    ctx.fillStyle = layer.color;
    ctx.fill(layer.fillRule || 'nonzero');
  }
}

function buildFiberPoints(decodedVsg, W, H, box, alphaCov, dist) {
  const N = W * H;
  const fiberPoints = [];
  const fStyle = decodedVsg.recipe.fiberStyle;

  if (fStyle === 'contour') {
    const candidates = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (alphaCov[idx] > 0.36 && dist[idx] <= 1.25) {
          const isEdge =
            alphaCov[idx - 1] < 0.35 ||
            alphaCov[idx + 1] < 0.35 ||
            alphaCov[idx - W] < 0.35 ||
            alphaCov[idx + W] < 0.35;
          if (isEdge) candidates.push({ x, y, idx, ang: Math.atan2(y - H * 0.5, x - W * 0.5) });
        }
      }
    }
    const stride = W >= 128 ? 2 : 2;
    for (let i = 0; i < candidates.length; i += stride) {
      const c = candidates[i];
      fiberPoints.push({
        x: c.x,
        y: c.y,
        idx: c.idx,
        phase: (c.ang / (Math.PI * 2) + 0.5 + i * 0.013) % 1.0,
        kind: 'contour',
      });
    }
  } else if (fStyle === 'starburst') {
    const cx = W * 0.5;
    const cy = H * 0.5;
    const numRays = W >= 128 ? 30 : 20;
    const dotsPerRay = W >= 128 ? 9 : 5;
    const maxR = Math.hypot(W * 0.49, H * 0.49);
    for (let r = 0; r < numRays; r++) {
      const a = (r / numRays) * Math.PI * 2;
      for (let d = 1; d <= dotsPerRay; d++) {
        const rad = (d / dotsPerRay) * maxR;
        const px = Math.round(cx + Math.cos(a) * rad);
        const py = Math.round(cy + Math.sin(a) * rad);
        if (px >= 1 && px < W - 1 && py >= 1 && py < H - 1) {
          const idx = py * W + px;
          if (alphaCov[idx] < 0.25 && dist[idx] > 1.4) {
            fiberPoints.push({ x: px, y: py, idx, phase: (d / dotsPerRay) - (r * 0.03), kind: 'burst' });
          }
        }
      }
    }
  } else if (fStyle === 'stars') {
    const count = Math.round((W * H) / 72);
    for (let k = 0; k < count; k++) {
      const px = 1 + (Math.floor(((k + 1) * 0.75487766) % 1 * (W - 2)));
      const py = 1 + (Math.floor((((k + 1) * 0.56984029 + 0.13) % 1) * (H - 2)));
      const idx = py * W + px;
      if (alphaCov[idx] < 0.15 && dist[idx] > 2.2) {
        fiberPoints.push({ x: px, y: py, idx, phase: (k * 0.19) % 1.0, kind: 'star' });
      }
    }
  } else if (fStyle === 'bulbs') {
    const step = W >= 128 ? 4 : 3;
    let seq = 0;
    const mx = Math.max(1, Math.round(W * 0.02));
    const my = Math.max(1, Math.round(H * 0.04));
    for (let x = mx; x < W - mx; x += step) {
      fiberPoints.push({ x, y: my, idx: my * W + x, phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let y = my + step; y < H - my; y += step) {
      fiberPoints.push({ x: W - 1 - mx, y, idx: y * W + (W - 1 - mx), phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let x = W - 1 - mx; x >= mx; x -= step) {
      fiberPoints.push({ x, y: H - 1 - my, idx: (H - 1 - my) * W + x, phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let y = H - 1 - my - step; y > my; y -= step) {
      fiberPoints.push({ x: mx, y, idx: y * W + mx, phase: seq++ * 0.125, kind: 'bulb' });
    }
  }

  if (Array.isArray(decodedVsg.customFibers)) {
    for (let i = 0; i < decodedVsg.customFibers.length; i++) {
      const fp = decodedVsg.customFibers[i];
      const pt = vsgCoordToPixel(fp.x, fp.y, box);
      if (pt.x >= 0 && pt.x < W && pt.y >= 0 && pt.y < H) {
        const idx = pt.y * W + pt.x;
        if (idx >= 0 && idx < N) {
          fiberPoints.push({
            x: pt.x,
            y: pt.y,
            idx,
            phase: Number(fp.phase || (i * 0.09) % 1),
            kind: 'custom',
            customIndex: i,
          });
        }
      }
    }
  }

  return fiberPoints;
}

/**
 * Pre-bakes a decoded `VSG1` vector sign at target HUB75 logical resolution `(W, H)`.
 *
 * @param {object} decodedVsg Result of `decodeVsg(vsgBytes)`
 * @param {number} W Logical HUB75 width (e.g., 64, 128, 256)
 * @param {number} H Logical HUB75 height (e.g., 32, 64, 128)
 * @param {number} [neonGlowScale=1.0]
 * @returns {object} Pre-baked buffers ready for 60 FPS `shadeFlatSign()` and `project3DFrame()`
 */
export function bakeDecodedVsg(decodedVsg, W, H, neonGlowScale = 1.0) {
  const SS = W >= 256 ? 2 : 4;
  const sw = W * SS;
  const sh = H * SS;
  const N = W * H;

  const offCanvas = document.createElement('canvas');
  offCanvas.width = sw;
  offCanvas.height = sh;
  const octx = offCanvas.getContext('2d', { willReadFrequently: true });

  const grpCanvas = document.createElement('canvas');
  grpCanvas.width = W;
  grpCanvas.height = H;
  const gctx = grpCanvas.getContext('2d', { willReadFrequently: true });

  const box = computeSignBoxTransform(decodedVsg, W, H);
  const boxTransform = { ox: 0, oy: 0, drawW: W, drawH: H, activeVariantBit: box.activeVariantBit };

  octx.clearRect(0, 0, sw, sh);
  gctx.clearRect(0, 0, W, H);

  for (const ly of decodedVsg.layers) {
    if (ly.variantMask !== 0 && !(ly.variantMask & box.activeVariantBit)) {
      continue;
    }
    drawDecodedLayerToContext(octx, ly, box, SS);
    const grpLayer = {
      ...ly,
      color: `rgb(${((ly.group & 3) + 1) * 50}, 0, 0)`,
    };
    drawDecodedLayerToContext(gctx, grpLayer, box, 1);
  }

  const hiData = octx.getImageData(0, 0, sw, sh).data;
  const grpData = gctx.getImageData(0, 0, W, H).data;

  const bodyRgb = new Float32Array(N * 3);
  const alphaCov = new Float32Array(N);
  const seedMask = new Uint8Array(N);
  const groupId = new Uint8Array(N);
  const invSS2 = 1 / (SS * SS);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let dy = 0; dy < SS; dy++) {
        const row = ((y * SS + dy) * sw + x * SS) * 4;
        for (let dx = 0; dx < SS; dx++) {
          const p = row + dx * 4;
          const a = hiData[p + 3] / 255;
          rSum += hiData[p] * a;
          gSum += hiData[p + 1] * a;
          bSum += hiData[p + 2] * a;
          aSum += a;
        }
      }
      const idx = y * W + x;
      const cov = aSum * invSS2;
      alphaCov[idx] = cov;
      if (aSum > 0.001) {
        bodyRgb[idx * 3] = rSum / aSum;
        bodyRgb[idx * 3 + 1] = gSum / aSum;
        bodyRgb[idx * 3 + 2] = bSum / aSum;
      }
      if (cov > 0.22) seedMask[idx] = 1;
      const gVal = Math.round(grpData[idx * 4] / 50) - 1;
      groupId[idx] = gVal >= 0 && gVal <= 3 ? gVal : 0;
    }
  }

  const bgRgb = new Float32Array(N * 3);
  const bgBox = decodedVsg.recipe.bgBox;
  if (bgBox) {
    const cCenter = parseHexRgb(bgBox.fill);
    const cEdge = parseHexRgb(bgBox.edge);
    const cBorder = parseHexRgb(bgBox.border);
    const mx = Math.max(1, Math.round(W * 0.03));
    const my = Math.max(1, Math.round(H * 0.06));

    for (let y = my; y < H - my; y++) {
      const ny = (y - H * 0.5) / (H * 0.5 - my);
      for (let x = mx; x < W - mx; x++) {
        const nx = (x - W * 0.5) / (W * 0.5 - mx);
        const idx = y * W + x;
        const onBorder = x === mx || x === W - 1 - mx || y === my || y === H - 1 - my;
        if (onBorder) {
          bgRgb[idx * 3] = cBorder[0];
          bgRgb[idx * 3 + 1] = cBorder[1];
          bgRgb[idx * 3 + 2] = cBorder[2];
          seedMask[idx] = 1;
          if (alphaCov[idx] < 0.1) {
            bodyRgb[idx * 3] = cBorder[0];
            bodyRgb[idx * 3 + 1] = cBorder[1];
            bodyRgb[idx * 3 + 2] = cBorder[2];
          }
        } else {
          const r2 = Math.min(1.25, nx * nx * 0.72 + ny * ny * 0.92);
          const t = Math.pow(r2 / 1.25, 0.85);
          bgRgb[idx * 3] = cCenter[0] * (1 - t) + cEdge[0] * t;
          bgRgb[idx * 3 + 1] = cCenter[1] * (1 - t) + cEdge[1] * t;
          bgRgb[idx * 3 + 2] = cCenter[2] * (1 - t) + cEdge[2] * t;
        }
      }
    }
  }

  const { dist, nearestIdx } = computeExactEdt(seedMask, W, H);
  const haloRgb = new Float32Array(N * 3);
  const haloSigma = Math.max(1.8, (Math.min(W, H) / 14.0) * neonGlowScale);
  const rimCol = bgBox ? parseHexRgb(bgBox.neonRim) : null;

  for (let i = 0; i < N; i++) {
    const d = dist[i];
    if (d > 0.0 && d < haloSigma * 3.1) {
      const near = nearestIdx[i];
      let nr = bodyRgb[near * 3];
      let ng = bodyRgb[near * 3 + 1];
      let nb = bodyRgb[near * 3 + 2];
      if (rimCol && (nr + ng + nb) < 60) {
        nr = rimCol[0];
        ng = rimCol[1];
        nb = rimCol[2];
      }
      const falloff = Math.exp(-d / (haloSigma * 0.55)) * 0.72 + Math.exp(-(d * d) / (2 * haloSigma * haloSigma)) * 0.28;
      const boost = bgBox ? 0.34 : 0.72;
      haloRgb[i * 3] = nr * falloff * boost;
      haloRgb[i * 3 + 1] = ng * falloff * boost;
      haloRgb[i * 3 + 2] = nb * falloff * boost;
    }
  }

  const fiberPoints = buildFiberPoints(decodedVsg, W, H, box, alphaCov, dist);

  return {
    W,
    H,
    box,
    boxTransform,
    recipe: decodedVsg.recipe,
    bodyRgb,
    alphaCov,
    bgRgb,
    haloRgb,
    groupId,
    dist,
    fiberPoints,
    flatRgb: new Float32Array(N * 3),
  };
}
