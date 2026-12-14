/**
 * @file src/ui/photo_vectorizer_modal.js
 * @brief Tab 2 of Creator Studio: Interactive 4-corner perspective homography rectifier
 *        and multi-color / lightbox storefront photo -> clean 2D SVG vectorizer.
 */

import { rectifyPerspectiveRgba, vectorizeRgbaToSvg } from '../svg/contour_vectorizer.js';
import { t } from './i18n/index.js';
import { setStatusMessage } from './state.js';
import { compileEditorSvgLive, populateEditorWithSvg } from './svg_drop_importer.js';

let loadedImgCanvas = null;
let quadCorners = [
  [0.06, 0.08],
  [0.94, 0.08],
  [0.94, 0.92],
  [0.06, 0.92],
];
let draggingCorner = -1;

function createDemoSignCanvas() {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 180;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 320, 180);
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 28, 268, 124);
  ctx.fillStyle = '#ff2a7a';
  ctx.font = '900 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('100¥ PLAY', 160, 92);
  return c;
}

function resetQuadCorners() {
  quadCorners = [
    [0.05, 0.06],
    [0.95, 0.06],
    [0.95, 0.94],
    [0.05, 0.94],
  ];
  drawPhotoQuadPreview();
}

function drawPhotoQuadPreview() {
  const canvas = document.getElementById('photo-quad-canvas');
  if (!canvas) return;
  if (!loadedImgCanvas) loadedImgCanvas = createDemoSignCanvas();

  const ctx = canvas.getContext('2d');
  const cw = canvas.width;
  const ch = canvas.height;
  ctx.fillStyle = '#06080d';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(loadedImgCanvas, 0, 0, cw, ch);

  ctx.save();
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  quadCorners.forEach(([u, v], idx) => {
    const x = u * cw;
    const y = v * ch;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  quadCorners.forEach(([u, v], idx) => {
    const x = u * cw;
    const y = v * ch;
    ctx.fillStyle = idx === draggingCorner ? '#ffae2b' : '#00e5ff';
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#041019';
    ctx.lineWidth = 2;
    ctx.stroke();
  });
}

function pointerToNorm(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return [
    Math.max(0.01, Math.min(0.99, (clientX - rect.left) / Math.max(1, rect.width))),
    Math.max(0.01, Math.min(0.99, (clientY - rect.top) / Math.max(1, rect.height))),
  ];
}

function runPhotoVectorization() {
  if (!loadedImgCanvas) loadedImgCanvas = createDemoSignCanvas();
  const srcW = loadedImgCanvas.width;
  const srcH = loadedImgCanvas.height;
  const srcCtx = loadedImgCanvas.getContext('2d', { willReadFrequently: true });
  const srcRgba = srcCtx.getImageData(0, 0, srcW, srcH).data;

  const srcCorners = quadCorners.map(([u, v]) => [u * srcW, v * srcH]);
  const rectified = rectifyPerspectiveRgba(srcRgba, srcW, srcH, srcCorners, 256, 128);

  const mode = document.getElementById('sel-photo-mode')?.value || 'dark_bg';
  const threshold = Number(document.getElementById('rng-photo-thresh')?.value || 115);
  const svgXml = vectorizeRgbaToSvg(rectified, { mode, threshold });

  const recipe = mode === 'light_lightbox'
    ? {
        id: 'rectified_lightbox_sign',
        category: 'arcade_jp',
        title: { en: 'RECTIFIED STOREFRONT LIGHTBOX' },
        fiberStyle: 'none',
        bgBox: { fill: '#fff8ea', edge: '#e6d2b5', border: '#261c14', neonRim: '#ffaa44' },
      }
    : {
        id: 'traced_neon_sign',
        category: 'publishers',
        title: { en: 'VECTORIZED NEON SIGN' },
        fiberStyle: 'contour',
        bgBox: null,
      };

  populateEditorWithSvg(svgXml, recipe);
  document.getElementById('chk-auto-invert').checked = false;
  compileEditorSvgLive();
  setStatusMessage(t('status_traced'));
}

export function initPhotoVectorizer() {
  const canvas = document.getElementById('photo-quad-canvas');
  const fileInput = document.getElementById('file-photo-input');

  drawPhotoQuadPreview();

  if (canvas) {
    canvas.addEventListener('pointerdown', ev => {
      const [u, v] = pointerToNorm(canvas, ev.clientX, ev.clientY);
      let best = -1, bestD = 0.08;
      quadCorners.forEach(([cu, cv], idx) => {
        const d = Math.hypot(u - cu, v - cv);
        if (d < bestD) { bestD = d; best = idx; }
      });
      if (best >= 0) {
        draggingCorner = best;
        canvas.setPointerCapture(ev.pointerId);
        drawPhotoQuadPreview();
      }
    });

    canvas.addEventListener('pointermove', ev => {
      if (draggingCorner < 0) return;
      quadCorners[draggingCorner] = pointerToNorm(canvas, ev.clientX, ev.clientY);
      drawPhotoQuadPreview();
    });

    const release = () => {
      draggingCorner = -1;
      drawPhotoQuadPreview();
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(32, Math.round(img.width * scale));
        c.height = Math.max(32, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        loadedImgCanvas = c;
        URL.revokeObjectURL(url);
        resetQuadCorners();
      };
      img.src = url;
    });
  }

  document.getElementById('btn-reset-quad')?.addEventListener('click', resetQuadCorners);
  document.getElementById('btn-trace-photo')?.addEventListener('click', () => {
    try {
      runPhotoVectorization();
    } catch (err) {
      setStatusMessage(`Vectorize Error: ${err.message}`);
    }
  });
}
