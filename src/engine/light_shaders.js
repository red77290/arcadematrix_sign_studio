/**
 * @file src/engine/light_shaders.js
 * @brief Real-time 60 FPS magnetic ballast starter envelopes, radially symmetric 2-pass
 *        separable Gaussian neon gas halo, CPS metallic chrome sweep, and 3D-projected
 *        dichroic fiber-optic / Broadway bulb shaders.
 */

import { sampleDichroicWheel } from './color_wheels.js';

/**
 * Evaluates a physical fluorescent/neon magnetic ballast starter ignition envelope `[0..1]`.
 */
export function starterEnvelope(elapsedMs, group) {
  const t = elapsedMs - group * 135;
  if (t < 0) return 0.02;
  if (t < 75) return 0.85;
  if (t < 155) return 0.04;
  if (t < 220) return 0.96;
  if (t < 310) return 0.08;
  if (t < 380 && group % 2 === 1) return 0.22;
  if (t < 540) return 0.65 + 0.35 * ((t - 380) / 160);
  return 1.0;
}

/**
 * Computes the 4 real-time ballast circuit gains (`G0..G3`) including 37 Hz plasma micro-oscillation.
 */
export function computeBallastGains(nowMs, nowSec, ignitionStartMs = 0) {
  const elapsed = nowMs - ignitionStartMs;
  return [0, 1, 2, 3].map(
    g => starterEnvelope(elapsed, g) * (0.975 + 0.025 * Math.sin(nowSec * 37.0 + g * 2.1))
  );
}

/**
 * Real-time zero-GC 2-pass separable Gaussian neon gas halo (`G_sigma(x,y) = G(x) * G(y)`),
 * computed directly from the current frame's live vector emission buffer `(bodyRgb, alphaCov)`.
 */
export function computeRealtimeNeonHalo(bodyRgb, alphaCov, tmpRgb, haloRgb, W, H, sigma) {
  const rad = Math.min(14, Math.max(2, Math.ceil(sigma * 2.4)));
  const weights = new Float32Array(rad + 1);
  const inv2s2 = 1.0 / (2.0 * sigma * sigma);
  let wSum = 0;
  for (let d = 0; d <= rad; d++) {
    const w = Math.exp(-(d * d) * inv2s2) * 0.7 + Math.exp(-d / Math.max(0.8, sigma * 0.55)) * 0.3;
    weights[d] = w;
    wSum += d === 0 ? w : 2 * w;
  }
  const norm = 1.0 / Math.max(1e-5, wSum);
  for (let d = 0; d <= rad; d++) weights[d] *= norm;

  // Pass 1: Horizontal separable convolution weighted by vector emissive coverage
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const w0 = weights[0];
      const c0 = alphaCov[row + x];
      const i0 = (row + x) * 3;
      let r = bodyRgb[i0] * c0 * w0;
      let g = bodyRgb[i0 + 1] * c0 * w0;
      let b = bodyRgb[i0 + 2] * c0 * w0;

      for (let d = 1; d <= rad; d++) {
        const w = weights[d];
        const xl = x - d;
        if (xl >= 0) {
          const cl = alphaCov[row + xl] * w;
          const il = (row + xl) * 3;
          r += bodyRgb[il] * cl; g += bodyRgb[il + 1] * cl; b += bodyRgb[il + 2] * cl;
        }
        const xr = x + d;
        if (xr < W) {
          const cr = alphaCov[row + xr] * w;
          const ir = (row + xr) * 3;
          r += bodyRgb[ir] * cr; g += bodyRgb[ir + 1] * cr; b += bodyRgb[ir + 2] * cr;
        }
      }
      tmpRgb[i0] = r;
      tmpRgb[i0 + 1] = g;
      tmpRgb[i0 + 2] = b;
    }
  }

  // Pass 2: Vertical separable convolution
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const w0 = weights[0];
      const i0 = (y * W + x) * 3;
      let r = tmpRgb[i0] * w0;
      let g = tmpRgb[i0 + 1] * w0;
      let b = tmpRgb[i0 + 2] * w0;

      for (let d = 1; d <= rad; d++) {
        const w = weights[d];
        const yu = y - d;
        if (yu >= 0) {
          const iu = (yu * W + x) * 3;
          r += tmpRgb[iu] * w; g += tmpRgb[iu + 1] * w; b += tmpRgb[iu + 2] * w;
        }
        const yd = y + d;
        if (yd < H) {
          const id = (yd * W + x) * 3;
          r += tmpRgb[id] * w; g += tmpRgb[id + 1] * w; b += tmpRgb[id + 2] * w;
        }
      }
      haloRgb[i0] = r;
      haloRgb[i0 + 1] = g;
      haloRgb[i0 + 2] = b;
    }
  }
}

/**
 * Shades the live-rasterized 2D/3D vector frame (`bodyRgb`, `alphaCov`) with real-time
 * neon gas halo, CPS metallic chrome sweep, and 3D-projected vector fiber-optic emitters.
 */
export function shadeRealtimeVectorFrame(prepared, projectedFibers, dstRgb, nowMs, nowSec, flags, params) {
  const { W, H, bodyRgb, alphaCov, haloTmp, haloRgb, recipe } = prepared;
  const glowGain = Number(params.neonGlow ?? 1.0);
  const wheelSpeed = Number(params.fiberSpeed ?? 1.0);
  const wheelMode = params.wheelOverride && params.wheelOverride !== 'auto'
    ? params.wheelOverride
    : recipe.wheelMode;

  if (flags.neon && glowGain > 0.02) {
    const sigma = Math.max(1.6, (Math.min(W, H) / 14.0) * Math.min(1.45, 0.7 + glowGain * 0.35));
    computeRealtimeNeonHalo(bodyRgb, alphaCov, haloTmp, haloRgb, W, H, sigma);
  } else {
    haloRgb.fill(0);
  }

  const haloBoost = (recipe.bgBox ? 0.55 : 1.35) * glowGain;
  const sweepPos = ((nowSec * 0.48) % 2.4) - 0.7;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const i3 = idx * 3;
      const cov = alphaCov[idx];

      let r = haloRgb[i3] * haloBoost;
      let g = haloRgb[i3 + 1] * haloBoost;
      let b = haloRgb[i3 + 2] * haloBoost;

      if (cov > 0.005) {
        let br = bodyRgb[i3];
        let bg = bodyRgb[i3 + 1];
        let bb = bodyRgb[i3 + 2];
        const lum = br + bg + bb;

        if (flags.neon && lum > 90 && cov > 0.65 && !recipe.bgBox) {
          br += 24; bg += 24; bb += 24;
        }

        if (flags.sweep && (recipe.chrome || lum > 115) && cov > 0.38) {
          const diag = (x / W) * 0.82 + ny * 0.35;
          const dSweep = Math.abs(diag - sweepPos);
          if (dSweep < 0.095) {
            const spec = Math.pow(1 - dSweep / 0.095, 2.2) * (recipe.chrome ? 185 : 72);
            br += spec; bg += spec; bb += spec * 1.05;
          }
        }

        r = r * (1 - cov) + br * cov;
        g = g * (1 - cov) + bg * cov;
        b = b * (1 - cov) + bb * cov;
      }

      dstRgb[i3] = r > 255 ? 255 : r;
      dstRgb[i3 + 1] = g > 255 ? 255 : g;
      dstRgb[i3 + 2] = b > 255 ? 255 : b;
    }
  }

  if (flags.fiber && projectedFibers.length > 0 && wheelSpeed > 0.01) {
    const wheelAngle = nowSec * 0.36 * wheelSpeed;
    for (let i = 0; i < projectedFibers.length; i++) {
      const fp = projectedFibers[i];
      const i3 = (fp.py * W + fp.px) * 3;
      const fbMode = fp.wheelMode || wheelMode;

      if (fp.kind === 'bulb') {
        const chase = Math.sin((fp.phase - nowSec * 1.4 * wheelSpeed) * Math.PI * 2);
        const on = chase > -0.15 ? 0.35 + 0.65 * Math.max(0, chase) : 0.12;
        const wc = sampleDichroicWheel(fbMode, fp.phase * 0.25 + wheelAngle * 0.3);
        dstRgb[i3] = Math.min(255, dstRgb[i3] * 0.35 + wc[0] * on + 45 * on);
        dstRgb[i3 + 1] = Math.min(255, dstRgb[i3 + 1] * 0.35 + wc[1] * on + 35 * on);
        dstRgb[i3 + 2] = Math.min(255, dstRgb[i3 + 2] * 0.35 + wc[2] * on + 20 * on);
      } else {
        const wc = sampleDichroicWheel(fbMode, fp.phase - wheelAngle);
        const twinkle = 0.55 + 0.45 * Math.sin(nowSec * 8.5 * wheelSpeed + i * 1.73);
        const gain = fp.kind === 'contour' || fp.kind === 'custom' ? 1.18 * twinkle : 0.96 * twinkle;
        dstRgb[i3] = Math.min(255, dstRgb[i3] * 0.42 + wc[0] * gain + 42 * twinkle);
        dstRgb[i3 + 1] = Math.min(255, dstRgb[i3 + 1] * 0.42 + wc[1] * gain + 42 * twinkle);
        dstRgb[i3 + 2] = Math.min(255, dstRgb[i3 + 2] * 0.42 + wc[2] * gain + 42 * twinkle);
      }
    }
  }

  return dstRgb;
}

/**
 * Legacy-compatible helper shading `baked` in flat 2D orientation.
 */
export function shadeFlatSign(baked, _nowMs, _nowSec) {
  return baked.flatRgb;
}
