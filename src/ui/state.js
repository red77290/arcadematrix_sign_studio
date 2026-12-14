/**
 * @file src/ui/state.js
 * @brief Reactive application store for ArcadeMatrix Sign Studio.
 *        Maintains 100% WYSIWYG parity: every previewed sign is rendered exclusively
 *        from a validated `VSG1` binary (`activeVsgBytes` -> `decodeVsg` -> `bakeDecodedVsg`).
 */

import { encodeVsg, decodeVsg } from '../domain/vsg_contract.js';
import { bakeDecodedVsg } from '../engine/vsg_rasterizer.js';

export const studioState = {
  catalog: [],
  vsgCache: new Map(),
  selectedCatalogId: 'mikado_tokyo',
  activeMeta: {
    id: 'mikado_tokyo',
    category: 'arcade_jp',
    tab: 'Mikado Takadanobaba',
    title: {
      en: 'TAKADANOBABA GAME CENTER MIKADO',
      fr: 'TAKADANOBABA GAME CENTER MIKADO',
      es: 'TAKADANOBABA GAME CENTER MIKADO',
    },
    tech: {
      en: 'VSG1 vector sign',
      fr: 'Enseigne vectorielle VSG1',
      es: 'Rótulo vectorial VSG1',
    },
    svgPath: 'signs/arcade_jp/mikado_tokyo/logo.svg',
  },
  activeSvgText: '',
  activeVsgBytes: null,
  decodedVsg: null,
  activeBake: null,
  cubeDecoded: [],
  cubeBakes: [],
  projectedRgb: new Float32Array(128 * 64 * 3),

  W: 128,
  H: 64,
  mode3d: '2d',
  physicalMask: true,
  brushMode: 'off', // 'off' | 'add' | 'erase'

  layerFlags: {
    body: true,
    box: true,
    neon: true,
    fiber: true,
    sweep: true,
  },

  neonGlow: 1.05,
  fiberSpeed: 1.1,
  speed3d: 1.0,
  depth3d: 1.0,
  gasFlicker: 0.20,
  ledBloom: 0.65,
  coreIntensity: 1.0,
  wheelOverride: 'auto',
  ignitionStartMs: 0,
  carousel: false,
  simPreempted: false,

  yawOffset: 0,
  pitchOffset: 0,
  liveYaw: 0,
  livePitch: 0,
  activePointerId: null,
  isDragging3d: false,
};

const listeners = new Set();

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyState(topic = 'update') {
  for (const fn of listeners) fn(topic, studioState);
}

export function setStatusMessage(text) {
  const el = document.getElementById('studio-status');
  if (el) el.textContent = text;
}

export function syncMode3dButtonsDom() {
  if (typeof document === 'undefined') return;
  for (const btn of document.querySelectorAll('.mode3d-btn')) {
    const active = btn.dataset.mode3d === studioState.mode3d;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

export function setMode3d(mode) {
  if (!['2d', 'spin360', 'gimbal', 'cube4'].includes(mode)) return;
  studioState.mode3d = mode;
  studioState.isDragging3d = false;
  studioState.activePointerId = null;
  studioState.yawOffset = 0;
  studioState.pitchOffset = 0;
  syncMode3dButtonsDom();
  notifyState('mode3d');
}

export function rebakeAll() {
  const { W, H, decodedVsg, cubeDecoded } = studioState;
  if (studioState.projectedRgb.length !== W * H * 3) {
    studioState.projectedRgb = new Float32Array(W * H * 3);
  }
  if (decodedVsg) {
    studioState.activeBake = bakeDecodedVsg(decodedVsg, W, H, 1.0);
  }
  const extraBakes = cubeDecoded.slice(0, 3).map(d => bakeDecodedVsg(d, W, H, 1.0));
  studioState.cubeBakes = studioState.activeBake
    ? [studioState.activeBake, ...extraBakes]
    : extraBakes;
  notifyState('bake');
}

/**
 * Loads a raw `VSG1` `Uint8Array` as the active sign, validates CRC-32 via `decodeVsg`,
 * prepares real-time vector geometry, and triggers starter ballast ignition.
 * Preserves the user's currently selected 2D/3D mode unless `applyDefault3d` is explicitly requested.
 */
export function loadActiveVsgBytes(vsgBytes, meta = {}, applyDefault3d = false) {
  const decoded = decodeVsg(vsgBytes);
  studioState.activeVsgBytes = vsgBytes;
  studioState.decodedVsg = decoded;
  studioState.activeMeta = {
    ...studioState.activeMeta,
    ...meta,
  };
  studioState.isDragging3d = false;
  studioState.activePointerId = null;
  if (applyDefault3d && decoded.recipe.default3d) {
    studioState.mode3d = decoded.recipe.default3d;
    studioState.yawOffset = 0;
    studioState.pitchOffset = 0;
  }
  syncMode3dButtonsDom();
  studioState.ignitionStartMs = performance.now();
  rebakeAll();
  notifyState('sign');
}

/**
 * Applies an in-place edit (layer color, ballast group, or custom fiber-optic point)
 * directly to the decoded structure, re-encodes a fresh CRC-protected `VSG1` binary,
 * and re-bakes immediately without restarting ballast flicker.
 */
export function mutateDecodedVsgAndReencode(mutatorFn) {
  if (!studioState.decodedVsg) return;
  const draft = {
    recipe: {
      ...studioState.decodedVsg.recipe,
      id: studioState.activeMeta.id || 'custom_sign',
      category: studioState.activeMeta.category || 'publishers',
      tab: studioState.activeMeta.tab || studioState.activeMeta.id || 'Custom',
      title: studioState.activeMeta.title,
      tech: studioState.activeMeta.tech,
    },
    aspect: studioState.decodedVsg.aspect,
    layers: studioState.decodedVsg.layers.map(ly => ({
      ...ly,
      rgb: [...ly.rgb],
      rings: ly.rings,
    })),
    customFibers: studioState.decodedVsg.customFibers.map(fp => ({ ...fp })),
  };

  mutatorFn(draft);
  const freshBytes = encodeVsg(draft);
  studioState.activeVsgBytes = freshBytes;
  studioState.decodedVsg = decodeVsg(freshBytes);
  rebakeAll();
  notifyState('sign');
}
