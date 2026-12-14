/**
 * @file src/ui/svg_drop_importer.js
 * @brief Tab 1 of Creator Studio: Drag-and-drop 2D `.svg` or `.vsg` importer,
 *        catalog SVG remixer, material recipe editor, and live `compileSvgToVsg` previewer.
 */

import { compileSvgToVsg } from '../svg/svg_compiler.js';
import { t } from './i18n/index.js';
import { loadActiveVsgBytes, setStatusMessage, studioState } from './state.js';

const DEFAULT_STARTER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 96">
  <rect x="8" y="10" width="304" height="76" rx="14" fill="none" stroke="#00e5ff" stroke-width="5" data-group="0"/>
  <path fill="#ff2a6d" data-group="1" d="M42,68 L62,26 L82,68 L71,68 L67,58 L57,58 L53,68 Z M59,49 L65,49 L62,39 Z"/>
  <path fill="#ffe600" data-group="2" d="M96,68 L96,26 L124,26 L124,35 L107,35 L107,43 L121,43 L121,51 L107,51 L107,59 L125,59 L125,68 Z"/>
  <path fill="#00e5ff" data-group="3" d="M140,68 L140,26 L152,26 L169,51 L169,26 L180,26 L180,68 L169,68 L151,42 L151,68 Z"/>
  <circle cx="222" cy="47" r="20" fill="none" stroke="#ff9900" stroke-width="6" data-group="1"/>
  <polygon fill="#39ff14" data-group="2" points="262,67 278,27 294,67 278,56"/>
</svg>`;

export function readRecipeForm() {
  const slugRaw = (document.getElementById('inp-slug')?.value || 'custom_sign')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  const id = slugRaw.length >= 2 ? slugRaw : 'custom_sign';
  const category = document.getElementById('inp-category')?.value || 'publishers';
  const titleText = (document.getElementById('inp-title')?.value || id).trim();
  const fiberStyle = document.getElementById('inp-fiber-style')?.value || 'none';
  const neonColor = document.getElementById('inp-neon-color')?.value || '#00b4ff';
  const chrome = Boolean(document.getElementById('chk-chrome')?.checked);
  const hasBox = Boolean(document.getElementById('chk-has-box')?.checked);

  let bgBox = null;
  if (hasBox) {
    const fill = document.getElementById('inp-box-fill')?.value || '#e60012';
    const edge = document.getElementById('inp-box-edge')?.value || '#82000a';
    const border = document.getElementById('inp-box-border')?.value || '#ffffff';
    bgBox = { fill, edge, border, neonRim: border };
  }

  return {
    id,
    category,
    tab: titleText.slice(0, 26),
    title: { en: titleText, fr: titleText, es: titleText },
    tech: {
      en: 'Custom 2D SVG compiled live to VSG1 in Sign Studio',
      fr: 'SVG 2D personnalisé compilé en direct vers VSG1 dans Sign Studio',
      es: 'SVG 2D personalizado compilado en vivo a VSG1 en Sign Studio',
    },
    fiberStyle,
    wheelMode: studioState.wheelOverride !== 'auto' ? studioState.wheelOverride : 'rainbow',
    default3d: studioState.mode3d,
    neonColor,
    chrome,
    bgBox,
  };
}

export function populateEditorWithSvg(svgText, recipe = {}) {
  const area = document.getElementById('txt-svg-source');
  if (area) area.value = svgText;
  studioState.activeSvgText = svgText;

  if (recipe.id) document.getElementById('inp-slug').value = recipe.id;
  if (recipe.category) document.getElementById('inp-category').value = recipe.category;
  const titleStr = recipe.title?.en || recipe.tab || recipe.id;
  if (titleStr) document.getElementById('inp-title').value = titleStr;
  if (recipe.fiberStyle) document.getElementById('inp-fiber-style').value = recipe.fiberStyle;
  if (recipe.neonColor) document.getElementById('inp-neon-color').value = recipe.neonColor;
  if (recipe.chrome !== undefined) document.getElementById('chk-chrome').checked = Boolean(recipe.chrome);

  const hasBox = Boolean(recipe.bgBox);
  document.getElementById('chk-has-box').checked = hasBox;
  if (recipe.bgBox) {
    if (recipe.bgBox.fill) document.getElementById('inp-box-fill').value = recipe.bgBox.fill;
    if (recipe.bgBox.edge) document.getElementById('inp-box-edge').value = recipe.bgBox.edge;
    if (recipe.bgBox.border) document.getElementById('inp-box-border').value = recipe.bgBox.border;
  }
}

export function compileEditorSvgLive() {
  const svgText = document.getElementById('txt-svg-source')?.value || '';
  const autoInvertDark = Boolean(document.getElementById('chk-auto-invert')?.checked);
  const recipe = readRecipeForm();
  const existingCustomFibers = studioState.decodedVsg?.customFibers || [];

  const { vsgBytes } = compileSvgToVsg(svgText, recipe, {
    autoInvertDark,
    customFibers: existingCustomFibers,
  });

  studioState.activeSvgText = svgText;
  studioState.selectedCatalogId = '';
  loadActiveVsgBytes(vsgBytes, recipe, false);
  setStatusMessage(`${t('status_compiled')} (${vsgBytes.byteLength} B)`);
}

async function handleDroppedOrPickedFile(file) {
  if (!file) return;
  const lower = file.name.toLowerCase();
  const baseSlug = lower.replace(/\.(svg|vsg)$/, '').replace(/[^a-z0-9_-]/g, '_').slice(0, 44) || 'dropped_sign';

  if (lower.endsWith('.vsg')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    studioState.selectedCatalogId = '';
    loadActiveVsgBytes(bytes, {
      id: baseSlug,
      tab: baseSlug,
      title: { en: file.name, fr: file.name, es: file.name },
    }, true);
    setStatusMessage(`${t('status_vsg_loaded')} (${bytes.byteLength} B)`);
    return;
  }

  const text = await file.text();
  populateEditorWithSvg(text, {
    id: baseSlug,
    title: { en: baseSlug.toUpperCase().replace(/_/g, ' ') },
  });
  compileEditorSvgLive();
}

export function initSvgDropImporter() {
  const area = document.getElementById('txt-svg-source');
  if (area && !area.value) {
    area.value = DEFAULT_STARTER_SVG;
    studioState.activeSvgText = DEFAULT_STARTER_SVG;
  }

  const dropzone = document.getElementById('svg-dropzone');
  const fileInput = document.getElementById('file-svg-input');

  if (dropzone) {
    dropzone.addEventListener('dragover', ev => {
      ev.preventDefault();
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
    dropzone.addEventListener('drop', ev => {
      ev.preventDefault();
      dropzone.classList.remove('is-dragover');
      const f = ev.dataTransfer?.files?.[0];
      handleDroppedOrPickedFile(f).catch(err => setStatusMessage(`Error: ${err.message}`));
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      handleDroppedOrPickedFile(f).catch(err => setStatusMessage(`Error: ${err.message}`));
    });
  }

  document.getElementById('btn-compile-svg')?.addEventListener('click', () => {
    try {
      compileEditorSvgLive();
    } catch (err) {
      setStatusMessage(`SVG Compile Error: ${err.message}`);
    }
  });

  document.getElementById('btn-load-selected-svg')?.addEventListener('click', async () => {
    try {
      const svgPath = studioState.activeMeta?.svgPath;
      if (!svgPath) return;
      const recipePath = svgPath.replace(/logo\.svg$/, 'recipe.json');
      const [svgRes, recRes] = await Promise.all([
        fetch(`./${svgPath}`),
        fetch(`./${recipePath}`),
      ]);
      if (!svgRes.ok) throw new Error(`HTTP ${svgRes.status} loading ${svgPath}`);
      const svgText = await svgRes.text();
      const rec = recRes.ok ? await recRes.json() : studioState.decodedVsg?.recipe;
      populateEditorWithSvg(svgText, { ...rec, id: studioState.activeMeta.id, category: studioState.activeMeta.category });
      setStatusMessage(`${t('status_svg_loaded')} (${svgPath})`);
    } catch (err) {
      setStatusMessage(`Error: ${err.message}`);
    }
  });
}
