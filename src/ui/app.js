/**
 * @file src/ui/app.js
 * @brief Main ES Module entry point for ArcadeMatrix Sign Studio.
 *        Coordinates topbar i18n, immortal 60 FPS HUB75 LED simulation loop,
 *        resilient 3D pointer orbit, and Creator Studio tabs.
 */

import { Hub75Blitter } from '../engine/hub75_blitter.js';
import { project3DFrame } from '../engine/projector_3d.js';
import { ensureCubeFacesLoaded, initCatalogPanel, selectCatalogSign } from './catalog_panel.js';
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
  setMode3d,
  setStatusMessage,
  studioState,
  subscribeState,
  syncMode3dButtonsDom,
} from './state.js';
import { initSvgDropImporter } from './svg_drop_importer.js';

function syncSignHeaderMeta() {
  const lang = getLang();
  const titleEl = document.getElementById('active-sign-title');
  const techEl = document.getElementById('active-sign-tech');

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
  syncMode3dButtonsDom();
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

  document.getElementById('mode3d-group')?.addEventListener('click', ev => {
    const btn = ev.target.closest('.mode3d-btn');
    if (!btn) return;
    const nextMode = btn.dataset.mode3d || '2d';
    setMode3d(nextMode);
    if (nextMode === 'cube4') {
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
  let downX = 0, downY = 0;
  let lastX = 0, lastY = 0;
  let pointerArmed = false;
  let paintingFibers = false;

  const endDrag = () => {
    pointerArmed = false;
    paintingFibers = false;
    studioState.isDragging3d = false;
    studioState.activePointerId = null;
  };

  canvas.addEventListener('pointerdown', ev => {
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic/non-capturable pointer events
    }

    if (studioState.brushMode !== 'off') {
      paintingFibers = true;
      const { px, py } = blitter.clientToLogicalPixel(ev.clientX, ev.clientY);
      applyFiberBrushAtLogicalPixel(px, py);
      return;
    }

    pointerArmed = true;
    studioState.activePointerId = ev.pointerId;
    downX = ev.clientX;
    downY = ev.clientY;
    lastX = ev.clientX;
    lastY = ev.clientY;
  });

  canvas.addEventListener('pointermove', ev => {
    if (ev.pointerType === 'mouse' && ev.buttons === 0) {
      if (pointerArmed || studioState.isDragging3d || paintingFibers) endDrag();
      return;
    }

    if (paintingFibers && studioState.brushMode !== 'off') {
      const { px, py } = blitter.clientToLogicalPixel(ev.clientX, ev.clientY);
      applyFiberBrushAtLogicalPixel(px, py);
      return;
    }

    if (!pointerArmed) return;
    if (studioState.activePointerId !== null && ev.pointerId !== studioState.activePointerId) {
      return;
    }

    if (!studioState.isDragging3d) {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) < 4) return;
      if (studioState.mode3d === '2d') {
        setMode3d('spin360');
      }
      studioState.isDragging3d = true;
      studioState.activePointerId = ev.pointerId;
      lastX = ev.clientX;
      lastY = ev.clientY;
    }

    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    studioState.yawOffset += dx * 0.014;
    studioState.pitchOffset = Math.max(-0.68, Math.min(0.68, studioState.pitchOffset + dy * 0.012));
  });

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('blur', endDrag);

  canvas.addEventListener('dblclick', () => {
    studioState.yawOffset = 0;
    studioState.pitchOffset = 0;
  });
}

async function bootstrap() {
  applyDomTranslations();
  const canvas = document.getElementById('hub75-canvas');
  const blitter = new Hub75Blitter(canvas);
  blitter.resize(studioState.W, studioState.H);

  let autoPhaseSec = 0;
  let freezeAutoSpin = false;

  subscribeState(topic => {
    if (topic === 'sign') syncSignHeaderMeta();
    if (topic === 'mode3d') {
      autoPhaseSec = 0;
      freezeAutoSpin = false;
    }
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
      await selectCatalogSign(qSign, false);
    }
    const qMode = q.get('mode3d');
    if (qMode && ['2d', 'spin360', 'gimbal', 'cube4'].includes(qMode)) {
      setMode3d(qMode);
      if (qMode === 'cube4') await ensureCubeFacesLoaded();
    }
    if (q.has('yaw') || q.has('pitch')) {
      freezeAutoSpin = true;
      studioState.yawOffset = Number(q.get('yaw') || 0);
      studioState.pitchOffset = Number(q.get('pitch') || 0);
      studioState.ignitionStartMs = -5000;
    }
  } catch (err) {
    setStatusMessage(`Catalog load error: ${err.message}`);
  }

  let frames = 0;
  let fpsLastMs = performance.now();
  let prevFrameMs = fpsLastMs;
  const fpsEl = document.getElementById('fps-badge');

  function frameLoop(nowMs) {
    requestAnimationFrame(frameLoop);

    const dtSec = Math.max(0, Math.min(0.1, (nowMs - prevFrameMs) * 0.001));
    prevFrameMs = nowMs;
    const nowSec = nowMs * 0.001;
    const { activeBake, cubeBakes, layerFlags, mode3d } = studioState;

    if (!studioState.isDragging3d && !freezeAutoSpin && mode3d !== '2d') {
      autoPhaseSec += dtSec * studioState.speed3d;
    }

    if (activeBake) {
      try {
        const shaderParams = {
          ignitionStartMs: studioState.ignitionStartMs,
          neonGlow: studioState.neonGlow,
          fiberSpeed: studioState.fiberSpeed,
          wheelOverride: studioState.wheelOverride,
        };

        let yaw = 0;
        let pitch = 0;
        if (mode3d === 'spin360') {
          yaw = autoPhaseSec * 1.05 + studioState.yawOffset;
          pitch = Math.sin(autoPhaseSec * 0.65) * 0.13 + studioState.pitchOffset;
        } else if (mode3d === 'gimbal') {
          yaw = Math.sin(autoPhaseSec * 1.25) * 0.58 + studioState.yawOffset;
          pitch = Math.cos(autoPhaseSec * 0.88) * 0.27 + studioState.pitchOffset;
        } else if (mode3d === 'cube4') {
          yaw = autoPhaseSec * 0.78 + studioState.yawOffset;
          pitch = -0.22 + studioState.pitchOffset;
        }

        studioState.liveYaw = yaw;
        studioState.livePitch = pitch;

        project3DFrame(activeBake, cubeBakes, studioState.projectedRgb, nowSec, {
          mode: mode3d,
          yaw,
          pitch,
          nowMs,
          layerFlags,
          shaderParams,
        });

        blitter.blit(studioState.projectedRgb, studioState.physicalMask);
      } catch (err) {
        console.error('Frame render error:', err);
      }
    }

    frames++;
    if (nowMs - fpsLastMs >= 650) {
      const fps = Math.round((frames * 1000) / (nowMs - fpsLastMs));
      if (fpsEl) fpsEl.textContent = `${fps} FPS`;
      frames = 0;
      fpsLastMs = nowMs;
    }
  }

  requestAnimationFrame(frameLoop);
}

bootstrap();
