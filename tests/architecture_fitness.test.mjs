/**
 * @file tests/architecture_fitness.test.mjs
 * @brief Architectural fitness, anti-God-file, CSS/HTML hygiene, zero-AI-pollution,
 *        and 100% trilingual (`EN` / `FR` / `ES`) parity test suite.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { EN_MESSAGES } from '../src/ui/i18n/en.js';
import { ES_MESSAGES } from '../src/ui/i18n/es.js';
import { FR_MESSAGES } from '../src/ui/i18n/fr.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function walkFiles(dir, extFilter = null) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      out.push(...walkFiles(full, extFilter));
    } else if (!extFilter || extFilter.some(ext => ent.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

test('Anti-God-file line budget: every src/**/*.js <= 420 lines and cli/**/*.mjs <= 250 lines', () => {
  for (const file of walkFiles(path.join(ROOT_DIR, 'src'), ['.js'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    const rel = path.relative(ROOT_DIR, file);
    assert.ok(lines <= 420, `${rel} has ${lines} lines (cap is 420)`);
  }
  for (const file of walkFiles(path.join(ROOT_DIR, 'cli'), ['.mjs'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length;
    const rel = path.relative(ROOT_DIR, file);
    assert.ok(lines <= 250, `${rel} has ${lines} lines (cap is 250)`);
  }
});

test('Isomorphic & Hexagonal isolation: src/domain/ and src/svg/ have zero Node or DOM dependencies', () => {
  const pureDirs = [path.join(ROOT_DIR, 'src', 'domain'), path.join(ROOT_DIR, 'src', 'svg')];
  for (const dir of pureDirs) {
    for (const file of walkFiles(dir, ['.js'])) {
      const rawCode = fs.readFileSync(file, 'utf8');
      const code = rawCode.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      const rel = path.relative(ROOT_DIR, file);
      assert.doesNotMatch(code, /from\s+['"]node:/, `${rel} must not import node:*`);
      assert.doesNotMatch(code, /from\s+['"]\.\.\/ui\//, `${rel} must not import src/ui/*`);
      assert.doesNotMatch(code, /from\s+['"]\.\.\/engine\//, `${rel} must not import src/engine/*`);
      assert.doesNotMatch(code, /\b(?:document|window|localStorage)\b/, `${rel} must not use Browser globals`);
    }
  }
});

test('HTML & CSS hygiene: zero inline <style>/<script>/on*, .table-wrap around <table>, @media only in responsive.css, .nojekyll exists', () => {
  assert.ok(fs.existsSync(path.join(ROOT_DIR, '.nojekyll')), '.nojekyll is mandatory for GitHub Pages _catalog/');

  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<style\b/i, 'index.html must not contain inline <style>');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'index.html must not contain inline on*= event handlers');

  const scriptTags = [...html.matchAll(/<script\b([^>]*)>/gi)];
  assert.ok(scriptTags.length >= 1, 'index.html must load ES module entry');
  for (const m of scriptTags) {
    assert.match(m[1], /\bsrc\s*=/i, 'Every <script> in index.html must use external src=');
  }

  if (/<table\b/i.test(html)) {
    assert.match(html, /class="table-wrap"[\s\S]*?<table\b/i, 'Every <table> must be wrapped in .table-wrap');
  }

  for (const cssFile of walkFiles(path.join(ROOT_DIR, 'css'), ['.css'])) {
    const base = path.basename(cssFile);
    const css = fs.readFileSync(cssFile, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (base !== 'responsive.css') {
      assert.doesNotMatch(css, /@media\b/i, `${base} must not contain @media queries (use css/responsive.css)`);
    } else {
      assert.match(css, /@media\b/i, 'css/responsive.css must define responsive @media rules');
    }
  }
});

test('100% Trilingual i18n parity (EN == FR == ES), DOM key coverage, neutral EN fallback, and 42 trilingual sign recipes', () => {
  const enKeys = Object.keys(EN_MESSAGES).sort();
  const frKeys = Object.keys(FR_MESSAGES).sort();
  const esKeys = Object.keys(ES_MESSAGES).sort();

  assert.deepEqual(frKeys, enKeys, 'FR_MESSAGES keys must match EN_MESSAGES 100%');
  assert.deepEqual(esKeys, enKeys, 'ES_MESSAGES keys must match EN_MESSAGES 100%');

  for (const k of enKeys) {
    assert.ok(EN_MESSAGES[k].trim().length > 0, `Empty EN value for ${k}`);
    assert.ok(FR_MESSAGES[k].trim().length > 0, `Empty FR value for ${k}`);
    assert.ok(ES_MESSAGES[k].trim().length > 0, `Empty ES value for ${k}`);
  }

  // Every data-i18n and data-i18n-placeholder in index.html must exist in EN/FR/ES
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-placeholder)?="([^"]+)"/g)) {
    const key = m[1];
    assert.ok(key in EN_MESSAGES, `index.html references missing i18n key '${key}'`);
  }

  // Fallback language in src/ui/i18n/index.js must be neutral 'en' (never hardcoded 'fr')
  const i18nIndex = fs.readFileSync(path.join(ROOT_DIR, 'src', 'ui', 'i18n', 'index.js'), 'utf8');
  assert.doesNotMatch(i18nIndex, /\?\s*nav\s*:\s*['"]fr['"]/, 'Fallback language must not be hardcoded to fr');

  // Every recipe.json in signs/** must define non-empty en, fr, es titles and tech notes
  const recipes = walkFiles(path.join(ROOT_DIR, 'signs'), ['recipe.json']);
  assert.ok(recipes.length >= 42);
  for (const rf of recipes) {
    const rec = JSON.parse(fs.readFileSync(rf, 'utf8'));
    for (const lang of ['en', 'fr', 'es']) {
      assert.ok(rec.title?.[lang]?.trim(), `Missing title.${lang} in ${path.relative(ROOT_DIR, rf)}`);
      assert.ok(rec.tech?.[lang]?.trim(), `Missing tech.${lang} in ${path.relative(ROOT_DIR, rf)}`);
    }
  }
});

test('100% Trilingual documentation parity (EN / FR / ES) & zero AI agent pollution', () => {
  const requiredTriplets = [
    ['README.md', 'README_FR.md', 'README_ES.md'],
    ['CONTRIBUTING.md', 'CONTRIBUTING_FR.md', 'CONTRIBUTING_ES.md'],
    ['docs/ARCHITECTURE.md', 'docs/ARCHITECTURE_FR.md', 'docs/ARCHITECTURE_ES.md'],
    ['docs/VSG_BINARY_CONTRACT.md', 'docs/VSG_BINARY_CONTRACT_FR.md', 'docs/VSG_BINARY_CONTRACT_ES.md'],
  ];

  for (const triplet of requiredTriplets) {
    for (const rel of triplet) {
      assert.ok(fs.existsSync(path.join(ROOT_DIR, rel)), `Missing required trilingual doc: ${rel}`);
    }
  }

  const forbiddenAiPaths = ['AGENTS.md', 'GEMINI.md', 'CLAUDE.md', '.agents', '.gemini'];
  for (const bad of forbiddenAiPaths) {
    assert.ok(!fs.existsSync(path.join(ROOT_DIR, bad)), `Forbidden AI artifact in repository: ${bad}`);
  }
});
