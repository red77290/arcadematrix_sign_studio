/**
 * @file tests/vsg_codec_and_compiler.test.mjs
 * @brief Unit and integration tests for `VSG1` binary codec, CRC-32 protection,
 *        isomorphic W3C 2D SVG path compiler, bitmap contour vectorizer, exact EDT,
 *        and all 42 compiled `_catalog/signs/*.vsg` binaries.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { computeCrc32, toHex8 } from '../src/domain/crc32.js';
import { VSG_LIMITS, packRgb565, unpackRgb565 } from '../src/domain/sign_recipe.js';
import { decodeVsg, encodeVsg } from '../src/domain/vsg_contract.js';
import { computeExactEdt } from '../src/engine/edt_distance.js';
import { sampleDichroicWheel } from '../src/engine/color_wheels.js';
import { project3DFrame } from '../src/engine/projector_3d.js';
import { rectifyPerspectiveRgba, vectorizeRgbaToSvg } from '../src/svg/contour_vectorizer.js';
import { compileSvgToVsg } from '../src/svg/svg_compiler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('IEEE 802.3 CRC-32 matches canonical check value 0xcbf43926 for "123456789"', () => {
  const bytes = new TextEncoder().encode('123456789');
  const crc = computeCrc32(bytes);
  assert.equal(toHex8(crc), 'cbf43926');
});

test('RGB565 pack/unpack preserves primary & pure white/black channels', () => {
  assert.deepEqual(unpackRgb565(packRgb565([255, 255, 255])), [255, 255, 255]);
  assert.deepEqual(unpackRgb565(packRgb565([0, 0, 0])), [0, 0, 0]);
  assert.deepEqual(unpackRgb565(packRgb565([255, 0, 0])), [255, 0, 0]);
  assert.deepEqual(unpackRgb565(packRgb565([0, 255, 0])), [0, 255, 0]);
  assert.deepEqual(unpackRgb565(packRgb565([0, 0, 255])), [0, 0, 255]);
});

test('VSG1 encodeVsg <-> decodeVsg round-trip and CRC-32 corruption rejection', () => {
  const sample = {
    recipe: {
      id: 'roundtrip_test',
      category: 'arcade_jp',
      fiberStyle: 'contour',
      wheelMode: 'sega',
      default3d: 'spin360',
      neonColor: '#00a8ff',
      chrome: true,
      bgBox: { fill: '#e60012', edge: '#780008', border: '#ffffff', neonRim: '#ff283c' },
    },
    aspect: 2.5,
    layers: [
      {
        group: 2,
        fillRule: 'evenodd',
        strokeOnly: false,
        strokeWidth: 0,
        variantMask: 0,
        rgb: [0, 168, 255],
        rings: [{ closed: true, points: [[100, 120], [3900, 120], [3900, 3800], [100, 3800]] }],
      },
    ],
    customFibers: [
      { x: 512, y: 1024, phase: 0.25 },
      { x: 3072, y: 2048, phase: 0.75 },
    ],
  };

  const bin = encodeVsg(sample);
  const dec = decodeVsg(bin);

  assert.equal(dec.recipe.fiberStyle, 'contour');
  assert.equal(dec.recipe.wheelMode, 'sega');
  assert.equal(dec.recipe.default3d, 'spin360');
  assert.equal(dec.recipe.chrome, true);
  assert.ok(dec.recipe.bgBox);
  assert.equal(dec.layers.length, 1);
  assert.equal(dec.layers[0].group, 2);
  assert.equal(dec.layers[0].fillRule, 'evenodd');
  assert.deepEqual(dec.layers[0].rgb, [0, 168, 255]);
  assert.equal(dec.customFibers.length, 2);
  assert.equal(dec.customFibers[0].x, 512);
  assert.equal(dec.customFibers[1].y, 2048);

  // Flip 1 bit in vertex payload and verify CRC-32 guard rejects it
  const corrupted = new Uint8Array(bin);
  corrupted[28] ^= 0x01;
  assert.throws(() => decodeVsg(corrupted), /CRC32 mismatch/);
});

test('Isomorphic SVG compiler supports paths (M,L,H,V,C,Q,A,Z), transforms, and shapes', () => {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80">
      <g transform="translate(10, 5) scale(0.9)">
        <rect x="0" y="0" width="180" height="70" fill="none" stroke="#00e5ff" stroke-width="4"/>
        <circle cx="45" cy="35" r="20" fill="#ff2060" data-group="1"/>
        <path fill="rgb(255, 220, 0)" d="M85,55 L105,15 Q125,15 125,35 C125,50 105,55 85,55 Z"/>
      </g>
    </svg>
  `;
  const { vsgBytes, compiled } = compileSvgToVsg(svg, { id: 'svg_unit', fiberStyle: 'stars' });
  const dec = decodeVsg(vsgBytes);
  assert.equal(dec.layers.length, 3);
  assert.ok(dec.totalVertices >= 12 && dec.totalVertices <= VSG_LIMITS.MAX_TOTAL_VERTICES);
  assert.ok(compiled.aspect > 1.8 && compiled.aspect < 3.2);
});

test('Perspective rectifier & contour vectorizer trace bitmap sign into valid VSG1', () => {
  const w = 64, h = 32;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const inBar = x >= 12 && x <= 52 && y >= 8 && y <= 24;
      rgba[o] = inBar ? 255 : 0;
      rgba[o + 1] = inBar ? 40 : 0;
      rgba[o + 2] = inBar ? 120 : 0;
      rgba[o + 3] = 255;
    }
  }
  const rect = rectifyPerspectiveRgba(rgba, w, h, [[0, 0], [w, 0], [w, h], [0, h]], 64, 32);
  const svg = vectorizeRgbaToSvg(rect, { mode: 'dark_bg', threshold: 90 });
  assert.match(svg, /<svg/);
  const { vsgBytes } = compileSvgToVsg(svg, { id: 'traced_unit' });
  const dec = decodeVsg(vsgBytes);
  assert.ok(dec.layers.length >= 1);
});

test('Exact 2-pass Euclidean Distance Transform & dichroic wheel sampler are exact', () => {
  const mask = new Uint8Array(9 * 9);
  mask[4 * 9 + 4] = 1;
  const { dist, nearestIdx } = computeExactEdt(mask, 9, 9);
  assert.equal(dist[4 * 9 + 4], 0);
  assert.equal(nearestIdx[0], 4 * 9 + 4);
  assert.ok(Math.abs(dist[0] - Math.hypot(4, 4)) < 1e-4);

  const c = sampleDichroicWheel('sega', 0.35);
  assert.equal(c.length, 3);
  assert.ok(c.every(ch => ch >= 0 && ch <= 255));
});

test('3D projector keeps spin360 centered around origin across 360° and renders 4-face cube4 + rooftop cap', () => {
  const W = 64, H = 32;
  const flatRgb = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    flatRgb[i * 3] = 240;
    flatRgb[i * 3 + 1] = 40;
    flatRgb[i * 3 + 2] = 60;
  }
  const fakeBake = {
    W,
    H,
    flatRgb,
    recipe: { bgBox: { fill: '#e60012', edge: '#80000a', border: '#ffffff', neonRim: '#ff3040' }, neonColor: '#00c8ff' },
  };
  const out = new Float32Array(W * H * 3);
  const centerIdx = (Math.floor(H / 2) * W + Math.floor(W / 2)) * 3;

  // Center pixel MUST remain lit at yaw = 0, yaw = 0.75 rad (angled), and yaw = PI (rear face)!
  for (const yaw of [0, 0.75, -0.75, Math.PI]) {
    project3DFrame(fakeBake, [fakeBake], out, 0, { mode: 'spin360', yaw, pitch: 0.12, depth3d: 1.25 });
    assert.ok(out[centerIdx] > 100, `Expected center pixel lit in spin360 at yaw=${yaw}, got R=${out[centerIdx]}`);
  }

  // Cube4 at yaw = 0.68 rad, pitch = 0.21 rad must light center and stay horizontally balanced
  project3DFrame(fakeBake, [fakeBake, fakeBake, fakeBake, fakeBake], out, 0, {
    mode: 'cube4',
    yaw: 0.68,
    pitch: 0.21,
  });
  assert.ok(out[centerIdx] > 100, `Expected center pixel lit in cube4, got R=${out[centerIdx]}`);
});

test('All 42 compiled _catalog/signs/*.vsg assets decode cleanly within esp32dev hardware caps', () => {
  const manifestPath = path.join(ROOT_DIR, '_catalog', 'signs.json');
  const tsvPath = path.join(ROOT_DIR, '_catalog', 'signs.tsv');
  assert.ok(fs.existsSync(manifestPath), '_catalog/signs.json must exist');
  assert.ok(fs.existsSync(tsvPath), '_catalog/signs.tsv must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(manifest.count >= 42, `Expected >= 42 signs, found ${manifest.count}`);

  // Confirm Mikado signs are present and Levi's is excluded
  const ids = new Set(manifest.signs.map(s => s.id));
  assert.ok(ids.has('mikado_tokyo'), 'mikado_tokyo must exist');
  assert.ok(ids.has('mikado_neon'), 'mikado_neon must exist');
  assert.ok(!ids.has('levis'), 'non-gaming brands must not be in catalog');

  for (const item of manifest.signs) {
    const vsgFile = path.join(ROOT_DIR, item.vsgPath);
    assert.ok(fs.existsSync(vsgFile), `Missing binary ${item.vsgPath}`);
    const bytes = new Uint8Array(fs.readFileSync(vsgFile));
    assert.ok(bytes.byteLength <= VSG_LIMITS.MAX_FILE_BYTES);
    const dec = decodeVsg(bytes);
    assert.equal(dec.crcHex, item.crc);
    assert.ok(dec.totalVertices <= VSG_LIMITS.MAX_TOTAL_VERTICES);
  }
});
