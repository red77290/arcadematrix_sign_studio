#!/usr/bin/env node
/**
 * @file cli/build_catalog.mjs
 * @brief Zero-dependency Node.js CLI compiler & validator for `arcadematrix_sign_studio`.
 *
 * Scans `signs/<category>/<slug>/{logo.svg,recipe.json}`, compiles every sign using the exact
 * isomorphic `compileSvgToVsg` pipeline used in the Browser Studio, verifies round-trip `decodeVsg`
 * & ESP32 hardware budgets, and generates:
 *   - `_catalog/signs/<slug>.vsg`  (compact binary fetched by ESP32 / ESP32-S3 / RPi)
 *   - `_catalog/signs.tsv`         (ASCII-sorted manifest for O(log N) lookup & CRC version sync)
 *   - `_catalog/signs.json`        (rich metadata manifest for ArcadeMatrix WebUI & Sign Studio)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isValidSignSlug, VSG_LIMITS } from '../src/domain/sign_recipe.js';
import { decodeVsg } from '../src/domain/vsg_contract.js';
import { compileSvgToVsg } from '../src/svg/svg_compiler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SIGNS_SRC_DIR = path.join(ROOT_DIR, 'signs');
const CATALOG_DIR = path.join(ROOT_DIR, '_catalog');
const CATALOG_VSG_DIR = path.join(CATALOG_DIR, 'signs');

const checkOnly = process.argv.includes('--check');

function discoverSignSources() {
  if (!fs.existsSync(SIGNS_SRC_DIR)) return [];
  const entries = [];
  for (const cat of fs.readdirSync(SIGNS_SRC_DIR).sort()) {
    const catPath = path.join(SIGNS_SRC_DIR, cat);
    if (!fs.statSync(catPath).isDirectory()) continue;
    for (const slug of fs.readdirSync(catPath).sort()) {
      const signDir = path.join(catPath, slug);
      if (!fs.statSync(signDir).isDirectory()) continue;
      const svgFile = path.join(signDir, 'logo.svg');
      const recipeFile = path.join(signDir, 'recipe.json');
      if (fs.existsSync(svgFile) && fs.existsSync(recipeFile)) {
        entries.push({ cat, slug, svgFile, recipeFile });
      }
    }
  }
  return entries;
}

function main() {
  const sources = discoverSignSources();
  if (sources.length === 0) {
    console.error('ERROR: No sign sources discovered under signs/<category>/<slug>/');
    process.exit(1);
  }

  if (!checkOnly) {
    fs.mkdirSync(CATALOG_VSG_DIR, { recursive: true });
  }

  const seenSlugs = new Set();
  const catalogItems = [];
  let totalVsgBytes = 0;

  for (const src of sources) {
    if (!isValidSignSlug(src.slug)) {
      throw new Error(`Invalid sign slug '${src.slug}' in ${src.signDir}`);
    }
    if (seenSlugs.has(src.slug)) {
      throw new Error(`Duplicate sign slug '${src.slug}' across categories`);
    }
    seenSlugs.add(src.slug);

    const svgText = fs.readFileSync(src.svgFile, 'utf8');
    const recipeRaw = JSON.parse(fs.readFileSync(src.recipeFile, 'utf8'));
    recipeRaw.id = src.slug;
    recipeRaw.category = src.cat;

    const { vsgBytes, compiled } = compileSvgToVsg(svgText, recipeRaw);
    const decoded = decodeVsg(vsgBytes); // Mandatory CRC32 + structural round-trip verification!

    if (vsgBytes.byteLength > VSG_LIMITS.MAX_FILE_BYTES) {
      throw new Error(`${src.slug}.vsg (${vsgBytes.byteLength} B) exceeds ${VSG_LIMITS.MAX_FILE_BYTES} B`);
    }

    const vsgTarget = path.join(CATALOG_VSG_DIR, `${src.slug}.vsg`);
    if (checkOnly) {
      if (!fs.existsSync(vsgTarget)) {
        throw new Error(`Missing compiled catalog binary: _catalog/signs/${src.slug}.vsg`);
      }
      const onDisk = new Uint8Array(fs.readFileSync(vsgTarget));
      const diskDecoded = decodeVsg(onDisk);
      if (diskDecoded.crcHex !== decoded.crcHex || onDisk.byteLength !== vsgBytes.byteLength) {
        throw new Error(`Stale _catalog/signs/${src.slug}.vsg (run npm run build:catalog)`);
      }
    } else {
      fs.writeFileSync(vsgTarget, vsgBytes);
    }

    totalVsgBytes += vsgBytes.byteLength;
    catalogItems.push({
      id: src.slug,
      category: compiled.recipe.category,
      tab: compiled.recipe.tab,
      title: compiled.recipe.title,
      tech: compiled.recipe.tech,
      crc: decoded.crcHex,
      bytes: vsgBytes.byteLength,
      vertices: decoded.totalVertices,
      layers: decoded.layers.length,
      aspect: Number(decoded.aspect.toFixed(3)),
      fiberStyle: compiled.recipe.fiberStyle,
      wheelMode: compiled.recipe.wheelMode,
      default3d: compiled.recipe.default3d,
      chrome: compiled.recipe.chrome,
      hasLightbox: Boolean(compiled.recipe.bgBox),
      svgPath: `signs/${src.cat}/${src.slug}/logo.svg`,
      vsgPath: `_catalog/signs/${src.slug}.vsg`,
      tags: compiled.recipe.tags,
    });
  }

  // Sort strictly by ASCII `id` so `esp32dev` can binary-search `_catalog/signs.tsv` in O(log N) with 0 RAM!
  const sortedBySlug = [...catalogItems].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const tsvLines = sortedBySlug.map(
    it => `${it.id}\t${it.crc}\t${it.bytes}\t${it.category}\t${it.tab}`
  );
  const tsvText = tsvLines.join('\n') + '\n';

  const jsonPayload = {
    schemaVersion: 1,
    format: 'VSG1',
    count: sortedBySlug.length,
    totalBytes: totalVsgBytes,
    signs: catalogItems,
  };
  const jsonText = JSON.stringify(jsonPayload, null, 2) + '\n';

  const tsvPath = path.join(CATALOG_DIR, 'signs.tsv');
  const jsonPath = path.join(CATALOG_DIR, 'signs.json');

  if (checkOnly) {
    if (!fs.existsSync(tsvPath) || fs.readFileSync(tsvPath, 'utf8') !== tsvText) {
      throw new Error('_catalog/signs.tsv is out of sync (run npm run build:catalog)');
    }
    if (!fs.existsSync(jsonPath) || fs.readFileSync(jsonPath, 'utf8') !== jsonText) {
      throw new Error('_catalog/signs.json is out of sync (run npm run build:catalog)');
    }
    console.log(`Catalog check PASSED: ${sortedBySlug.length} signs (${(totalVsgBytes / 1024).toFixed(1)} KB total).`);
  } else {
    fs.writeFileSync(tsvPath, tsvText, 'utf8');
    fs.writeFileSync(jsonPath, jsonText, 'utf8');
    console.log(`Compiled ${sortedBySlug.length} signs into _catalog/ (${(totalVsgBytes / 1024).toFixed(1)} KB total VSG1).`);
  }
}

main();
