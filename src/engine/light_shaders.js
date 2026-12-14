/**
 * @file src/engine/light_shaders.js
 * @brief Real-time 60 FPS neon ballast starter, CPS metallic chrome sweep,
 *        dichroic fiber-optic twinkle, and Broadway bulb chase shaders.
 */

import { sampleDichroicWheel } from './color_wheels.js';

/**
 * Evaluates a physical fluorescent/neon magnetic ballast starter ignition envelope `[0..1]`.
 * @param {number} elapsedMs Milliseconds elapsed since ballast ignition trigger
 * @param {number} group `0..3` tube circuit index
 * @returns {number}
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
 * Shades a pre-baked sign frame into `baked.flatRgb` (`Float32Array` of `W * H * 3`).
 *
 * @param {object} baked Result of `bakeDecodedVsg()`
 * @param {number} nowMs Current `performance.now()`
 * @param {number} nowSec Current time in seconds
 * @param {object} flags `{ neon, box, fiber, sweep }`
 * @param {object} params `{ ignitionStartMs, neonGlow, fiberSpeed, wheelOverride }`
 * @returns {Float32Array} `baked.flatRgb`
 */
export function shadeFlatSign(baked, nowMs, nowSec, flags, params) {
  const { W, H, bodyRgb, alphaCov, bgRgb, haloRgb, groupId, fiberPoints, recipe, flatRgb } = baked;
  const N = W * H;

  const elapsedIgnition = nowMs - (params.ignitionStartMs || 0);
  const env = [
    starterEnvelope(elapsedIgnition, 0),
    starterEnvelope(elapsedIgnition, 1),
    starterEnvelope(elapsedIgnition, 2),
    starterEnvelope(elapsedIgnition, 3),
  ];

  const boxEnv = 0.25 + 0.75 * env[0];
  const sweepPos = ((nowSec * 0.48) % 2.4) - 0.7;
  const glowGain = Number(params.neonGlow ?? 1.0);
  const wheelSpeed = Number(params.fiberSpeed ?? 1.0);
  const wheelMode = params.wheelOverride && params.wheelOverride !== 'auto'
    ? params.wheelOverride
    : recipe.wheelMode;

  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const i3 = idx * 3;
      const gEnv = env[groupId[idx]] * (0.975 + 0.025 * Math.sin(nowSec * 37.0 + groupId[idx] * 2.1));

      let r = 0, g = 0, b = 0;
      if (recipe.bgBox && flags.box) {
        r = bgRgb[i3] * boxEnv;
        g = bgRgb[i3 + 1] * boxEnv;
        b = bgRgb[i3 + 2] * boxEnv;
      }

      if (flags.neon) {
        r += haloRgb[i3] * gEnv * glowGain;
        g += haloRgb[i3 + 1] * gEnv * glowGain;
        b += haloRgb[i3 + 2] * gEnv * glowGain;
      }

      const cov = alphaCov[idx];
      if (cov > 0.01) {
        let br = bodyRgb[i3];
        let bg = bodyRgb[i3 + 1];
        let bb = bodyRgb[i3 + 2];
        const lum = br + bg + bb;

        if (lum > 75 && flags.neon) {
          const hot = cov > 0.68 ? 28 * gEnv : 0;
          br = (br + hot) * gEnv;
          bg = (bg + hot) * gEnv;
          bb = (bb + hot) * gEnv;
        } else if (!recipe.bgBox) {
          br *= gEnv;
          bg *= gEnv;
          bb *= gEnv;
        }

        if (flags.sweep && (recipe.chrome || lum > 110) && cov > 0.4) {
          const diag = (x / W) * 0.82 + ny * 0.35;
          const dSweep = Math.abs(diag - sweepPos);
          if (dSweep < 0.095) {
            const spec = Math.pow(1 - dSweep / 0.095, 2.2) * (recipe.chrome ? 185 : 75) * gEnv;
            br += spec;
            bg += spec;
            bb += spec * 1.05;
          }
        }

        r = r * (1 - cov) + br * cov;
        g = g * (1 - cov) + bg * cov;
        b = b * (1 - cov) + bb * cov;
      }

      flatRgb[i3] = r;
      flatRgb[i3 + 1] = g;
      flatRgb[i3 + 2] = b;
    }
  }

  if (flags.fiber && fiberPoints.length > 0 && wheelSpeed > 0.01) {
    const wheelAngle = nowSec * 0.36 * wheelSpeed;
    for (let i = 0; i < fiberPoints.length; i++) {
      const fp = fiberPoints[i];
      const i3 = fp.idx * 3;

      if (fp.kind === 'bulb') {
        const chase = Math.sin((fp.phase - nowSec * 1.4 * wheelSpeed) * Math.PI * 2);
        const on = chase > -0.15 ? 0.35 + 0.65 * Math.max(0, chase) : 0.12;
        const wc = sampleDichroicWheel(wheelMode, fp.phase * 0.25 + wheelAngle * 0.3);
        flatRgb[i3] = Math.min(255, flatRgb[i3] * 0.35 + wc[0] * on + 45 * on);
        flatRgb[i3 + 1] = Math.min(255, flatRgb[i3 + 1] * 0.35 + wc[1] * on + 35 * on);
        flatRgb[i3 + 2] = Math.min(255, flatRgb[i3 + 2] * 0.35 + wc[2] * on + 20 * on);
      } else {
        const wc = sampleDichroicWheel(wheelMode, fp.phase - wheelAngle);
        const twinkle = 0.55 + 0.45 * Math.sin(nowSec * 8.5 * wheelSpeed + i * 1.73);
        const gain = fp.kind === 'contour' || fp.kind === 'custom' ? 1.18 * twinkle : 0.96 * twinkle;

        flatRgb[i3] = Math.min(255, flatRgb[i3] * 0.42 + wc[0] * gain + 42 * twinkle);
        flatRgb[i3 + 1] = Math.min(255, flatRgb[i3 + 1] * 0.42 + wc[1] * gain + 42 * twinkle);
        flatRgb[i3 + 2] = Math.min(255, flatRgb[i3 + 2] * 0.42 + wc[2] * gain + 42 * twinkle);
      }
    }
  }

  return flatRgb;
}
