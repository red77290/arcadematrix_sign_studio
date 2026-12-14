/**
 * @file src/ui/catalog_panel.js
 * @brief Loads `_catalog/signs.json` and binary `_catalog/signs/<slug>.vsg` assets,
 *        manages category filters, live search, and 4-face Akihabara rooftop cube preloading.
 */

import { decodeVsg } from '../domain/vsg_contract.js';
import { getLang, t } from './i18n/index.js';
import {
  loadActiveVsgBytes,
  rebakeAll,
  setStatusMessage,
  studioState,
  subscribeState,
} from './state.js';

let activeCategory = 'all';
let searchQuery = '';

async function fetchVsgBinary(vsgPath) {
  if (studioState.vsgCache.has(vsgPath)) {
    return studioState.vsgCache.get(vsgPath);
  }
  const res = await fetch(`./${vsgPath}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${vsgPath}`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  studioState.vsgCache.set(vsgPath, bytes);
  return bytes;
}

export async function ensureCubeFacesLoaded() {
  if (!studioState.catalog.length) return;
  const currentItem = studioState.catalog.find(s => s.id === studioState.selectedCatalogId);
  const targetCat = activeCategory !== 'all' ? activeCategory : (currentItem?.category || 'all');
  const catPool = targetCat !== 'all'
    ? studioState.catalog.filter(s => s.category === targetCat)
    : studioState.catalog;
  const pool = catPool.length >= 4 ? catPool : studioState.catalog;
  const startIdx = Math.max(0, pool.findIndex(s => s.id === studioState.selectedCatalogId));

  const extraDecoded = [];
  for (let f = 1; f <= 3; f++) {
    const neighbor = pool[(startIdx + f) % pool.length];
    if (!neighbor) continue;
    const bytes = await fetchVsgBinary(neighbor.vsgPath);
    extraDecoded.push(decodeVsg(bytes));
  }
  studioState.cubeDecoded = extraDecoded;
  rebakeAll();
}

export async function selectCatalogSign(slug, applyDefault3d = false) {
  const item = studioState.catalog.find(s => s.id === slug);
  if (!item) return;
  studioState.selectedCatalogId = item.id;
  const bytes = await fetchVsgBinary(item.vsgPath);
  loadActiveVsgBytes(bytes, item, applyDefault3d);
  renderCatalogGrid();
  ensureCubeFacesLoaded().catch(() => {});
}

export function getFilteredCatalog() {
  const q = searchQuery.trim().toLowerCase();
  const lang = getLang();
  return studioState.catalog.filter(item => {
    if (activeCategory !== 'all' && item.category !== activeCategory) return false;
    if (!q) return true;
    const titleStr = (item.title?.[lang] || item.title?.en || '').toLowerCase();
    return (
      item.id.includes(q) ||
      item.tab.toLowerCase().includes(q) ||
      titleStr.includes(q) ||
      (item.tags || []).some(tg => tg.toLowerCase().includes(q))
    );
  });
}

export async function advanceCatalogCarousel() {
  const pool = getFilteredCatalog();
  const list = pool.length ? pool : studioState.catalog;
  if (!list.length) return;
  const idx = Math.max(0, list.findIndex(s => s.id === studioState.selectedCatalogId));
  const next = list[(idx + 1) % list.length];
  if (next) {
    await selectCatalogSign(next.id, false);
  }
}

export function renderCatalogGrid() {
  const grid = document.getElementById('catalog-grid');
  if (!grid) return;
  const filtered = getFilteredCatalog();

  grid.innerHTML = '';
  for (const item of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sign-chip${item.id === studioState.selectedCatalogId ? ' is-active' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', item.id === studioState.selectedCatalogId ? 'true' : 'false');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'sign-chip-name';
    nameSpan.textContent = item.tab;

    const metaSpan = document.createElement('span');
    metaSpan.className = 'sign-chip-meta';
    const kb = (item.bytes / 1024).toFixed(1);
    const fx = item.fiberStyle !== 'none'
      ? `✦ ${item.fiberStyle}`
      : (item.hasLightbox ? `▣ ${t('chip_box')}` : `⚡ ${t('chip_neon')}`);
    metaSpan.textContent = `${kb} KB • ${fx}`;

    btn.append(nameSpan, metaSpan);
    btn.addEventListener('click', () => {
      selectCatalogSign(item.id, false).catch(err => setStatusMessage(`Error: ${err.message}`));
    });
    grid.appendChild(btn);
  }
}

function updateCatalogBadge(count, totalBytes) {
  const badge = document.getElementById('catalog-badge');
  if (badge && count) {
    badge.textContent = `${count} ${t('badge_unit_signs')} • ${(totalBytes / 1024).toFixed(1)} KB VSG1`;
  }
}

export async function initCatalogPanel() {
  const pillsWrap = document.getElementById('category-pills');
  const searchInput = document.getElementById('catalog-search');
  let totalBytes = 0;

  if (pillsWrap) {
    pillsWrap.addEventListener('click', ev => {
      const btn = ev.target.closest('.cat-pill');
      if (!btn) return;
      activeCategory = btn.dataset.cat || 'all';
      for (const b of pillsWrap.querySelectorAll('.cat-pill')) {
        b.classList.toggle('is-active', b === btn);
      }
      renderCatalogGrid();
    });
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value || '';
      renderCatalogGrid();
    });
  }

  subscribeState(topic => {
    if (topic === 'lang') {
      updateCatalogBadge(studioState.catalog.length, totalBytes);
      renderCatalogGrid();
    }
  });

  const res = await fetch('./_catalog/signs.json');
  if (!res.ok) {
    throw new Error(`Failed to load ./_catalog/signs.json (HTTP ${res.status})`);
  }
  const manifest = await res.json();
  studioState.catalog = Array.isArray(manifest.signs) ? manifest.signs : [];
  totalBytes = Number(manifest.totalBytes || 0);
  updateCatalogBadge(studioState.catalog.length, totalBytes);

  renderCatalogGrid();

  const initialId = studioState.catalog.some(s => s.id === 'mikado_tokyo')
    ? 'mikado_tokyo'
    : (studioState.catalog[0]?.id || '');
  if (initialId) {
    await selectCatalogSign(initialId, false);
  }
  ensureCubeFacesLoaded().catch(() => {});
}
