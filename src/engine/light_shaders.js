/**
 * @file src/engine/light_shaders.js
 * @brief Real-time 60 FPS physical light shaders: multi-pulse magnetic ballast starter,
 *        adjustable 37 Hz plasma hum & high-voltage gas micro-flicker, radially symmetric
 *        2-pass separable Gaussian neon halo, CPS chrome sweep, tube core overdrive,
 *        dichroic halogen fiber-optic wheels, and 3-phase Broadway chasing bulbs.
 */

import { sampleDichroicWheel } from './color_wheels.js';

/**
 * Evaluates a physical fluorescent/neon magnetic ballast starter & gas micro-flicker gain `[0..1]`.
 *
 * @param {number} elapsedSec Seconds elapsed since starter ignition trigger
 * @param {number} group `0..3` tube circuit index
 * @param {number} nowSec Continuous clock in seconds
 * @param {number} flickerAmount `0.0 .. 1.0` gas micro-flicker intensity (default `0.20`)
 * @returns {number}
 */
export function ballastEnvelope(elapsedSec, group, nowSec, flickerAmount = 0.2) {
  const t = elapsedSec - group * 0.135;
  if (t < 0) return 0.02;
  if (t < 0.36) {
    const pulse = Math.sin(t * 145 + group * 3.1) * Math.cos(t * 47);
    return pulse > 0.15 ? 0.90 : 0.07;
  }
  const hum = 1.0 - flickerAmount * 0.14 * (0.5 + 0.5 * Math.sin(nowSec * 37.0 + group * 2.1));
  const glitch =
    flickerAmount > 0.35 && Math.sin(nowSec * 7.3 + group * 5.7) > 1.0 - flickerAmount * 0.055
      ? 0.56
      : 1.0;
  return hum * glitch;
}

/**
 * Computes the 4 real-time ballast circuit gains (`G0..G3`).
 */
export function computeBallastGains(nowMs, nowSec, ignitionStartMs = 0, gasFlicker = 0.2) {
  const elapsedSec = (nowMs - ignitionStartMs) * 0.001;
  return [
    ballastEnvelope(elapsedSec, 0, nowSec, gasFlicker),
    ballastEnvelope(elapsedSec, 1, nowSec, gasFlicker),
    ballastEnvelope(elapsedSec, 2, nowSec, gasFlicker),
    ballastEnvelope(elapsedSec, 3, nowSec, gasFlicker),
  ];
}

/**
 * Real-time zero-GC 2-pass separable Gaussian neon gas halo (`G_sigma(x,y) = G(x) * G(y)`),
 * computed directly from the current frame's live vector emission buffer `(bodyRgb, alphaCov)`.
 */
export function computeRealtimeNeonHalo(bodyRgb, alphaCov, tmpRgb, haloRgb, W, H, sigma) {
  const rad = Math.min(15, Math.max(2, Math.ceil(sigma * 2.4)));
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
 * neon gas halo, tube core overdrive, CPS metallic chrome sweep, and 3D-projected fiber optics.
 */
export function shadeRealtimeVectorFrame(prepared, projectedFibers, dstRgb, nowMs, nowSec, flags, params) {
  const { W, H, bodyRgb, alphaCov, haloTmp, haloRgb, recipe } = prepared;
  const glowGain = Number(params.neonGlow ?? 1.0);
  const wheelSpeed = Number(params.fiberSpeed ?? 1.0);
  const coreGain = Number(params.coreIntensity ?? 1.0);
  const wheelMode = params.wheelOverride && params.wheelOverride !== 'auto'
    ? params.wheelOverride
    : recipe.wheelMode;

  if (flags.neon && glowGain > 0.02) {
    const sigma = Math.max(1.6, (Math.min(W, H) / 13.5) * Math.min(1.6, 0.65 + glowGain * 0.42));
    computeRealtimeNeonHalo(bodyRgb, alphaCov, haloTmp, haloRgb, W, H, sigma);
  } else {
    haloRgb.fill(0);
  }

  const haloBoost = (recipe.bgBox ? 0.56 : 1.38) * glowGain;
  const sweepPos = ((nowSec * 0.42) % 1.85) - 0.42;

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
        let br = bodyRgb[i3] * coreGain;
        let bg = bodyRgb[i3 + 1] * coreGain;
        let bb = bodyRgb[i3 + 2] * coreGain;
        const lum = br + bg + bb;

        if (flags.neon && lum > 90 && cov > 0.64 && !recipe.bgBox) {
          const hotCore = 26 * coreGain;
          br += hotCore; bg += hotCore; bb += hotCore;
        }

        if (flags.sweep && (recipe.chrome || lum > 110) && cov > 0.36) {
          const diag = (x / W) * 0.78 + ny * 0.35;
          const dSweep = Math.abs(diag - sweepPos);
          if (dSweep < 0.092) {
            const spec = Math.pow(1 - dSweep / 0.092, 2.1) * (recipe.chrome ? 195 : 78) * coreGain;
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

  if (flags.fiber && projectedFibers.length > 0 && wheelSpeed > 0.005) {
    const wheelAngle = nowSec * 0.38 * wheelSpeed;
    const bulbStep = Math.floor(nowSec * 9.0 * wheelSpeed);

    for (let i = 0; i < projectedFibers.length; i++) {
      const fp = projectedFibers[i];
      const i3 = (fp.py * W + fp.px) * 3;
      const fbMode = fp.wheelMode || wheelMode;

      if (fp.kind === 'bulb') {
        const m = ((Math.round(fp.phase * 8) + bulbStep) % 3 + 3) % 3;
        const lit = (m === 0 ? 1.0 : m === 1 ? 0.36 : 0.12) * coreGain;
        dstRgb[i3] = Math.min(255, dstRgb[i3] * 0.35 + 255 * lit);
        dstRgb[i3 + 1] = Math.min(255, dstRgb[i3 + 1] * 0.35 + 198 * lit);
        dstRgb[i3 + 2] = Math.min(255, dstRgb[i3 + 2] * 0.35 + 78 * lit);
      } else {
        const ph = wheelAngle + fp.phase;
        const wc = sampleDichroicWheel(fbMode, ph);
        const twinkle = 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(ph * Math.PI * 6.0 + i * 0.7), 2.1);
        const gain = (fp.kind === 'contour' || fp.kind === 'custom' ? 1.22 : 1.02) * twinkle * coreGain;
        dstRgb[i3] = Math.min(255, dstRgb[i3] * 0.38 + wc[0] * gain + 36 * twinkle);
        dstRgb[i3 + 1] = Math.min(255, dstRgb[i3 + 1] * 0.38 + wc[1] * gain + 36 * twinkle);
        dstRgb[i3 + 2] = Math.min(255, dstRgb[i3 + 2] * 0.38 + wc[2] * gain + 36 * twinkle);
      }
    }
  }

  return dstRgb;
}
