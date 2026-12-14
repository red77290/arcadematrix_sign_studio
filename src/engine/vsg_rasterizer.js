/**
 * @file src/engine/vsg_rasterizer.js
 * @brief Pure vector geometry preparer for `VSG1` signs.
 *        Stores ZERO pre-rendered bitmap images: converts `[0..4096]` `VSG1` vector rings
 *        and fiber-optic emitters into isotropic 3D vector coordinates so every 60 FPS frame
 *        is drawn dynamically in real time at any HUB75 resolution (`64x32` up to `384x192`).
 */

import { VARIANT_MASKS, VSG_COORD_MAX } from '../domain/sign_recipe.js';
import { createScanlineSurface } from './vector_scanline.js';

/**
 * Computes the destination framing box `{ ox, oy, drawW, drawH, signHalfW, signHalfH, viewHalfW, activeVariantBit }`
 * mapping `[0..4096] x [0..4096]` into an `(W, H)` HUB75 panel while preserving aspect ratio.
 */
export function computeSignBoxTransform(decodedVsg, W, H) {
  const panelRatio = W / H;
  let activeVariantBit = VARIANT_MASKS.std;
  if (panelRatio >= 3.2) activeVariantBit = VARIANT_MASKS.wide;
  else if (panelRatio < 0.85) activeVariantBit = VARIANT_MASKS.tate;
  else if (panelRatio <= 1.25) activeVariantBit = VARIANT_MASKS.compact;

  const padFracX = decodedVsg.recipe.bgBox ? 0.065 : 0.08;
  const padFracY = decodedVsg.recipe.bgBox ? 0.10 : 0.125;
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
  const halfH = H * 0.5;
  const signHalfW = (drawW * 0.5) / halfH;
  const signHalfH = (drawH * 0.5) / halfH;

  return {
    ox,
    oy,
    drawW,
    drawH,
    viewHalfW: panelRatio,
    signHalfW,
    signHalfH,
    boxHalfW: Math.min(panelRatio * 0.93, signHalfW + Math.max(0.09, signHalfW * 0.10)),
    boxHalfH: Math.min(0.89, signHalfH + Math.max(0.09, signHalfH * 0.14)),
    activeVariantBit,
  };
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

/**
 * Extracts resolution-independent vector-space fiber-optic emitters `(lx, ly, phase, kind)`
 * directly along the mathematical vector contours, polar rays, or custom vector coordinates.
 */
function buildVectorFiberEmitters(decodedVsg, vectorLayers, box, W, H) {
  const emitters = [];
  const fStyle = decodedVsg.recipe.fiberStyle;
  const { viewHalfW, boxHalfW, boxHalfH, signHalfW, signHalfH } = box;

  if (fStyle === 'contour') {
    // Walk directly along the mathematical vector segments at uniform arc-length!
    let totalPerim = 0;
    for (const ly of vectorLayers) {
      for (const ring of ly.rings) {
        const pts = ring.pts;
        const n = pts.length;
        const segs = ring.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) {
          const a = pts[i], b = pts[(i + 1) % n];
          totalPerim += Math.hypot(b[0] - a[0], b[1] - a[1]);
        }
      }
    }
    const targetDots = Math.max(36, Math.min(180, Math.round(Math.max(W, H) * 0.95)));
    const stepLen = Math.max(0.035, totalPerim / targetDots);
    let carry = 0;
    let seq = 0;

    for (const ly of vectorLayers) {
      for (const ring of ly.rings) {
        const pts = ring.pts;
        const n = pts.length;
        const segs = ring.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) {
          const ax = pts[i][0], ay = pts[i][1];
          const bx = pts[(i + 1) % n][0], by = pts[(i + 1) % n][1];
          const segLen = Math.hypot(bx - ax, by - ay);
          if (segLen < 1e-5) continue;
          let d = carry;
          while (d <= segLen) {
            const t = d / segLen;
            const lx = ax + (bx - ax) * t;
            const lyPos = ay + (by - ay) * t;
            const ang = Math.atan2(lyPos, lx);
            emitters.push({
              lx,
              ly: lyPos,
              phase: (ang / (Math.PI * 2) + 0.5 + seq * 0.011) % 1.0,
              kind: 'contour',
            });
            seq++;
            d += stepLen;
          }
          carry = d - segLen;
        }
      }
    }
  } else if (fStyle === 'starburst') {
    const numRays = W >= 128 ? 28 : 20;
    const dotsPerRay = W >= 128 ? 8 : 5;
    const maxR = Math.hypot(viewHalfW * 0.96, 0.96);
    const minR = Math.min(signHalfW, signHalfH) * 0.52;
    for (let r = 0; r < numRays; r++) {
      const a = (r / numRays) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let d = 1; d <= dotsPerRay; d++) {
        const rad = minR + ((d / dotsPerRay) * (maxR - minR));
        const lx = ca * rad;
        const ly = sa * rad;
        if (Math.abs(lx) <= viewHalfW * 0.96 && Math.abs(ly) <= 0.95) {
          emitters.push({ lx, ly, phase: (d / dotsPerRay) - r * 0.03, kind: 'burst' });
        }
      }
    }
  } else if (fStyle === 'stars') {
    const count = Math.max(24, Math.min(120, Math.round((W * H) / 80)));
    for (let k = 0; k < count; k++) {
      const u = (((k + 1) * 0.75487766) % 1) * 2 - 1;
      const v = ((((k + 1) * 0.56984029 + 0.13) % 1)) * 2 - 1;
      emitters.push({
        lx: u * viewHalfW * 0.94,
        ly: v * 0.92,
        phase: (k * 0.19) % 1.0,
        kind: 'star',
      });
    }
  } else if (fStyle === 'bulbs') {
    const bw = boxHalfW * 1.02;
    const bh = boxHalfH * 1.04;
    const nx = Math.max(8, Math.round(W / 5));
    const ny = Math.max(4, Math.round(H / 5));
    let seq = 0;
    for (let i = 0; i < nx; i++) {
      emitters.push({ lx: -bw + (2 * bw * i) / nx, ly: -bh, phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let i = 0; i < ny; i++) {
      emitters.push({ lx: bw, ly: -bh + (2 * bh * i) / ny, phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let i = 0; i < nx; i++) {
      emitters.push({ lx: bw - (2 * bw * i) / nx, ly: bh, phase: seq++ * 0.125, kind: 'bulb' });
    }
    for (let i = 0; i < ny; i++) {
      emitters.push({ lx: -bw, ly: bh - (2 * bh * i) / ny, phase: seq++ * 0.125, kind: 'bulb' });
    }
  }

  if (Array.isArray(decodedVsg.customFibers)) {
    for (let i = 0; i < decodedVsg.customFibers.length; i++) {
      const fp = decodedVsg.customFibers[i];
      emitters.push({
        lx: ((fp.x / VSG_COORD_MAX) * 2 - 1) * signHalfW,
        ly: ((fp.y / VSG_COORD_MAX) * 2 - 1) * signHalfH,
        phase: Number(fp.phase || (i * 0.09) % 1),
        kind: 'custom',
      });
    }
  }

  return emitters;
}

/**
 * Prepares isotropic 3D vector geometry and zero-GC working buffers for real-time 60 FPS
 * vector rendering at target HUB75 resolution `(W, H)`. Zero bitmap image is stored.
 */
export function bakeDecodedVsg(decodedVsg, W, H) {
  const N = W * H;
  const box = computeSignBoxTransform(decodedVsg, W, H);
  const { signHalfW, signHalfH, activeVariantBit } = box;

  const vectorLayers = [];
  for (const ly of decodedVsg.layers) {
    if (ly.variantMask !== 0 && !(ly.variantMask & activeVariantBit)) continue;
    const rings = [];
    for (const r of ly.rings) {
      if (!r.points || r.points.length < 2) continue;
      const pts = r.points.map(([vx, vy]) => [
        ((vx / VSG_COORD_MAX) * 2 - 1) * signHalfW,
        ((vy / VSG_COORD_MAX) * 2 - 1) * signHalfH,
      ]);
      rings.push({ closed: r.closed !== false, pts });
    }
    if (rings.length > 0) {
      vectorLayers.push({
        group: ly.group & 3,
        evenOdd: ly.fillRule === 'evenodd',
        strokeOnly: Boolean(ly.strokeOnly),
        strokeWidthIso: (ly.strokeWidth / VSG_COORD_MAX) * 2 * Math.max(signHalfW, signHalfH),
        rgb: ly.rgb,
        rings,
      });
    }
  }

  const vectorFibers = buildVectorFiberEmitters(decodedVsg, vectorLayers, box, W, H);

  return {
    W,
    H,
    box,
    recipe: decodedVsg.recipe,
    vectorLayers,
    vectorFibers,
    scanSurf: createScanlineSurface(W, H),
    bodyRgb: new Float32Array(N * 3),
    alphaCov: new Float32Array(N),
    haloRgb: new Float32Array(N * 3),
    haloTmp: new Float32Array(N * 3),
    flatRgb: new Float32Array(N * 3),
  };
}
