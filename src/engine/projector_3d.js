/**
 * @file src/engine/projector_3d.js
 * @brief Exact ray-plane 3D Extruded Double-Sided Sign & 4-Face Akihabara Rooftop Cube Projector.
 *        Uses full camera-to-local rotation transpose `R^T` (`R = Rx(pitch) * Ry(yaw)`)
 *        matching the reference HUB75 physical sign simulator.
 */

import { parseHexRgb } from '../domain/sign_recipe.js';

/**
 * Bilinearly samples `buf` (`W * H * 3` RGB floats) at normalized coordinates `uNorm, vNorm` in `[-1..+1]`.
 */
function sampleBilinearNorm(buf, W, H, uNorm, vNorm, outRgb) {
  const fx = (uNorm * 0.5 + 0.5) * (W - 1);
  const fy = (vNorm * 0.5 + 0.5) * (H - 1);
  const x0 = Math.max(0, Math.min(W - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(H - 1, Math.floor(fy)));
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const i00 = (y0 * W + x0) * 3;
  const i10 = (y0 * W + x1) * 3;
  const i01 = (y1 * W + x0) * 3;
  const i11 = (y1 * W + x1) * 3;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  outRgb[0] = buf[i00] * w00 + buf[i10] * w10 + buf[i01] * w01 + buf[i11] * w11;
  outRgb[1] = buf[i00 + 1] * w00 + buf[i10 + 1] * w10 + buf[i01 + 1] * w01 + buf[i11 + 1] * w11;
  outRgb[2] = buf[i00 + 2] * w00 + buf[i10 + 2] * w10 + buf[i01 + 2] * w01 + buf[i11 + 2] * w11;
}

/**
 * Projects one 60 FPS frame into `projectedRgb` (`Float32Array` of `W * H * 3`).
 *
 * @param {object} activeBake Pre-shaded primary sign (`activeBake.flatRgb`)
 * @param {object[]} cubeBakes Array of 4 pre-shaded signs `[face0, face1, face2, face3]` for `cube4`
 * @param {Float32Array} projectedRgb Destination RGB buffer (`W * H * 3`)
 * @param {number} _nowSec Unused directly (angles resolved by caller)
 * @param {object} params `{ mode, yaw, pitch, useManualAngle, depth3d }`
 */
export function project3DFrame(activeBake, cubeBakes, projectedRgb, _nowSec, params) {
  const { W, H } = activeBake;
  const N = W * H;
  const mode = params.mode || '2d';

  if (mode === '2d' && !params.useManualAngle) {
    projectedRgb.set(activeBake.flatRgb.subarray(0, N * 3));
    return;
  }

  const yaw = Number(params.yaw || 0);
  const pitch = Number(params.pitch || 0);

  // Rotation matrix R = Rx(pitch) * Ry(yaw): maps local point P_loc to world P_w = R * P_loc.
  // R^T maps world camera origin O_w and world ray D_w into local sign/cube coordinates.
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const Ex0 = cy,  Ex1 = sp * sy, Ex2 = cp * sy;
  const Ey0 = 0,   Ey1 = cp,      Ey2 = -sp;
  const Ez0 = -sy, Ez1 = sp * cy, Ez2 = cp * cy;

  const aspect = W / H;
  const camDist = mode === 'cube4' ? 2.85 : 2.45;

  // Camera at world (0, 0, -camDist) looking toward +Z -> local camera origin O_loc = R^T * O_w
  const Ox = -camDist * Ex2;
  const Oy = -camDist * Ey2;
  const Oz = -camDist * Ez2;

  const samp = [0, 0, 0];
  projectedRgb.fill(0);

  // -------------------------------------------------------------------------
  // MODE: 4-FACE AKIHABARA ROOFTOP CUBE (`cube4`)
  // -------------------------------------------------------------------------
  if (mode === 'cube4') {
    const S = 0.68;
    const yScale = aspect >= 1.8 ? 0.74 : 0.82;
    const zoom = 1.08;
    const faces = cubeBakes && cubeBakes.length > 0 ? cubeBakes : [activeBake];

    for (let py = 0; py < H; py++) {
      const syScreen = (((py + 0.5) / H) * 2 - 1) * zoom;
      for (let px = 0; px < W; px++) {
        const sxScreen =
          (((px + 0.5) / W) * 2 - 1) *
          zoom *
          (aspect > 1 ? Math.min(1.45, aspect * 0.55) : 1.0);

        const Dx = sxScreen * Ex0 + syScreen * Ex1 + camDist * Ex2;
        const Dy = sxScreen * Ey0 + syScreen * Ey1 + camDist * Ey2;
        const Dz = sxScreen * Ez0 + syScreen * Ez1 + camDist * Ez2;

        let bestT = 1e9;
        let hitFace = -1;
        let hitU = 0;
        let hitV = 0;
        let shade = 1.0;

        // Face 0: z = -S (Front, normal 0,0,-1 -> visible if Dz > 0 and Oz < -S)
        if (Dz > 1e-5 && Oz < -S) {
          const t = (-S - Oz) / Dz;
          const hx = Ox + t * Dx;
          const hy = (Oy + t * Dy) / yScale;
          if (t > 0 && t < bestT && Math.abs(hx) <= S && Math.abs(hy) <= S) {
            bestT = t;
            hitFace = 0;
            hitU = hx / S;
            hitV = hy / S;
            shade = 0.65 + 0.35 * Math.max(0, cp * cy);
          }
        }

        // Face 2: z = +S (Back, normal 0,0,+1 -> visible if Dz < 0 and Oz > S)
        if (Dz < -1e-5 && Oz > S) {
          const t = (S - Oz) / Dz;
          const hx = Ox + t * Dx;
          const hy = (Oy + t * Dy) / yScale;
          if (t > 0 && t < bestT && Math.abs(hx) <= S && Math.abs(hy) <= S) {
            bestT = t;
            hitFace = 2;
            hitU = -hx / S;
            hitV = hy / S;
            shade = 0.65 + 0.35 * Math.max(0, -cp * cy);
          }
        }

        // Face 1: x = +S (Right, normal +1,0,0 -> visible if Dx < 0 and Ox > S)
        if (Dx < -1e-5 && Ox > S) {
          const t = (S - Ox) / Dx;
          const hz = Oz + t * Dz;
          const hy = (Oy + t * Dy) / yScale;
          if (t > 0 && t < bestT && Math.abs(hz) <= S && Math.abs(hy) <= S) {
            bestT = t;
            hitFace = 1;
            hitU = hz / S;
            hitV = hy / S;
            shade = 0.65 + 0.35 * Math.max(0, -Ex2);
          }
        }

        // Face 3: x = -S (Left, normal -1,0,0 -> visible if Dx > 0 and Ox < -S)
        if (Dx > 1e-5 && Ox < -S) {
          const t = (-S - Ox) / Dx;
          const hz = Oz + t * Dz;
          const hy = (Oy + t * Dy) / yScale;
          if (t > 0 && t < bestT && Math.abs(hz) <= S && Math.abs(hy) <= S) {
            bestT = t;
            hitFace = 3;
            hitU = -hz / S;
            hitV = hy / S;
            shade = 0.65 + 0.35 * Math.max(0, Ex2);
          }
        }

        // Top rooftop cap: y = -S * yScale
        const topY = -S * yScale;
        if (Dy > 1e-5 && Oy < topY) {
          const t = (topY - Oy) / Dy;
          const hx = Ox + t * Dx;
          const hz = Oz + t * Dz;
          if (t > 0 && t < bestT && Math.abs(hx) <= S && Math.abs(hz) <= S) {
            bestT = t;
            hitFace = 99;
            hitU = hx / S;
            hitV = hz / S;
          }
        }

        if (hitFace >= 0) {
          const i3 = (py * W + px) * 3;
          if (hitFace === 99) {
            const edge = Math.max(Math.abs(hitU), Math.abs(hitV));
            const rim = edge > 0.90 ? (edge - 0.90) * 10.0 : 0.0;
            projectedRgb[i3] = Math.min(255, 14 + rim * 40);
            projectedRgb[i3 + 1] = Math.min(255, 18 + rim * 165);
            projectedRgb[i3 + 2] = Math.min(255, 28 + rim * 255);
          } else {
            const fb = faces[hitFace % faces.length] || activeBake;
            sampleBilinearNorm(fb.flatRgb, fb.W, fb.H, hitU, hitV, samp);
            const borderEdge = Math.max(Math.abs(hitU), Math.abs(hitV));
            const frameRim = borderEdge > 0.94 ? 38 : 0;
            projectedRgb[i3] = Math.min(255, samp[0] * shade + frameRim * 0.5);
            projectedRgb[i3 + 1] = Math.min(255, samp[1] * shade + frameRim * 0.8);
            projectedRgb[i3 + 2] = Math.min(255, samp[2] * shade + frameRim * 1.2);
          }
        }
      }
    }
    return;
  }

  // -------------------------------------------------------------------------
  // MODE: 360° EXTRUDED DOUBLE-SIDED SUSPENDED SIGN (`spin360`) & 3D GIMBAL
  // -------------------------------------------------------------------------
  const depthScale = Number(params.depth3d ?? 1.25);
  const halfThick = 0.095 * depthScale;
  const frontVisible = Oz < 0;
  const faceZ = frontVisible ? -halfThick : halfThick;
  const specDot = Math.max(0, Math.abs(Ez2) * 0.88 + 0.12);
  const specFlash = Math.pow(Math.max(0, 1.0 - Math.abs(Math.abs(Ez2) - 0.90) * 4.5), 2.5) * 42;
  const hasBox = Boolean(activeBake.recipe.bgBox);
  const rimRgb = activeBake.recipe.bgBox
    ? parseHexRgb(activeBake.recipe.bgBox.neonRim || activeBake.recipe.bgBox.border)
    : parseHexRgb(activeBake.recipe.neonColor || '#00b4ff');

  for (let py = 0; py < H; py++) {
    const syScreen = (((py + 0.5) / H) * 2 - 1) * 1.06;
    for (let px = 0; px < W; px++) {
      const sxScreen = (((px + 0.5) / W) * 2 - 1) * 1.06;
      const Dx = sxScreen * Ex0 + syScreen * Ex1 + camDist * Ex2;
      const Dy = sxScreen * Ey0 + syScreen * Ey1 + camDist * Ey2;
      const Dz = sxScreen * Ez0 + syScreen * Ez1 + camDist * Ez2;
      if (Math.abs(Dz) < 1e-5) continue;

      const i3 = (py * W + px) * 3;
      const tFace = (faceZ - Oz) / Dz;
      if (tFace > 0) {
        const uRaw = Ox + tFace * Dx;
        const vRaw = Oy + tFace * Dy;
        // Double-sided sign: flip horizontal U on rear face so typography is never mirrored!
        const uTex = frontVisible ? uRaw : -uRaw;
        if (Math.abs(uTex) <= 1.0 && Math.abs(vRaw) <= 1.0) {
          sampleBilinearNorm(activeBake.flatRgb, W, H, uTex, vRaw, samp);
          const lumSum = samp[0] + samp[1] + samp[2];
          if (hasBox || lumSum > 165) {
            const glint = hasBox ? specFlash : specFlash * Math.min(1.0, (lumSum - 150) / 220);
            projectedRgb[i3] = Math.min(255, samp[0] * specDot + glint);
            projectedRgb[i3 + 1] = Math.min(255, samp[1] * specDot + glint);
            projectedRgb[i3 + 2] = Math.min(255, samp[2] * specDot + glint * 1.08);
            continue;
          } else if (lumSum > 4) {
            projectedRgb[i3] = samp[0] * specDot;
            projectedRgb[i3 + 1] = samp[1] * specDot;
            projectedRgb[i3 + 2] = samp[2] * specDot;
          }
        }
      }

      // Extruded 3D Side Depth Slices (-halfThick .. +halfThick)
      const SLABS = 7;
      for (let s = 1; s <= SLABS; s++) {
        const frac = s / (SLABS + 1);
        const zSlice = frontVisible
          ? -halfThick + frac * 2 * halfThick
          : halfThick - frac * 2 * halfThick;
        const tS = (zSlice - Oz) / Dz;
        if (tS <= 0) continue;
        const uS = (frontVisible ? 1 : -1) * (Ox + tS * Dx);
        const vS = Oy + tS * Dy;
        if (Math.abs(uS) <= 1.0 && Math.abs(vS) <= 1.0) {
          sampleBilinearNorm(activeBake.flatRgb, W, H, uS, vS, samp);
          if (hasBox || samp[0] + samp[1] + samp[2] > 165) {
            const sideShade = 0.34 + 0.26 * (1 - frac);
            const neonBand = Math.abs(frac - 0.5) < 0.18 ? 0.48 : 0.16;
            projectedRgb[i3] = Math.max(
              projectedRgb[i3],
              Math.min(255, samp[0] * sideShade + rimRgb[0] * neonBand)
            );
            projectedRgb[i3 + 1] = Math.max(
              projectedRgb[i3 + 1],
              Math.min(255, samp[1] * sideShade + rimRgb[1] * neonBand)
            );
            projectedRgb[i3 + 2] = Math.max(
              projectedRgb[i3 + 2],
              Math.min(255, samp[2] * sideShade + rimRgb[2] * neonBand)
            );
            break;
          }
        }
      }
    }
  }
}
