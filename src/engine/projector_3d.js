/**
 * @file src/engine/projector_3d.js
 * @brief Perspective 3D volumetric sign projector (`2d`, `spin360`, `gimbal`, `cube4`).
 *        Projects pre-shaded HUB75 sign buffers in 3D space with double-sided thickness
 *        extrusion, Lambert/Fresnel glints, and 4-face Akihabara rooftop cube rotation.
 */

import { parseHexRgb } from '../domain/sign_recipe.js';

function sampleBilinear(flat, W, H, u, v, out) {
  const fx = u * (W - 1);
  const fy = v * (H - 1);
  if (fx < 0 || fx > W - 1 || fy < 0 || fy > H - 1) {
    out[0] = 0; out[1] = 0; out[2] = 0;
    return false;
  }
  const x0 = fx | 0;
  const y0 = fy | 0;
  const x1 = x0 < W - 1 ? x0 + 1 : x0;
  const y1 = y0 < H - 1 ? y0 + 1 : y0;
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

  out[0] = flat[i00] * w00 + flat[i10] * w10 + flat[i01] * w01 + flat[i11] * w11;
  out[1] = flat[i00 + 1] * w00 + flat[i10 + 1] * w10 + flat[i01 + 1] * w01 + flat[i11 + 1] * w11;
  out[2] = flat[i00 + 2] * w00 + flat[i10 + 2] * w10 + flat[i01 + 2] * w01 + flat[i11 + 2] * w11;
  return true;
}

function intersectRotatedQuad(rx, ry, rz, cY, sY, cX, sX, zOffset, halfW, halfH) {
  const dx1 = rx * cY - rz * sY;
  const dy1 = ry * cX - (rx * sY + rz * cY) * sX;
  const dz1 = ry * sX + (rx * sY + rz * cY) * cX;

  const oz1 = -2.85 * cY * cX;
  const oy1 = 2.85 * cY * sX;

  if (Math.abs(dz1) < 1e-5) return null;
  const t = (zOffset - oz1) / dz1;
  if (t <= 0.1) return null;

  const hx = t * dx1;
  const hy = oy1 + t * dy1;
  if (Math.abs(hx) > halfW || Math.abs(hy) > halfH) return null;

  return {
    t,
    u: (hx / halfW) * 0.5 + 0.5,
    v: (hy / halfH) * 0.5 + 0.5,
    nz: dz1 < 0 ? 1 : -1,
  };
}

/**
 * Projects one 60 FPS frame into `projectedRgb` (`Float32Array` of `W * H * 3`).
 *
 * @param {object} activeBake Pre-shaded primary sign (`activeBake.flatRgb`)
 * @param {object[]} cubeBakes Array of 4 pre-shaded signs for `cube4` mode
 * @param {Float32Array} projectedRgb Destination RGB buffer (`W * H * 3`)
 * @param {number} nowSec Current time in seconds
 * @param {object} params `{ mode, yaw, pitch }`
 */
export function project3DFrame(activeBake, cubeBakes, projectedRgb, nowSec, params) {
  const { W, H } = activeBake;
  const mode = params.mode || '2d';
  if (mode === '2d') {
    projectedRgb.set(activeBake.flatRgb);
    return;
  }

  projectedRgb.fill(0);
  const aspect = W / H;
  const fovScale = 0.76;
  const tmp = [0, 0, 0];

  const yaw = Number(params.yaw || 0);
  const pitch = Number(params.pitch || 0);
  const cY = Math.cos(yaw), sY = Math.sin(yaw);
  const cX = Math.cos(pitch), sX = Math.sin(pitch);

  if (mode === 'spin360' || mode === 'gimbal') {
    const halfW = aspect * 0.96;
    const halfH = 0.96;
    const thickness = activeBake.recipe.bgBox ? 0.24 : 0.16;
    const numSlices = 7;
    const sideCol = parseHexRgb(
      activeBake.recipe.bgBox ? activeBake.recipe.bgBox.edge : activeBake.recipe.neonColor,
      [30, 80, 160]
    );

    const faceDot = Math.abs(cY * cX);
    const fresnel = Math.pow(1.0 - faceDot, 2.2);
    const specFlash = Math.exp(-Math.pow((faceDot - 0.94) / 0.08, 2)) * 42;
    const hasBox = Boolean(activeBake.recipe.bgBox);

    for (let py = 0; py < H; py++) {
      const sy = ((py + 0.5) / H - 0.5) * 2.0 * fovScale;
      for (let px = 0; px < W; px++) {
        const sx = ((px + 0.5) / W - 0.5) * 2.0 * aspect * fovScale;
        const invLen = 1.0 / Math.hypot(sx, sy, 2.65);
        const rx = sx * invLen, ry = sy * invLen, rz = 2.65 * invLen;
        const p3 = (py * W + px) * 3;

        const frontZ = cY >= 0 ? -thickness * 0.5 : thickness * 0.5;
        const backZ = -frontZ;

        const frontHit = intersectRotatedQuad(rx, ry, rz, cY, sY, cX, sX, frontZ, halfW, halfH);
        let drewFront = false;

        if (frontHit) {
          const u = cY >= 0 ? frontHit.u : 1.0 - frontHit.u;
          if (sampleBilinear(activeBake.flatRgb, W, H, u, frontHit.v, tmp)) {
            const lumSum = tmp[0] + tmp[1] + tmp[2];
            if (hasBox || lumSum > 165) {
              const shade = 0.72 + 0.28 * faceDot;
              projectedRgb[p3] = Math.min(255, tmp[0] * shade + specFlash + sideCol[0] * fresnel * 0.18);
              projectedRgb[p3 + 1] = Math.min(255, tmp[1] * shade + specFlash + sideCol[1] * fresnel * 0.18);
              projectedRgb[p3 + 2] = Math.min(255, tmp[2] * shade + specFlash + sideCol[2] * fresnel * 0.18);
              drewFront = true;
            } else if (lumSum > 4) {
              const glowShade = 0.55 + 0.45 * faceDot;
              projectedRgb[p3] = tmp[0] * glowShade;
              projectedRgb[p3 + 1] = tmp[1] * glowShade;
              projectedRgb[p3 + 2] = tmp[2] * glowShade;
            }
          }
        }

        if (!drewFront) {
          for (let s = 1; s < numSlices; s++) {
            const zOff = frontZ + (backZ - frontZ) * (s / numSlices);
            const sh = intersectRotatedQuad(rx, ry, rz, cY, sY, cX, sX, zOff, halfW, halfH);
            if (!sh) continue;
            const u = cY >= 0 ? sh.u : 1.0 - sh.u;
            if (sampleBilinear(activeBake.flatRgb, W, H, u, sh.v, tmp)) {
              const lum = tmp[0] + tmp[1] + tmp[2];
              if (hasBox || lum > 165) {
                const depthFade = 0.28 + 0.26 * (1 - s / numSlices);
                projectedRgb[p3] = Math.max(projectedRgb[p3], tmp[0] * depthFade + sideCol[0] * 0.22);
                projectedRgb[p3 + 1] = Math.max(projectedRgb[p3 + 1], tmp[1] * depthFade + sideCol[1] * 0.22);
                projectedRgb[p3 + 2] = Math.max(projectedRgb[p3 + 2], tmp[2] * depthFade + sideCol[2] * 0.22);
                break;
              }
            }
          }
        }
      }
    }
    return;
  }

  if (mode === 'cube4') {
    const halfS = Math.min(aspect * 0.66, 0.88);
    const halfH = 0.82;
    const camZ = -3.15;

    for (let py = 0; py < H; py++) {
      const sy = ((py + 0.5) / H - 0.5) * 2.0 * fovScale;
      for (let px = 0; px < W; px++) {
        const sx = ((px + 0.5) / W - 0.5) * 2.0 * aspect * fovScale;
        const invLen = 1.0 / Math.hypot(sx, sy, 2.7);
        const wx = sx * invLen, wy = sy * invLen, wz = 2.7 * invLen;

        const ry1 = wy * cX + wz * sX;
        const rz1 = -wy * sX + wz * cX;
        const dx = wx * cY + rz1 * sY;
        const dy = ry1;
        const dz = -wx * sY + rz1 * cY;

        const oy1 = camZ * sX;
        const oz1 = camZ * cX;
        const ox = oz1 * sY;
        const oy = oy1;
        const oz = oz1 * cY;

        let bestT = 1e9;
        let hitFace = -1;
        let hitU = 0, hitV = 0, lambert = 1.0;

        for (let f = 0; f < 4; f++) {
          let t = -1, u = 0, v = 0, ndot = 0;
          if (f === 0 && dz < -1e-5) {
            t = (-halfS - oz) / dz;
            const hx = ox + t * dx, hy = oy + t * dy;
            if (Math.abs(hx) <= halfS && Math.abs(hy) <= halfH) {
              u = (hx / halfS) * 0.5 + 0.5; v = (hy / halfH) * 0.5 + 0.5; ndot = -dz;
            } else t = -1;
          } else if (f === 1 && dx < -1e-5) {
            t = (halfS - ox) / dx;
            const hz = oz + t * dz, hy = oy + t * dy;
            if (Math.abs(hz) <= halfS && Math.abs(hy) <= halfH) {
              u = (hz / halfS) * 0.5 + 0.5; v = (hy / halfH) * 0.5 + 0.5; ndot = -dx;
            } else t = -1;
          } else if (f === 2 && dz > 1e-5) {
            t = (halfS - oz) / dz;
            const hx = ox + t * dx, hy = oy + t * dy;
            if (Math.abs(hx) <= halfS && Math.abs(hy) <= halfH) {
              u = (-hx / halfS) * 0.5 + 0.5; v = (hy / halfH) * 0.5 + 0.5; ndot = dz;
            } else t = -1;
          } else if (f === 3 && dx > 1e-5) {
            t = (-halfS - ox) / dx;
            const hz = oz + t * dz, hy = oy + t * dy;
            if (Math.abs(hz) <= halfS && Math.abs(hy) <= halfH) {
              u = (-hz / halfS) * 0.5 + 0.5; v = (hy / halfH) * 0.5 + 0.5; ndot = dx;
            } else t = -1;
          }

          if (t > 0.1 && t < bestT) {
            bestT = t; hitFace = f; hitU = u; hitV = v; lambert = 0.55 + 0.45 * ndot;
          }
        }

        if (Math.abs(dy) > 1e-5) {
          const capY = dy > 0 ? -halfH : halfH;
          const tCap = (capY - oy) / dy;
          if (tCap > 0.1 && tCap < bestT) {
            const hx = ox + tCap * dx, hz = oz + tCap * dz;
            if (Math.abs(hx) <= halfS && Math.abs(hz) <= halfS) {
              bestT = tCap; hitFace = 4;
              hitU = Math.max(Math.abs(hx), Math.abs(hz)) / halfS;
            }
          }
        }

        if (hitFace >= 0) {
          const p3 = (py * W + px) * 3;
          if (hitFace === 4) {
            const rim = hitU > 0.88 ? 85 : 18;
            projectedRgb[p3] = rim * 0.5;
            projectedRgb[p3 + 1] = rim * 0.7;
            projectedRgb[p3 + 2] = rim * 1.1;
          } else {
            const faceBake = cubeBakes[hitFace % cubeBakes.length] || activeBake;
            sampleBilinear(faceBake.flatRgb, W, H, hitU, hitV, tmp);
            const edgeFrame = hitU < 0.03 || hitU > 0.97 || hitV < 0.04 || hitV > 0.96 ? 28 : 0;
            projectedRgb[p3] = Math.min(255, (tmp[0] + 10) * lambert + edgeFrame);
            projectedRgb[p3 + 1] = Math.min(255, (tmp[1] + 12) * lambert + edgeFrame);
            projectedRgb[p3 + 2] = Math.min(255, (tmp[2] + 18) * lambert + edgeFrame * 1.3);
          }
        }
      }
    }
  }
}
