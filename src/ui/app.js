/**
 * @file src/ui/app.js
 * @brief Main ES Module entry point for ArcadeMatrix Sign Studio.
 *        Coordinates topbar i18n, 60 FPS HUB75 LED simulation loop, 3D pointer orbit,
 *        and Creator Studio tabs.
 */

import { Hub75Blitter } from '../engine/hub75_blitter.js';
import { project3DFrame } from '../engine/projector_3d.js';
import { ensureCubeFacesLoaded, initCatalogPanel } from './catalog_panel.js';
import { initExporterAndDeviceSync } from './exporter_and_device_sync.js';
import {
  applyFiberBrushAtLogicalPixel,
  initFiberAndLayerEditor,
  updateBrushButtonLabel,
} from './fiber_and_layer_editor.js';
import { applyDomTranslations, getLang, setLang, t } from './i18n/index.js';
import { initPhotoVectorizer } from './photo_vectorizer_modal.js';
import {
  notifyState,
  rebakeAll,
  setStatusMessage,
  studioState,
  subscribeState,
} from './state.js';
import { initSvgDropImporter } from './svg_drop_importer.js';

function syncSignHeaderMeta() {
  const lang = getLang();
  const titleEl = document.getElementById('active-sign-title');
  const techEl = document.getElementById('active-sign-tech');
  const sel3d = document.getElementById('sel-mode3d');

  if (titleEl) {
    titleEl.textContent = studioState.activeMeta?.title?.[lang]
      || studioState.activeMeta?.title?.en
      || studioState.activeMeta?.tab
      || '';
  }
  if (techEl) {
    techEl.textContent = studioState.activeMeta?.tech?.[lang]
      || studioState.activeMeta?.tech?.en
      || '';
  }
  if (sel3d && sel3d.value !== studioState.mode3d) {
    sel3d.value = studioState.mode3d;
  }
}

function wireTopControls(blitter) {
  const updateLangBtns = () => {
    const active = getLang();
    for (const btn of document.querySelectorAll('.lang-btn')) {
      btn.classList.toggle('is-active', btn.dataset.lang === active);
    }
  };

  for (const btn of document.querySelectorAll('.lang-btn')) {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.lang || 'en');
      updateLangBtns();
      syncSignHeaderMeta();
      const mBtn = document.getElementById('btn-led-mask');
      if (mBtn) mBtn.textContent = t(studioState.physicalMask ? 'btn_led_mask_on' : 'btn_led_mask_off');
      updateBrushButtonLabel();
      notifyState('lang');
    });
  }
  updateLangBtns();

  document.getElementById('sel-resolution')?.addEventListener('change', ev => {
    const [w, h] = String(ev.target.value || '128x64').split('x').map(Number);
    studioState.W = w || 128;
    studioState.H = h || 64;
    blitter.resize(studioState.W, studioState.H);
    rebakeAll();
  });

  document.getElementById('sel-mode3d')?.addEventListener('change', ev => {
    studioState.mode3d = ev.target.value || '2d';
    studioState.useManualAngle = false;
    studioState.manualYaw = 0;
    studioState.manualPitch = 0;
    if (studioState.mode3d === 'cube4') {
      ensureCubeFacesLoaded().catch(() => {});
    }
  });

  document.getElementById('btn-ignite')?.addEventListener('click', () => {
    studioState.ignitionStartMs = performance.now();
  });

  const maskBtn = document.getElementById('btn-led-mask');
  maskBtn?.addEventListener('click', () => {
    studioState.physicalMask = !studioState.physicalMask;
    maskBtn.classList.toggle('is-active', studioState.physicalMask);
    maskBtn.textContent = t(studioState.physicalMask ? 'btn_led_mask_on' : 'btn_led_mask_off');
  });

  document.getElementById('btn-fiber-brush')?.addEventListener('click', () => {
    const cycle = { off: 'add', add: 'erase', erase: 'off' };
    studioState.brushMode = cycle[studioState.brushMode] || 'off';
    updateBrushButtonLabel();
  });

  for (const chip of document.querySelectorAll('.chip-toggle')) {
    chip.addEventListener('click', () => {
      const k = chip.dataset.layer;
      if (!k || !(k in studioState.layerFlags)) return;
      studioState.layerFlags[k] = !studioState.layerFlags[k];
      chip.classList.toggle('is-on', studioState.layerFlags[k]);
    });
  }

  document.getElementById('rng-neon')?.addEventListener('input', ev => {
    studioState.neonGlow = Number(ev.target.value);
  });
  document.getElementById('rng-fiber')?.addEventListener('input', ev => {
    studioState.fiberSpeed = Number(ev.target.value);
  });
  document.getElementById('rng-speed3d')?.addEventListener('input', ev => {
    studioState.speed3d = Number(ev.target.value);
  });
  document.getElementById('sel-wheel-override')?.addEventListener('change', ev => {
    studioState.wheelOverride = ev.target.value || 'auto';
  });

  for (const tabBtn of document.querySelectorAll('.studio-tab')) {
    tabBtn.addEventListener('click', () => {
      const targetId = tabBtn.dataset.tab;
      for (const b of document.querySelectorAll('.studio-tab')) {
        b.classList.toggle('is-active', b === tabBtn);
      }
      for (const pane of document.querySelectorAll('.tab-pane')) {
        pane.classList.toggle('is-active', pane.id === targetId);
      }
    });
  }
}

function wireCanvasInteractions(canvas, blitter) {
  let lastX = 0, lastY = 0;
  let paintingFibers = false;

  canvas.addEventListener('pointerdown', ev => {
    canvas.setPointerCapture(ev.pointerId);
    if (studioState.brushMode !== 'off') {
      paintingFibers = true;
      const { px, py } = blitter.clientToLogicalPixel(ev.clientX, ev.clientY);
      applyFiberBrushAtLogicalPixel(px, py);
      return;
    }
    if (studioState.mode3d === '2d') {
      studioState.mode3d = 'spin360';
      const sel = document.getElementById('sel-mode3d');
      if (sel) sel.value = 'spin360';
    }
    studioState.isDragging3d = true;
    studioState.useManualAngle = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
  });

  canvas.addEventListener('pointermove', ev => {
    if (paintingFibers && studioState.brushMode !== 'off') {
      const { px, py } = blitter.clientToLogicalPixel(ev.clientX, ev.clientY);
      applyFiberBrushAtLogicalPixel(px, py);
      return;
    }
    if (!studioState.isDragging3d) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    studioState.manualYaw += dx * 0.014;
    studioState.manualPitch = Math.max(-0.75, Math.min(0.75, studioState.manualPitch + dy * 0.012));
  });

  const endDrag = () => {
    paintingFibers = false;
    studioState.isDragging3d = false;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('dblclick', () => {
    studioState.useManualAngle = false;
    studioState.manualYaw = 0;
    studioState.manualPitch = 0;
  });
}

async function bootstrap() {
  applyDomTranslations();
  const canvas = document.getElementById('hub75-canvas');
  const blitter = new Hub75Blitter(canvas);
  blitter.resize(studioState.W, studioState.H);

  subscribeState(topic => {
    if (topic === 'sign') syncSignHeaderMeta();
  });

  wireTopControls(blitter);
  wireCanvasInteractions(canvas, blitter);
  initSvgDropImporter();
  initPhotoVectorizer();
  initFiberAndLayerEditor();
  initExporterAndDeviceSync();

  try {
    await initCatalogPanel();
    const q = new URLSearchParams(window.location.search);
    const qRes = q.get('res');
    if (qRes && /^\d+x\d+$/.test(qRes)) {
      const [rw, rh] = qRes.split('x').map(Number);
      studioState.W = rw;
      studioState.H = rh;
      const selR = document.getElementById('sel-resolution');
      if (selR) selR.value = qRes;
      blitter.resize(rw, rh);
      rebakeAll();
    }
    const qSign = q.get('sign');
    if (qSign && studioState.catalog.some(s => s.id === qSign)) {
      const { selectCatalogSign } = await import('./catalog_panel.js');
      await selectCatalogSign(qSign, false);
    }
    const qMode = q.get('mode3d');
    if (qMode && ['2d', 'spin360', 'gimbal', 'cube4'].includes(qMode)) {
      studioState.mode3d = qMode;
      const sel = document.getElementById('sel-mode3d');
      if (sel) sel.value = qMode;
      if (qMode === 'cube4') await ensureCubeFacesLoaded();
    }
    if (q.has('yaw') || q.has('pitch')) {
      studioState.useManualAngle = true;
      studioState.manualYaw = Number(q.get('yaw') || 0);
      studioState.manualPitch = Number(q.get('pitch') || 0);
      studioState.ignitionStartMs = -5000;
    }
  } catch (err) {
    setStatusMessage(`Catalog load error: ${err.message}`);
  }

  let frames = 0;
  let fpsLastMs = performance.now();
  const fpsEl = document.getElementById('fps-badge');

  function frameLoop(nowMs) {
    const nowSec = nowMs * 0.001;
    const { activeBake, cubeBakes, layerFlags, mode3d } = studioState;

    if (activeBake) {
      const shaderParams = {
        ignitionStartMs: studioState.ignitionStartMs,
        neonGlow: studioState.neonGlow,
        fiberSpeed: studioState.fiberSpeed,
        wheelOverride: studioState.wheelOverride,
      };

      let yaw = 0;
      let pitch = 0;
      if (studioState.useManualAngle || studioState.isDragging3d) {
        yaw = studioState.manualYaw;
        pitch = studioState.manualPitch;
      } else if (mode3d === 'spin360') {
        yaw = nowSec * 1.05 * studioState.speed3d;
        pitch = Math.sin(nowSec * 0.7 * studioState.speed3d) * 0.13;
      } else if (mode3d === 'gimbal') {
        yaw = Math.sin(nowSec * 1.25 * studioState.speed3d) * 0.58;
        pitch = Math.cos(nowSec * 0.88 * studioState.speed3d) * 0.27;
      } else if (mode3d === 'cube4') {
        yaw = nowSec * 0.78 * studioState.speed3d;
        pitch = -0.22;
      }

      project3DFrame(activeBake, cubeBakes, studioState.projectedRgb, nowSec, {
        mode: mode3d,
        yaw,
        pitch,
        useManualAngle: studioState.useManualAngle,
        depth3d: 1.25,
        nowMs,
        layerFlags,
        shaderParams,
      });

      blitter.blit(studioState.projectedRgb, studioState.physicalMask);
    }

    frames++;
    if (nowMs - fpsLastMs >= 650) {
      const fps = Math.round((frames * 1000) / (nowMs - fpsLastMs));
      if (fpsEl) fpsEl.textContent = `${fps} FPS`;
      frames = 0;
      fpsLastMs = nowMs;
    }

    requestAnimationFrame(frameLoop);
  }

  requestAnimationFrame(frameLoop);
}

bootstrap();
