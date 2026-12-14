/**
 * @file src/svg/svg_compiler.js
 * @brief Pure isomorphic W3C 2D SVG XML parser and `VSG1` compiler.
 *        Converts standard `.svg` documents + `recipe.json` into compact `VSG1` binary buffers
 *        with zero external XML/DOM libraries (runs identically in Browser and Node.js CLI).
 */

import {
  VARIANT_MASKS,
  VSG_COORD_MAX,
  VSG_LIMITS,
  normalizeSignRecipe,
  parseHexRgb,
  rgbToHex,
} from '../domain/sign_recipe.js';
import { encodeVsg } from '../domain/vsg_contract.js';
import { IDENTITY_2D, matrixAverageScale, multiplyMatrix2D, parseSvgTransform } from './matrix2d.js';
import { flattenSvgPath, simplifyRing } from './svg_path_flattener.js';

const NAMED_COLORS = Object.freeze({
  white: '#ffffff',
  black: '#000000',
  red: '#ff0000',
  green: '#00aa44',
  blue: '#0066ff',
  yellow: '#ffdd00',
  cyan: '#00e5ff',
  magenta: '#ff00cc',
  orange: '#ff8800',
  silver: '#c0c0c0',
  gray: '#808080',
  grey: '#808080',
});

function normalizeSvgColor(raw, gradients, autoInvertDark = false) {
  if (!raw || raw === 'none' || raw === 'transparent') return null;
  const s = raw.trim();
  if (s.startsWith('url(#')) {
    const gid = s.slice(5).split(')')[0].trim();
    return gradients[gid] || '#00a6ff';
  }
  if (s.startsWith('rgb(')) {
    const nums = (s.match(/\d+/g) || [255, 255, 255]).map(Number);
    const hex = rgbToHex(nums);
    if (autoInvertDark && (nums[0] + nums[1] + nums[2]) < 45) return '#ffffff';
    return hex;
  }
  const lower = s.toLowerCase();
  const mapped = NAMED_COLORS[lower] || s;
  const rgb = parseHexRgb(mapped, [255, 255, 255]);
  if (autoInvertDark && (rgb[0] + rgb[1] + rgb[2]) < 45) return '#ffffff';
  return rgbToHex(rgb);
}

function parseAttributes(attrText) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const key = m[1].includes(':') ? m[1].split(':').pop() : m[1];
    attrs[key] = m[2] !== undefined ? m[2] : m[3];
  }
  return attrs;
}

function parseInlineStyle(styleStr) {
  const out = {};
  if (!styleStr) return out;
  for (const part of styleStr.split(';')) {
    const idx = part.indexOf(':');
    if (idx > 0) {
      out[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

function parseCssClasses(svgText) {
  const classes = {};
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let sm;
  while ((sm = styleRe.exec(svgText)) !== null) {
    const ruleRe = /([^{]+)\{([^}]*)\}/g;
    let rm;
    while ((rm = ruleRe.exec(sm[1])) !== null) {
      const props = parseInlineStyle(rm[2]);
      for (const sel of rm[1].split(',')) {
        const clean = sel.trim();
        if (clean.startsWith('.')) {
          Object.assign((classes[clean.slice(1)] ||= {}), props);
        }
      }
    }
  }
  return classes;
}

function parseGradients(svgText) {
  const grads = {};
  const gradRe = /<(?:linearGradient|radialGradient)\b([^>]*)>([\s\S]*?)<\/(?:linearGradient|radialGradient)>/gi;
  let gm;
  while ((gm = gradRe.exec(svgText)) !== null) {
    const attrs = parseAttributes(gm[1]);
    const stopMatch = gm[2].match(/stop-color\s*[:=]\s*["']?([#a-zA-Z0-9(),.\s]+)["';]/i);
    if (attrs.id && stopMatch) {
      grads[attrs.id] = stopMatch[1].trim().replace(/["';]/g, '');
    }
  }
  return grads;
}

function shapeToPathD(tag, attrs) {
  if (tag === 'path') return attrs.d || '';
  if (tag === 'polygon' || tag === 'polyline') {
    const nums = (attrs.points || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
    if (!nums || nums.length < 4) return '';
    const pts = [];
    for (let i = 0; i < nums.length - 1; i += 2) pts.push(`${nums[i]},${nums[i + 1]}`);
    return `M${pts.join('L')}${tag === 'polygon' ? 'Z' : ''}`;
  }
  if (tag === 'rect') {
    const x = Number(attrs.x || 0), y = Number(attrs.y || 0);
    const w = Number(attrs.width || 0), h = Number(attrs.height || 0);
    if (w <= 0 || h <= 0) return '';
    return `M${x},${y}H${x + w}V${y + h}H${x}Z`;
  }
  if (tag === 'circle' || tag === 'ellipse') {
    const cx = Number(attrs.cx || 0), cy = Number(attrs.cy || 0);
    const rx = tag === 'circle' ? Number(attrs.r || 0) : Number(attrs.rx || 0);
    const ry = tag === 'circle' ? rx : Number(attrs.ry || 0);
    if (rx <= 0 || ry <= 0) return '';
    return `M${cx - rx},${cy}a${rx},${ry} 0 1,0 ${rx * 2},0a${rx},${ry} 0 1,0 ${-rx * 2},0Z`;
  }
  return '';
}

/**
 * Parses a 2D SVG XML string into normalized `[0..4096]` layers and compiles a `VSG1` binary.
 *
 * @param {string} svgText
 * @param {object} [recipeRaw={}]
 * @param {object} [options={}]
 * @param {boolean} [options.autoInvertDark=false]
 * @param {Array<{x:number,y:number,phase?:number}>} [options.customFibers=[]]
 * @returns {{ vsgBytes: Uint8Array, compiled: object }}
 */
export function compileSvgToVsg(svgText, recipeRaw = {}, options = {}) {
  const recipe = normalizeSignRecipe(recipeRaw);
  const autoInvertDark = Boolean(options.autoInvertDark) && !recipe.bgBox;
  const classes = parseCssClasses(svgText);
  const gradients = parseGradients(svgText);

  const cleanXml = svgText
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(?:defs|clipPath|metadata|title|desc|style)\b[\s\S]*?<\/(?:defs|clipPath|metadata|title|desc|style)>/gi, '');

  const stack = [{ matrix: IDENTITY_2D, style: {}, variantMask: 0 }];
  const rawLayers = [];
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9:_-]*)([^>]*?)(\/?)>/g;
  let tm;

  while ((tm = tagRe.exec(cleanXml)) !== null) {
    const full = tm[0];
    const isClose = full.startsWith('</');
    const rawTag = tm[1].includes(':') ? tm[1].split(':').pop().toLowerCase() : tm[1].toLowerCase();
    const selfClosing = tm[3] === '/' || ['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'].includes(rawTag);

    if (isClose) {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const parent = stack[stack.length - 1];
    const attrs = parseAttributes(tm[2]);
    const matrix = attrs.transform
      ? multiplyMatrix2D(parent.matrix, parseSvgTransform(attrs.transform))
      : parent.matrix;

    const style = { ...parent.style };
    if (attrs.class) {
      for (const cls of attrs.class.split(/\s+/)) {
        if (classes[cls]) Object.assign(style, classes[cls]);
      }
    }
    for (const k of ['fill', 'stroke', 'stroke-width', 'fill-rule']) {
      if (attrs[k] !== undefined) style[k] = attrs[k];
    }
    if (attrs['data-group'] !== undefined) style['data-group'] = attrs['data-group'];
    if (attrs['data-variant'] !== undefined) style['data-variant'] = attrs['data-variant'];
    Object.assign(style, parseInlineStyle(attrs.style));

    const vName = (style['data-variant'] || '').toLowerCase();
    const variantMask = VARIANT_MASKS[vName] !== undefined ? VARIANT_MASKS[vName] : parent.variantMask;

    if (['path', 'polygon', 'polyline', 'rect', 'circle', 'ellipse'].includes(rawTag)) {
      const d = shapeToPathD(rawTag, attrs);
      if (d) {
        const fillCol = normalizeSvgColor(style.fill !== undefined ? style.fill : '#000000', gradients, autoInvertDark);
        const strokeCol = normalizeSvgColor(style.stroke || 'none', gradients, autoInvertDark);
        const strokeW = parseFloat(style['stroke-width'] || '0') * matrixAverageScale(matrix);
        const rule = style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
        const grp = style['data-group'] !== undefined
          ? (parseInt(style['data-group'], 10) & 3)
          : (rawLayers.length & 3);

        const rings = flattenSvgPath(d, matrix, 8);
        if (rings.length > 0) {
          if (fillCol) {
            rawLayers.push({ color: fillCol, strokeOnly: false, strokeWidth: 0, fillRule: rule, group: grp, variantMask, rings });
          }
          if (strokeCol && strokeW > 0) {
            rawLayers.push({ color: strokeCol, strokeOnly: true, strokeWidth: strokeW, fillRule: 'nonzero', group: grp, variantMask, rings });
          }
        }
      }
    }

    if (!selfClosing) {
      stack.push({ matrix, style, variantMask });
    }
  }

  if (rawLayers.length === 0) {
    throw new Error(`No drawable vector paths found in SVG for '${recipe.id}'`);
  }

  // Compute tight global bounding box across standard layers (`variantMask === 0` or `std`)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const ly of rawLayers) {
    if (ly.variantMask !== 0 && !(ly.variantMask & VARIANT_MASKS.std)) continue;
    const pad = ly.strokeOnly ? ly.strokeWidth * 0.6 : 0;
    for (const r of ly.rings) {
      for (const [x, y] of r.points) {
        if (x - pad < minX) minX = x - pad;
        if (y - pad < minY) minY = y - pad;
        if (x + pad > maxX) maxX = x + pad;
        if (y + pad > maxY) maxY = y + pad;
      }
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0; minY = 0; maxX = 100; maxY = 100;
  }

  const bw = Math.max(1e-3, maxX - minX);
  const bh = Math.max(1e-3, maxY - minY);
  const aspect = bw / bh;

  // Adaptive simplification loop so total vertices always fit strictly inside VSG_LIMITS.MAX_TOTAL_VERTICES!
  let epsNorm = 3.5; // out of 4096 (~0.085% geometric tolerance -> sub-pixel on 256x64!)
  let compiledLayers = [];

  for (let attempt = 0; attempt < 6; attempt++) {
    let vTotal = 0;
    compiledLayers = [];

    for (const ly of rawLayers) {
      const normRings = [];
      for (const r of ly.rings) {
        const mapped = r.points.map(([x, y]) => [
          ((x - minX) / bw) * VSG_COORD_MAX,
          ((y - minY) / bh) * VSG_COORD_MAX,
        ]);
        const simp = simplifyRing(mapped, r.closed, epsNorm);
        if (simp.length >= (r.closed ? 3 : 2)) {
          vTotal += simp.length;
          normRings.push({
            closed: r.closed,
            points: simp.map(([nx, ny]) => [Math.round(nx), Math.round(ny)]),
          });
        }
      }
      if (normRings.length > 0) {
        compiledLayers.push({
          color: ly.color,
          rgb: parseHexRgb(ly.color),
          fillRule: ly.fillRule,
          strokeOnly: ly.strokeOnly,
          strokeWidth: ly.strokeOnly ? (ly.strokeWidth / Math.max(bw, bh)) * VSG_COORD_MAX : 0,
          group: ly.group,
          variantMask: ly.variantMask,
          rings: normRings,
        });
      }
    }

    if (vTotal <= VSG_LIMITS.MAX_TOTAL_VERTICES - 100 && compiledLayers.length <= VSG_LIMITS.MAX_LAYERS) {
      break;
    }
    epsNorm *= 1.55;
  }

  // Merge adjacent same-color/same-rule layers if layer count exceeds MAX_LAYERS (e.g. multi-glyph SVGs)
  if (compiledLayers.length > VSG_LIMITS.MAX_LAYERS) {
    const merged = [];
    for (const ly of compiledLayers) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        prev.color === ly.color &&
        prev.fillRule === ly.fillRule &&
        prev.strokeOnly === ly.strokeOnly &&
        prev.variantMask === ly.variantMask
      ) {
        prev.rings.push(...ly.rings);
      } else {
        merged.push(ly);
      }
    }
    compiledLayers = merged.slice(0, VSG_LIMITS.MAX_LAYERS);
  }

  const compiled = {
    recipe,
    aspect,
    layers: compiledLayers,
    customFibers: Array.isArray(options.customFibers) ? options.customFibers : [],
  };
  const vsgBytes = encodeVsg(compiled);
  return { vsgBytes, compiled };
}
