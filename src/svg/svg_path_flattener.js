/**
 * @file src/svg/svg_path_flattener.js
 * @brief Full W3C SVG 1.1 `<path d="...">` parser, curve flattener (Cubic, Quadratic & Elliptical Arc),
 *        and Ramer-Douglas-Peucker polyline simplifier.
 *        100% pure isomorphic ES2022 (runs identically in Browser and Node.js CLI).
 */

import { applyMatrix2D } from './matrix2d.js';

const TOKEN_RE = /[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

function sampleCubic(x0, y0, x1, y1, x2, y2, x3, y3, steps, out) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const x = mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3;
    const y = mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3;
    out.push([x, y]);
  }
}

function sampleQuad(x0, y0, x1, y1, x2, y2, steps, out) {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    out.push([
      mt * mt * x0 + 2 * mt * t * x1 + t * t * x2,
      mt * mt * y0 + 2 * mt * t * y1 + t * t * y2,
    ]);
  }
}

// W3C SVG 1.1 F.6.5 Endpoint-to-Center Elliptical Arc Parameterization
function sampleSvgArc(x1, y1, rxIn, ryIn, phiDeg, fA, fS, x2, y2, out) {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) {
    out.push([x2, y2]);
    return;
  }

  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x1 - x2) * 0.5;
  const dy2 = (y1 - y2) * 0.5;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  let rx2 = rx * rx;
  let ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;

  const lambda = x1p2 / rx2 + y1p2 / ry2;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
    rx2 = rx * rx;
    ry2 = ry * ry;
  }

  const sign = (fA === fS) ? -1 : 1;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2);
  const den = rx2 * y1p2 + ry2 * x1p2;
  const coef = den > 1e-9 ? sign * Math.sqrt(num / den) : 0;
  const cxp = coef * ((rx * y1p) / ry);
  const cyp = coef * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) * 0.5;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) * 0.5;

  function vecAngle(ux, uy, vx, vy) {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ang = Math.acos(Math.max(-1, Math.min(1, len > 1e-9 ? dot / len : 1)));
    return (ux * vy - uy * vx) < 0 ? -ang : ang;
  }

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!fS && dTheta > 0) dTheta -= Math.PI * 2;
  if (fS && dTheta < 0) dTheta += Math.PI * 2;

  const steps = Math.max(4, Math.min(24, Math.ceil((Math.abs(dTheta) / (Math.PI * 2)) * 24)));
  for (let i = 1; i <= steps; i++) {
    const ang = theta1 + (dTheta * i) / steps;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    out.push([
      cosPhi * rx * ca - sinPhi * ry * sa + cx,
      sinPhi * rx * ca + cosPhi * ry * sa + cy,
    ]);
  }
}

/**
 * Ramer-Douglas-Peucker simplification on an array of `[x, y]` points.
 * @param {Array<[number, number]>} pts
 * @param {number} epsilon
 * @returns {Array<[number, number]>}
 */
export function simplifyRdp(pts, epsilon) {
  if (pts.length < 3 || epsilon <= 0) return pts;
  const [x1, y1] = pts[0];
  const [x2, y2] = pts[pts.length - 1];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);

  let maxDist = -1;
  let index = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const d = len < 1e-6
      ? Math.hypot(px - x1, py - y1)
      : Math.abs(dy * px - dx * py + x2 * y1 - y2 * x1) / len;
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyRdp(pts.slice(0, index + 1), epsilon);
    const right = simplifyRdp(pts.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[pts.length - 1]];
}

/**
 * Simplifies a closed or open ring while preserving loop topology.
 * @param {Array<[number, number]>} pts
 * @param {boolean} closed
 * @param {number} epsilon
 * @returns {Array<[number, number]>}
 */
export function simplifyRing(pts, closed, epsilon) {
  if (!closed) return simplifyRdp(pts, epsilon);
  if (pts.length <= 4) return pts;
  const mid = pts.length >> 1;
  const half1 = simplifyRdp(pts.slice(0, mid + 1), epsilon);
  const half2 = simplifyRdp(pts.slice(mid).concat([pts[0]]), epsilon);
  const merged = half1.slice(0, -1).concat(half2.slice(0, -1));
  return merged.length >= 3 ? merged : pts.slice(0, 3);
}

/**
 * Parses an SVG path `d` string and flattens curves into transformed `{ closed, points }` rings.
 * @param {string} d
 * @param {number[]} [matrix=[1,0,0,1,0,0]]
 * @param {number} [curveSegments=8]
 * @returns {Array<{ closed: boolean, points: Array<[number, number]> }>}
 */
export function flattenSvgPath(d, matrix = [1, 0, 0, 1, 0, 0], curveSegments = 8) {
  if (!d || typeof d !== 'string') return [];
  const tokens = d.match(TOKEN_RE);
  if (!tokens) return [];

  const rings = [];
  let curPts = [];
  let cx = 0, cy = 0;
  let sx = 0, sy = 0;
  let lastCtrlX = 0, lastCtrlY = 0;
  let lastCmd = '';
  let idx = 0;

  function flushRing(closed) {
    if (curPts.length >= 2) {
      // Remove duplicate closing vertex if identical to start
      if (closed && curPts.length > 2) {
        const last = curPts[curPts.length - 1];
        if (Math.hypot(last[0] - curPts[0][0], last[1] - curPts[0][1]) < 1e-4) {
          curPts.pop();
        }
      }
      if (curPts.length >= (closed ? 3 : 2)) {
        rings.push({
          closed,
          points: curPts.map(pt => applyMatrix2D(matrix, pt[0], pt[1])),
        });
      }
    }
    curPts = [];
  }

  let cmd = '';
  while (idx < tokens.length) {
    const tk = tokens[idx];
    if (/^[A-Za-z]$/.test(tk)) {
      cmd = tk;
      idx++;
    } else if (!cmd) {
      break;
    }

    const isRel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      flushRing(true);
      cx = sx;
      cy = sy;
      lastCmd = 'Z';
      cmd = '';
      continue;
    }

    if (upper === 'M') {
      flushRing(false);
      const nx = Number(tokens[idx++]) + (isRel ? cx : 0);
      const ny = Number(tokens[idx++]) + (isRel ? cy : 0);
      cx = sx = nx;
      cy = sy = ny;
      curPts.push([cx, cy]);
      cmd = isRel ? 'l' : 'L'; // Implicit subsequent pairs are LineTo per SVG spec
      lastCmd = 'M';
    } else if (upper === 'L') {
      cx = Number(tokens[idx++]) + (isRel ? cx : 0);
      cy = Number(tokens[idx++]) + (isRel ? cy : 0);
      curPts.push([cx, cy]);
      lastCmd = 'L';
    } else if (upper === 'H') {
      cx = Number(tokens[idx++]) + (isRel ? cx : 0);
      curPts.push([cx, cy]);
      lastCmd = 'H';
    } else if (upper === 'V') {
      cy = Number(tokens[idx++]) + (isRel ? cy : 0);
      curPts.push([cx, cy]);
      lastCmd = 'V';
    } else if (upper === 'C') {
      const x1 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y1 = Number(tokens[idx++]) + (isRel ? cy : 0);
      const x2 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y2 = Number(tokens[idx++]) + (isRel ? cy : 0);
      const x3 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y3 = Number(tokens[idx++]) + (isRel ? cy : 0);
      sampleCubic(cx, cy, x1, y1, x2, y2, x3, y3, curveSegments, curPts);
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x3;
      cy = y3;
      lastCmd = 'C';
    } else if (upper === 'S') {
      const x1 = (lastCmd === 'C' || lastCmd === 'S') ? 2 * cx - lastCtrlX : cx;
      const y1 = (lastCmd === 'C' || lastCmd === 'S') ? 2 * cy - lastCtrlY : cy;
      const x2 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y2 = Number(tokens[idx++]) + (isRel ? cy : 0);
      const x3 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y3 = Number(tokens[idx++]) + (isRel ? cy : 0);
      sampleCubic(cx, cy, x1, y1, x2, y2, x3, y3, curveSegments, curPts);
      lastCtrlX = x2;
      lastCtrlY = y2;
      cx = x3;
      cy = y3;
      lastCmd = 'S';
    } else if (upper === 'Q') {
      const x1 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y1 = Number(tokens[idx++]) + (isRel ? cy : 0);
      const x2 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y2 = Number(tokens[idx++]) + (isRel ? cy : 0);
      sampleQuad(cx, cy, x1, y1, x2, y2, curveSegments, curPts);
      lastCtrlX = x1;
      lastCtrlY = y1;
      cx = x2;
      cy = y2;
      lastCmd = 'Q';
    } else if (upper === 'T') {
      const x1 = (lastCmd === 'Q' || lastCmd === 'T') ? 2 * cx - lastCtrlX : cx;
      const y1 = (lastCmd === 'Q' || lastCmd === 'T') ? 2 * cy - lastCtrlY : cy;
      const x2 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y2 = Number(tokens[idx++]) + (isRel ? cy : 0);
      sampleQuad(cx, cy, x1, y1, x2, y2, curveSegments, curPts);
      lastCtrlX = x1;
      lastCtrlY = y1;
      cx = x2;
      cy = y2;
      lastCmd = 'T';
    } else if (upper === 'A') {
      const rx = Number(tokens[idx++]);
      const ry = Number(tokens[idx++]);
      const rot = Number(tokens[idx++]);
      const fA = Number(tokens[idx++]) !== 0 ? 1 : 0;
      const fS = Number(tokens[idx++]) !== 0 ? 1 : 0;
      const x2 = Number(tokens[idx++]) + (isRel ? cx : 0);
      const y2 = Number(tokens[idx++]) + (isRel ? cy : 0);
      sampleSvgArc(cx, cy, rx, ry, rot, fA, fS, x2, y2, curPts);
      cx = x2;
      cy = y2;
      lastCmd = 'A';
    } else {
      idx++;
    }
  }

  flushRing(false);
  return rings;
}
