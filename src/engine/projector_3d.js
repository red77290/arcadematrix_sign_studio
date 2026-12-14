/**
 * @file src/engine/projector_3d.js
 * @brief 100% Real-Time 2D & 3D Vector Polygon Extrusion Renderer (`2d`, `spin360`, `gimbal`, `cube4`).
 *        Projects mathematical vector vertices `(lx, ly, lz)` in 3D perspective at every 60 FPS frame
 *        and rasterizes monolithic single-block 3D side-wall quads + compound vector curves directly
 *        at supersampled target resolution (ZERO bitmap textures, ZERO discrete slice gaps).
 */

import { parseHexRgb } from '../domain/sign_recipe.js';
import { computeBallastGains, shadeRealtimeVectorFrame } from './light_shaders.js';
import {
  clearScanlineSurface,
  downsampleScanlineSurface,
  fillCompoundRings,
  fillRadialAcrylicQuad,
  strokeProjectedRings,
} from './vector_scanline.js';

function makeCamera(W, H, SS, yaw, pitch, camDist, zoom = 1.0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);

  // R = Rx(pitch) * Ry(yaw)
  const Ex0 = cy,  Ex1 = sp * sy, Ex2 = cp * sy;
  const Ey0 = 0,   Ey1 = cp,      Ey2 = -sp;
  const Ez0 = -sy, Ez1 = sp * cy, Ez2 = cp * cy;

  const sw = W * SS, sh = H * SS;
  const cxS = sw * 0.5, cyS = sh * 0.5;
  const halfSh = sh * 0.5 * zoom;

  return {
    W, H, SS, sw, sh, camDist, halfSh,
    Ex0, Ex1, Ex2, Ey0, Ey1, Ey2, Ez0, Ez1, Ez2,
    Ox: -camDist * Ex2,
    Oy: -camDist * Ey2,
    Oz: -camDist * Ez2,
    project(lx, ly, lz) {
      const wx = lx * Ex0 + ly * Ey0 + lz * Ez0;
      const wy = lx * Ex1 + ly * Ey1 + lz * Ez1;
      const wz = lx * Ex2 + ly * Ey2 + lz * Ez2;
      const zc = Math.max(0.18, wz + camDist);
      const scale = camDist / zc;
      return [cxS + wx * halfSh * scale, cyS + wy * halfSh * scale, scale];
    },
    projectLogical(lx, ly, lz) {
      const wx = lx * Ex0 + ly * Ey0 + lz * Ez0;
      const wy = lx * Ex1 + ly * Ey1 + lz * Ez1;
      const wz = lx * Ex2 + ly * Ey2 + lz * Ez2;
      const zc = Math.max(0.18, wz + camDist);
      const scale = camDist / zc;
      const px = Math.round(W * 0.5 + wx * (H * 0.5 * zoom) * scale - 0.5);
      const py = Math.round(H * 0.5 + wy * (H * 0.5 * zoom) * scale - 0.5);
      return [px, py];
    },
  };
}

function drawVectorFaceOnPlane(surf, cam, signPrep, mapPoint3D, gains, shadeGain, glintAdd, drawBox, drawBody = true) {
  const { recipe, vectorLayers, box } = signPrep;

  if (recipe.bgBox && drawBox) {
    const bw = box.boxHalfW, bh = box.boxHalfH;
    const borderRgb = parseHexRgb(recipe.bgBox.border, [255, 255, 255]);
    const fillRgb = parseHexRgb(recipe.bgBox.fill, [230, 0, 18]);
    const edgeRgb = parseHexRgb(recipe.bgBox.edge, [120, 0, 10]);
    const bEnv = (0.3 + 0.7 * gains[0]) * shadeGain;

    const outerQuad = [
      cam.project(...mapPoint3D(-bw, -bh)),
      cam.project(...mapPoint3D(bw, -bh)),
      cam.project(...mapPoint3D(bw, bh)),
      cam.project(...mapPoint3D(-bw, bh)),
    ];
    fillCompoundRings(
      surf,
      [{ closed: true, pts: outerQuad }],
      false,
      Math.min(255, borderRgb[0] * bEnv + glintAdd),
      Math.min(255, borderRgb[1] * bEnv + glintAdd),
      Math.min(255, borderRgb[2] * bEnv + glintAdd)
    );

    const padW = Math.max(0.03, bw * 0.032);
    const padH = Math.max(0.03, bh * 0.048);
    const innerQuad = [
      cam.project(...mapPoint3D(-bw + padW, -bh + padH)),
      cam.project(...mapPoint3D(bw - padW, -bh + padH)),
      cam.project(...mapPoint3D(bw - padW, bh - padH)),
      cam.project(...mapPoint3D(-bw + padW, bh - padH)),
    ];
    const cProj = cam.project(...mapPoint3D(0, 0));
    const rPx = Math.hypot(innerQuad[1][0] - innerQuad[0][0], innerQuad[2][1] - innerQuad[1][1]) * 0.58;
    fillRadialAcrylicQuad(
      surf,
      innerQuad,
      cProj,
      rPx,
      [Math.min(255, fillRgb[0] * bEnv + glintAdd), Math.min(255, fillRgb[1] * bEnv + glintAdd), Math.min(255, fillRgb[2] * bEnv + glintAdd)],
      [Math.min(255, edgeRgb[0] * bEnv + glintAdd * 0.5), Math.min(255, edgeRgb[1] * bEnv + glintAdd * 0.5), Math.min(255, edgeRgb[2] * bEnv + glintAdd * 0.5)]
    );
  }

  if (!drawBody) return;
  for (let l = 0; l < vectorLayers.length; l++) {
    const ly = vectorLayers[l];
    const gEnv = (recipe.bgBox ? 1.0 : gains[ly.group]) * shadeGain;
    const lum = ly.rgb[0] + ly.rgb[1] + ly.rgb[2];
    const gl = lum > 90 ? glintAdd : 0;
    const rc = Math.min(255, ly.rgb[0] * gEnv + gl);
    const gc = Math.min(255, ly.rgb[1] * gEnv + gl);
    const bc = Math.min(255, ly.rgb[2] * gEnv + gl * 1.06);

    let avgScale = 1.0;
    const projRings = new Array(ly.rings.length);
    for (let r = 0; r < ly.rings.length; r++) {
      const srcPts = ly.rings[r].pts;
      const dstPts = new Array(srcPts.length);
      for (let i = 0; i < srcPts.length; i++) {
        const p = cam.project(...mapPoint3D(srcPts[i][0], srcPts[i][1]));
        dstPts[i] = [p[0], p[1]];
        if (i === 0) avgScale = p[2];
      }
      projRings[r] = { closed: ly.rings[r].closed, pts: dstPts };
    }

    if (ly.strokeOnly) {
      const swPx = Math.max(1.2 * cam.SS, ly.strokeWidthIso * cam.halfSh * avgScale);
      strokeProjectedRings(surf, projRings, swPx, rc, gc, bc);
    } else {
      fillCompoundRings(surf, projRings, ly.evenOdd, rc, gc, bc);
    }
  }
}

function renderExtrudedSolidBlock(surf, cam, activeBake, gains, drawBox, depthScale = 1.0, drawBody = true) {
  const { recipe, vectorLayers, box } = activeBake;
  const hasBox = Boolean(recipe.bgBox) && drawBox;
  const halfThick = (hasBox ? 0.125 : 0.062) * Math.max(0.15, Math.min(2.4, depthScale));
  const frontVisible = cam.Oz <= 0;
  const uFlip = frontVisible ? 1 : -1;
  const nearZ = frontVisible ? -halfThick : halfThick;
  const farZ = -nearZ;

  const specDot = Math.max(0.32, Math.abs(cam.Ez2) * 0.85 + 0.15);
  const glint = Math.pow(Math.max(0, 1.0 - Math.abs(Math.abs(cam.Ez2) - 0.90) * 4.5), 2.5) * 38;

  if (hasBox) {
    // Watertight single-block 3D convex hexahedron casing for lightbox signs!
    const bw = box.boxHalfW, bh = box.boxHalfH;
    const casingBase = parseHexRgb(recipe.bgBox.edge, [90, 20, 18]);
    const borderRgb = parseHexRgb(recipe.bgBox.border, [220, 200, 175]);
    const mixR = casingBase[0] * 0.65 + borderRgb[0] * 0.22;
    const mixG = casingBase[1] * 0.65 + borderRgb[1] * 0.22;
    const mixB = casingBase[2] * 0.65 + borderRgb[2] * 0.22;

    const walls = [
      { vis: cam.Ox < -bw, shade: 0.72, q: [[-bw, -bh, nearZ], [-bw, bh, nearZ], [-bw, bh, farZ], [-bw, -bh, farZ]] },
      { vis: cam.Ox > bw,  shade: 0.78, q: [[bw, -bh, nearZ], [bw, bh, nearZ], [bw, bh, farZ], [bw, -bh, farZ]] },
      { vis: cam.Oy < -bh, shade: 0.86, q: [[-bw, -bh, nearZ], [bw, -bh, nearZ], [bw, -bh, farZ], [-bw, -bh, farZ]] },
      { vis: cam.Oy > bh,  shade: 0.56, q: [[-bw, bh, nearZ], [bw, bh, nearZ], [bw, bh, farZ], [-bw, bh, farZ]] },
    ];
    for (const w of walls) {
      if (!w.vis) continue;
      const pts = w.q.map(p => cam.project(p[0], p[1], p[2]));
      fillCompoundRings(surf, [{ closed: true, pts }], false, mixR * w.shade, mixG * w.shade, mixB * w.shade);
    }

    if (Math.abs(cam.Oz) > halfThick) {
      drawVectorFaceOnPlane(surf, cam, activeBake, (lx, ly) => [lx * uFlip, ly, nearZ], gains, specDot, glint, true, drawBody);
    }
    return { nearZ, uFlip, visibleCap: Math.abs(cam.Oz) > halfThick };
  }

  if (!drawBody) return { nearZ, uFlip, visibleCap: true };
  // Open channel-letter / neon sign: 1) Far cap silhouette -> 2) Depth-sorted solid 3D side quads -> 3) Near vector cap!
  drawVectorFaceOnPlane(surf, cam, activeBake, (lx, ly) => [lx * uFlip, ly, farZ], gains, 0.30, 0, false);

  const quads = [];
  for (let l = 0; l < vectorLayers.length; l++) {
    const ly = vectorLayers[l];
    const gEnv = gains[ly.group];
    const halfStroke = ly.strokeOnly ? Math.max(0.015, ly.strokeWidthIso * 0.45) : 0;

    for (let r = 0; r < ly.rings.length; r++) {
      const pts = ly.rings[r].pts;
      const n = pts.length;
      const segs = ly.rings[r].closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const ax = pts[i][0] * uFlip, ay = pts[i][1];
        const bx = pts[(i + 1) % n][0] * uFlip, by = pts[(i + 1) % n][1];
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 1e-5) continue;

        const nx = -dy / len, ny = dx / len;
        const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
        const distSq = (mx - cam.Ox) * (mx - cam.Ox) + (my - cam.Oy) * (my - cam.Oy);
        const wNx = nx * cam.Ex0 + ny * cam.Ey0;
        const wNy = nx * cam.Ex1 + ny * cam.Ey1;
        const lambert = (0.36 + 0.24 * Math.abs(wNx * 0.7 - wNy * 0.5 + 0.35)) * gEnv;

        quads.push({
          distSq,
          ax, ay, bx, by,
          swPx: halfStroke > 0 ? halfStroke * 2 * cam.halfSh : 0,
          rc: ly.rgb[0] * lambert + 10,
          gc: ly.rgb[1] * lambert + 12,
          bc: ly.rgb[2] * lambert + 16,
        });
      }
    }
  }

  quads.sort((a, b) => b.distSq - a.distSq);

  for (let q = 0; q < quads.length; q++) {
    const it = quads[q];
    const p0 = cam.project(it.ax, it.ay, nearZ);
    const p1 = cam.project(it.bx, it.by, nearZ);
    const p2 = cam.project(it.bx, it.by, farZ);
    const p3 = cam.project(it.ax, it.ay, farZ);
    const quadPts = [[p0[0], p0[1]], [p1[0], p1[1]], [p2[0], p2[1]], [p3[0], p3[1]]];
    fillCompoundRings(surf, [{ closed: true, pts: quadPts }], false, it.rc, it.gc, it.bc);
    if (it.swPx > 0) {
      strokeProjectedRings(surf, [{ closed: true, pts: quadPts }], it.swPx * p0[2], it.rc, it.gc, it.bc);
    }
  }

  drawVectorFaceOnPlane(surf, cam, activeBake, (lx, ly) => [lx * uFlip, ly, nearZ], gains, specDot, glint, false);
  return { nearZ, uFlip, visibleCap: Math.abs(cam.Oz) > halfThick * 0.35 };
}

/**
 * Renders one 60 FPS frame directly from pure vector geometry (`activeBake.vectorLayers` & `cubeBakes`)
 * into `projectedRgb` (`Float32Array` of `W * H * 3`).
 */
export function project3DFrame(activeBake, cubeBakes, projectedRgb, nowSec, params = {}) {
  const { W, H } = activeBake;
  const mode = params.mode || '2d';
  const flags = params.layerFlags || { neon: true, box: true, fiber: true, sweep: true };
  const shaderParams = params.shaderParams || { ignitionStartMs: 0, neonGlow: 1.0, fiberSpeed: 1.0, wheelOverride: 'auto' };
  const nowMs = Number(params.nowMs ?? nowSec * 1000);

  // Backwards-compatible fallback if called with a mock test object without `vectorLayers`
  if (!activeBake.vectorLayers && activeBake.flatRgb) {
    projectedRgb.set(activeBake.flatRgb.subarray(0, W * H * 3));
    return;
  }

  const surf = activeBake.scanSurf;
  clearScanlineSurface(surf);
  const gains = computeBallastGains(
    nowMs,
    nowSec,
    shaderParams.ignitionStartMs,
    Number(shaderParams.gasFlicker ?? 0.2)
  );
  const projectedFibers = [];

  const yaw = mode === '2d' && !params.useManualAngle ? 0 : Number(params.yaw || 0);
  const pitch = mode === '2d' && !params.useManualAngle ? 0 : Number(params.pitch || 0);

  if (mode === 'cube4') {
    const faces = cubeBakes && cubeBakes.length ? cubeBakes : [activeBake];
    const panelRatio = W / H;
    const Sy = 0.70;
    const S = Math.min(2.85, Math.max(0.56, panelRatio * 0.68));
    const camDist = 2.8 + S * 3.4;

    // Adapt rooftop pitch to face aspect so wide 4:1 panels (128x32, 256x64) maximize vertical sign face height
    const effPitch = params.rawPitchOverride
      ? pitch
      : pitch * Math.min(1.0, 1.05 / (S / Sy));

    const diag = S * Math.SQRT2;
    const pAbs = Math.min(0.65, Math.max(0.06, Math.abs(effPitch)));
    const cpFit = Math.cos(pAbs), spFit = Math.sin(pAbs);
    const wyFront = Sy * cpFit + diag * spFit;
    const wzFront = -diag * cpFit + Sy * spFit;
    const rawMaxY = (camDist / Math.max(0.8, camDist + wzFront)) * wyFront;
    const rawMaxX = (camDist / Math.max(0.8, camDist - S * 0.65)) * diag;
    const zoom = Math.min(0.91 / rawMaxY, (panelRatio * 0.90) / rawMaxX);

    const cam = makeCamera(W, H, surf.SS, yaw, effPitch, camDist, zoom);

    // Rooftop top cap (`y = -Sy`)
    if (cam.Oy < -Sy) {
      const capOuter = [
        cam.project(-S, -Sy, -S), cam.project(S, -Sy, -S),
        cam.project(S, -Sy, S),   cam.project(-S, -Sy, S),
      ];
      const sIn = S * 0.92;
      const capInner = [
        cam.project(-sIn, -Sy, -sIn), cam.project(sIn, -Sy, -sIn),
        cam.project(sIn, -Sy, sIn),   cam.project(-sIn, -Sy, sIn),
      ];
      fillCompoundRings(surf, [{ closed: true, pts: capOuter }], false, 36, 155, 245);
      fillCompoundRings(surf, [{ closed: true, pts: capInner }], false, 15, 20, 32);
    }

    const faceDefs = [
      { idx: 0, vis: cam.Oz < -S, shade: 0.65 + 0.35 * Math.max(0, cam.Ez2),  map: (u, v) => [u, v, -S] },
      { idx: 1, vis: cam.Ox > S,  shade: 0.65 + 0.35 * Math.max(0, -cam.Ex2), map: (u, v) => [S, v, u] },
      { idx: 2, vis: cam.Oz > S,  shade: 0.65 + 0.35 * Math.max(0, -cam.Ez2), map: (u, v) => [-u, v, S] },
      { idx: 3, vis: cam.Ox < -S, shade: 0.65 + 0.35 * Math.max(0, cam.Ex2),  map: (u, v) => [-S, v, -u] },
    ];

    for (const fd of faceDefs) {
      if (!fd.vis) continue;
      const fb = faces[fd.idx % faces.length] || activeBake;

      // Dark tower backing + glowing cyan Akihabara tower frame on every face
      const fOuter = [
        cam.project(...fd.map(-S, -Sy)), cam.project(...fd.map(S, -Sy)),
        cam.project(...fd.map(S, Sy)),   cam.project(...fd.map(-S, Sy)),
      ];
      const fInnerW = S * 0.95, fInnerH = Sy * 0.92;
      const fInner = [
        cam.project(...fd.map(-fInnerW, -fInnerH)), cam.project(...fd.map(fInnerW, -fInnerH)),
        cam.project(...fd.map(fInnerW, fInnerH)),   cam.project(...fd.map(-fInnerW, fInnerH)),
      ];
      fillCompoundRings(surf, [{ closed: true, pts: fOuter }], false, 24 * fd.shade, 95 * fd.shade, 155 * fd.shade);

      if (fb.recipe.bgBox && flags.box) {
        const borderRgb = parseHexRgb(fb.recipe.bgBox.border, [255, 255, 255]);
        const fillRgb = parseHexRgb(fb.recipe.bgBox.fill, [230, 0, 18]);
        const edgeRgb = parseHexRgb(fb.recipe.bgBox.edge, [120, 0, 10]);
        const bEnv = (0.3 + 0.7 * gains[0]) * fd.shade;
        fillCompoundRings(surf, [{ closed: true, pts: fInner }], false, borderRgb[0] * bEnv, borderRgb[1] * bEnv, borderRgb[2] * bEnv);

        const acW = fInnerW * 0.95, acH = fInnerH * 0.91;
        const acQuad = [
          cam.project(...fd.map(-acW, -acH)), cam.project(...fd.map(acW, -acH)),
          cam.project(...fd.map(acW, acH)),   cam.project(...fd.map(-acW, acH)),
        ];
        const cProj = cam.project(...fd.map(0, 0));
        const rPx = Math.hypot(acQuad[1][0] - acQuad[0][0], acQuad[2][1] - acQuad[1][1]) * 0.58;
        fillRadialAcrylicQuad(
          surf,
          acQuad,
          cProj,
          rPx,
          [fillRgb[0] * bEnv, fillRgb[1] * bEnv, fillRgb[2] * bEnv],
          [edgeRgb[0] * bEnv, edgeRgb[1] * bEnv, edgeRgb[2] * bEnv]
        );
      } else {
        fillCompoundRings(surf, [{ closed: true, pts: fInner }], false, 8, 11, 18);
      }

      // Uniform isotropic scale (`logoScale` identical on X and Y) so logos are NEVER squashed!
      const padRatio = fb.recipe.bgBox ? 0.82 : 0.87;
      const logoScale = Math.min(
        (S * padRatio) / Math.max(1e-3, fb.box.signHalfW),
        (Sy * padRatio) / Math.max(1e-3, fb.box.signHalfH)
      );

      if (flags.body !== false) {
        drawVectorFaceOnPlane(surf, cam, fb, (lx, ly) => fd.map(lx * logoScale, ly * logoScale), gains, fd.shade, 0, false, true);
      }

      for (let i = 0; i < fb.vectorFibers.length; i++) {
        const vf = fb.vectorFibers[i];
        let fu, fv;
        if (vf.kind === 'star' || vf.kind === 'burst' || vf.kind === 'bulb') {
          fu = (vf.lx / Math.max(0.25, fb.box.viewHalfW)) * fInnerW * 0.92;
          fv = (vf.ly / 0.94) * fInnerH * 0.90;
        } else {
          fu = vf.lx * logoScale;
          fv = vf.ly * logoScale;
        }
        if (Math.abs(fu) > fInnerW || Math.abs(fv) > fInnerH) continue;
        const [px, py] = cam.projectLogical(...fd.map(fu, fv));
        if (px >= 0 && px < W && py >= 0 && py < H) {
          projectedFibers.push({ px, py, phase: vf.phase, kind: vf.kind, wheelMode: fb.recipe.wheelMode });
        }
      }
    }
  } else if (mode === '2d' && !params.useManualAngle) {
    const cam = makeCamera(W, H, surf.SS, 0, 0, 3.2, 1.0);
    drawVectorFaceOnPlane(surf, cam, activeBake, (lx, ly) => [lx, ly, 0], gains, 1.0, 0, flags.box, flags.body !== false);
    for (let i = 0; i < activeBake.vectorFibers.length; i++) {
      const vf = activeBake.vectorFibers[i];
      const [px, py] = cam.projectLogical(vf.lx, vf.ly, 0);
      if (px >= 0 && px < W && py >= 0 && py < H) {
        projectedFibers.push({ px, py, phase: vf.phase, kind: vf.kind });
      }
    }
  } else {
    const camDist = Math.max(3.1, activeBake.box.viewHalfW * 2.05);
    const cam = makeCamera(W, H, surf.SS, yaw, pitch, camDist, 0.96);
    const depthScale = Number(params.depth3d ?? 1.0);
    const { nearZ, uFlip, visibleCap } = renderExtrudedSolidBlock(
      surf, cam, activeBake, gains, flags.box, depthScale, flags.body !== false
    );

    if (visibleCap) {
      for (let i = 0; i < activeBake.vectorFibers.length; i++) {
        const vf = activeBake.vectorFibers[i];
        const [px, py] = cam.projectLogical(vf.lx * uFlip, vf.ly, nearZ);
        if (px >= 0 && px < W && py >= 0 && py < H) {
          projectedFibers.push({ px, py, phase: vf.phase, kind: vf.kind });
        }
      }
    }
  }

  downsampleScanlineSurface(surf, activeBake.bodyRgb, activeBake.alphaCov);
  shadeRealtimeVectorFrame(activeBake, projectedFibers, projectedRgb, nowMs, nowSec, flags, shaderParams);
}
