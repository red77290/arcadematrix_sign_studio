/**
 * @file src/ui/physics_controls.js
 * @brief Wires the 60 FPS Light-Physics & 3D Depth control panel (5 optical layer toggles,
 *        7 live-readout sliders, Dichroic Wheel selector) and dual-mode simulator toolbar
 *        (5s auto-playlist Carousel vs Max-Priority Preemption pin).
 */

import { t } from './i18n/index.js';
import { setStatusMessage, studioState, subscribeState } from './state.js';

function formatMult(val) {
  return `${Number.isInteger(Math.round(val * 100) / 10) ? val.toFixed(1) : val.toFixed(2)}×`;
}

function formatPct(val) {
  return `${Math.round(val * 100)}%`;
}

export function syncPhysicsReadoutsDom() {
  const map = [
    ['val-fiber', formatMult(studioState.fiberSpeed)],
    ['val-neon', formatPct(studioState.neonGlow)],
    ['val-speed3d', formatMult(studioState.speed3d)],
    ['val-depth3d', formatPct(studioState.depth3d)],
    ['val-flicker', formatPct(studioState.gasFlicker)],
    ['val-bloom', formatPct(studioState.ledBloom)],
    ['val-core', formatPct(studioState.coreIntensity)],
  ];
  for (const [id, txt] of map) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  }
}

export function syncSimModeLabelsDom() {
  const cBtn = document.getElementById('btn-carousel');
  if (cBtn) {
    const on = studioState.carousel && !studioState.simPreempted;
    cBtn.classList.toggle('is-active', on);
    cBtn.textContent = t(on ? 'btn_carousel_on' : 'btn_carousel_off');
  }

  const pBtn = document.getElementById('btn-sim-preempt');
  if (pBtn) {
    pBtn.classList.toggle('accent-pink', studioState.simPreempted);
    pBtn.textContent = t(studioState.simPreempted ? 'btn_sim_unpin' : 'btn_sim_pin');
  }

  const badge = document.getElementById('preempt-badge');
  if (badge) {
    badge.classList.toggle('is-preempt', studioState.simPreempted);
    badge.textContent = t(studioState.simPreempted ? 'badge_mode_preempt' : 'badge_mode_playlist');
  }
}

export function initPhysicsAndSimModeControls() {
  for (const chip of document.querySelectorAll('.chip-toggle')) {
    chip.addEventListener('click', () => {
      const k = chip.dataset.layer;
      if (!k || !(k in studioState.layerFlags)) return;
      studioState.layerFlags[k] = !studioState.layerFlags[k];
      chip.classList.toggle('is-on', studioState.layerFlags[k]);
    });
  }

  const bindSlider = (inputId, stateKey) => {
    document.getElementById(inputId)?.addEventListener('input', ev => {
      studioState[stateKey] = Number(ev.target.value);
      syncPhysicsReadoutsDom();
    });
  };

  bindSlider('rng-fiber', 'fiberSpeed');
  bindSlider('rng-neon', 'neonGlow');
  bindSlider('rng-speed3d', 'speed3d');
  bindSlider('rng-depth3d', 'depth3d');
  bindSlider('rng-flicker', 'gasFlicker');
  bindSlider('rng-bloom', 'ledBloom');
  bindSlider('rng-core', 'coreIntensity');

  document.getElementById('sel-wheel-override')?.addEventListener('change', ev => {
    studioState.wheelOverride = ev.target.value || 'auto';
  });

  document.getElementById('btn-carousel')?.addEventListener('click', () => {
    if (studioState.simPreempted) {
      studioState.simPreempted = false;
      studioState.carousel = true;
    } else {
      studioState.carousel = !studioState.carousel;
    }
    syncSimModeLabelsDom();
  });

  document.getElementById('btn-sim-preempt')?.addEventListener('click', () => {
    studioState.simPreempted = !studioState.simPreempted;
    syncSimModeLabelsDom();
    setStatusMessage(
      studioState.simPreempted
        ? `${t('status_pinned')} (${studioState.activeMeta?.id || 'sign'})`
        : t('status_resumed')
    );
  });

  subscribeState(topic => {
    if (topic === 'lang') syncSimModeLabelsDom();
    if (topic === 'bake' || topic === 'sign') syncSimModeLabelsDom();
  });

  syncPhysicsReadoutsDom();
  syncSimModeLabelsDom();
}
