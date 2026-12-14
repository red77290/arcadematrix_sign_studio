/**
 * @file src/ui/fiber_and_layer_editor.js
 * @brief Tab 3 of Creator Studio: Per-layer RGB888 recoloring, magnetic ballast circuit
 *        assignment (`G0..G3`), and interactive HUB75 Fiber-Optic Brush / Eraser.
 */

import { VSG_LIMITS, parseHexRgb } from '../domain/sign_recipe.js';
import { pixelToVsgCoord } from '../engine/vsg_rasterizer.js';
import { t } from './i18n/index.js';
import {
  mutateDecodedVsgAndReencode,
  setStatusMessage,
  studioState,
  subscribeState,
} from './state.js';

export function renderLayerTable() {
  const tbody = document.getElementById('layer-table-body');
  const countEl = document.getElementById('custom-fiber-count');
  const decoded = studioState.decodedVsg;
  if (!decoded) return;

  if (countEl) {
    countEl.textContent = `${decoded.customFibers.length} / ${VSG_LIMITS.MAX_CUSTOM_FIBERS}`;
  }
  if (!tbody) return;

  tbody.innerHTML = '';
  decoded.layers.forEach((ly, idx) => {
    const tr = document.createElement('tr');

    const tdIdx = document.createElement('td');
    tdIdx.textContent = `#${idx + 1}${ly.strokeOnly ? ` (${t('lbl_stroke_tag')})` : ''}`;

    const tdColor = document.createElement('td');
    const colInput = document.createElement('input');
    colInput.type = 'color';
    colInput.value = ly.color;
    colInput.addEventListener('input', () => {
      const hex = colInput.value;
      mutateDecodedVsgAndReencode(draft => {
        draft.layers[idx].color = hex;
        draft.layers[idx].rgb = parseHexRgb(hex);
      });
    });
    tdColor.appendChild(colInput);

    const tdGroup = document.createElement('td');
    const grpSel = document.createElement('select');
    for (let g = 0; g < 4; g++) {
      const opt = document.createElement('option');
      opt.value = String(g);
      opt.textContent = `G${g}`;
      if (g === ly.group) opt.selected = true;
      grpSel.appendChild(opt);
    }
    grpSel.addEventListener('change', () => {
      const g = Number(grpSel.value) & 3;
      mutateDecodedVsgAndReencode(draft => {
        draft.layers[idx].group = g;
      });
    });
    tdGroup.appendChild(grpSel);

    const tdVerts = document.createElement('td');
    const vCount = ly.rings.reduce((acc, r) => acc + r.points.length, 0);
    tdVerts.textContent = `${ly.rings.length}r / ${vCount}v`;

    tr.append(tdIdx, tdColor, tdGroup, tdVerts);
    tbody.appendChild(tr);
  });
}

export function applyFiberBrushAtLogicalPixel(px, py) {
  if (studioState.brushMode === 'off' || !studioState.activeBake || !studioState.decodedVsg) {
    return;
  }
  if (studioState.mode3d !== '2d') {
    studioState.mode3d = '2d';
    const sel = document.getElementById('sel-mode3d');
    if (sel) sel.value = '2d';
  }

  const { x: vx, y: vy } = pixelToVsgCoord(px, py, studioState.activeBake.box);

  if (studioState.brushMode === 'add') {
    mutateDecodedVsgAndReencode(draft => {
      if (draft.customFibers.length >= VSG_LIMITS.MAX_CUSTOM_FIBERS) return;
      const tooClose = draft.customFibers.some(fp => Math.hypot(fp.x - vx, fp.y - vy) < 68);
      if (!tooClose) {
        draft.customFibers.push({
          x: vx,
          y: vy,
          phase: ((draft.customFibers.length * 0.137) % 1),
        });
      }
    });
    studioState.layerFlags.fiber = true;
  } else if (studioState.brushMode === 'erase') {
    mutateDecodedVsgAndReencode(draft => {
      draft.customFibers = draft.customFibers.filter(fp => Math.hypot(fp.x - vx, fp.y - vy) > 155);
    });
  }
}

export function updateBrushButtonLabel() {
  const btn = document.getElementById('btn-fiber-brush');
  const canvas = document.getElementById('hub75-canvas');
  if (!btn) return;
  const key = studioState.brushMode === 'add'
    ? 'btn_brush_add'
    : studioState.brushMode === 'erase'
      ? 'btn_brush_erase'
      : 'btn_brush_off';
  btn.textContent = t(key);
  btn.classList.toggle('is-active', studioState.brushMode !== 'off');
  if (canvas) {
    canvas.classList.toggle('is-brush-mode', studioState.brushMode !== 'off');
  }
}

export function initFiberAndLayerEditor() {
  subscribeState(topic => {
    if (topic === 'sign' || topic === 'lang') renderLayerTable();
    if (topic === 'lang') updateBrushButtonLabel();
  });

  document.getElementById('btn-clear-fibers')?.addEventListener('click', () => {
    mutateDecodedVsgAndReencode(draft => {
      draft.customFibers = [];
    });
    setStatusMessage(t('status_fibers_cleared'));
  });

  renderLayerTable();
}
