/**
 * @file src/ui/exporter_and_device_sync.js
 * @brief Tab 4 of Creator Studio: Binary `.vsg` / `logo.svg` / `recipe.json` downloads,
 *        ESP32 Sandbox budget telemetry, and ArcadeMatrix LAN panel preemption & GitHub catalog sync.
 */

import { VSG_COORD_MAX, VSG_LIMITS } from '../domain/sign_recipe.js';
import { t } from './i18n/index.js';
import { setStatusMessage, studioState, subscribeState } from './state.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Reconstructs a clean W3C 2D `.svg` document from the currently active decoded `VSG1` layers
 * so recolored layers or dropped `.vsg` binaries always export valid 2D SVG XML.
 */
export function exportDecodedVsgAsSvg(decoded) {
  const w = Math.round(400 * Math.max(0.5, decoded.aspect));
  const h = 400;
  const lines = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">`];

  for (const ly of decoded.layers) {
    const subpaths = [];
    for (const r of ly.rings) {
      if (!r.points.length) continue;
      const coords = r.points.map(([vx, vy]) =>
        `${((vx / VSG_COORD_MAX) * w).toFixed(1)},${((vy / VSG_COORD_MAX) * h).toFixed(1)}`
      );
      subpaths.push(`M${coords.join('L')}${r.closed ? 'Z' : ''}`);
    }
    if (!subpaths.length) continue;
    if (ly.strokeOnly) {
      const sw = Math.max(1.5, (ly.strokeWidth / VSG_COORD_MAX) * Math.max(w, h)).toFixed(1);
      lines.push(`  <path fill="none" stroke="${ly.color}" stroke-width="${sw}" data-group="${ly.group}" d="${subpaths.join(' ')}"/>`);
    } else {
      lines.push(`  <path fill="${ly.color}" fill-rule="${ly.fillRule}" data-group="${ly.group}" d="${subpaths.join(' ')}"/>`);
    }
  }

  lines.push('</svg>\n');
  return lines.join('\n');
}

function formatVsgBytecodeDump(bytes, decoded, W, H) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 28) return '';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint8(5);
  const aspectQ8 = view.getUint16(8, true);
  const neon565 = view.getUint16(12, true).toString(16).toUpperCase().padStart(4, '0');
  const fill565 = view.getUint16(14, true).toString(16).toUpperCase().padStart(4, '0');
  const lutRamKb = ((W * H * 4) / 1024).toFixed(1);

  const lines = [
    `[HEADER 24B LE] magic="VSG1"(0x31475356) ver=${view.getUint8(4)} flags=0x${flags.toString(16).toUpperCase().padStart(2, '0')}`,
    `  layers=${decoded.layers.length} vtx=${decoded.totalVertices} fibers=${decoded.customFibers.length} (${decoded.recipe.fiberStyle}) wheel=${decoded.recipe.wheelMode}`,
    `  aspectQ8=0x${aspectQ8.toString(16).toUpperCase().padStart(4, '0')}(${decoded.aspect.toFixed(2)}) neon565=0x${neon565} boxFill565=0x${fill565}`,
    `  crc32=0x${decoded.crcHex} • file=${bytes.byteLength}B • ESP32 LUT(${W}×${H})=${lutRamKb}KB DRAM`,
    '─'.repeat(58),
  ];

  const maxDump = Math.min(bytes.byteLength, 96);
  for (let off = 0; off < maxDump; off += 16) {
    const slice = bytes.subarray(off, Math.min(maxDump, off + 16));
    const hex = Array.from(slice, b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    lines.push(`${off.toString(16).toUpperCase().padStart(4, '0')}: ${hex}`);
  }
  if (bytes.byteLength > maxDump) {
    const trOff = bytes.byteLength - 4;
    const trHex = Array.from(bytes.subarray(trOff), b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
    lines.push(`...   (+${bytes.byteLength - maxDump - 4} geometry bytes)`);
    lines.push(`${trOff.toString(16).toUpperCase().padStart(4, '0')}: ${trHex}  [CRC-32 LE]`);
  }
  return lines.join('\n');
}

export function updateTelemetryDom() {
  const decoded = studioState.decodedVsg;
  if (!decoded) return;

  const kbStr = `${(decoded.byteLength / 1024).toFixed(2)} KB (${decoded.byteLength} B)`;
  const sizeBadge = document.getElementById('vsg-size-badge');
  if (sizeBadge) sizeBadge.textContent = `${(decoded.byteLength / 1024).toFixed(1)} KB VSG1`;

  const elBytes = document.getElementById('tele-bytes');
  const elCrc = document.getElementById('tele-crc');
  const elGeom = document.getElementById('tele-geom');
  const elEsp = document.getElementById('tele-esp32');
  const elDump = document.getElementById('vsg-hex-dump');

  if (elBytes) elBytes.textContent = kbStr;
  if (elCrc) elCrc.textContent = `0x${decoded.crcHex}`;
  if (elGeom) {
    elGeom.textContent = `${decoded.layers.length} ${t('tele_layers_unit')} / ${decoded.totalVertices} ${t('tele_vtx_unit')} / ${decoded.customFibers.length} ${t('tele_fib_unit')}`;
  }
  if (elEsp) {
    const pct = Math.round((decoded.byteLength / VSG_LIMITS.MAX_FILE_BYTES) * 100);
    elEsp.textContent = t('tele_esp32_ok').replace('%PCT%', String(pct));
  }
  if (elDump && studioState.activeVsgBytes) {
    elDump.textContent = formatVsgBytecodeDump(
      studioState.activeVsgBytes,
      decoded,
      studioState.W,
      studioState.H
    );
  }
}

function resolvePanelBaseUrl() {
  const raw = (document.getElementById('inp-device-host')?.value || '').trim();
  if (!raw) throw new Error(t('status_missing_host'));
  const withProto = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  return withProto.replace(/\/+$/, '');
}

async function pollDeviceSyncProgress(baseUrl) {
  const wrap = document.getElementById('sync-progress-wrap');
  const fill = document.getElementById('sync-progress-fill');
  const label = document.getElementById('sync-progress-label');
  if (wrap) wrap.hidden = false;

  for (let poll = 0; poll < 180; poll++) {
    await new Promise(r => setTimeout(r, 450));
    const res = await fetch(`${baseUrl}/api/signs/sync-status`);
    if (!res.ok) break;
    const st = await res.json();
    const total = Math.max(1, Number(st.total || 42));
    const done = Math.min(total, Number(st.completed || 0));
    const pct = Math.round((done / total) * 100);
    if (fill) fill.style.width = `${pct}%`;
    if (label) {
      const blankNote = st.dmdBlanked ? `${t('dmd_blanked_note')} • ` : '';
      label.textContent = `${blankNote}${done} / ${total} (.vsg) — ${st.currentSlug || 'ok'}`;
    }
    if (st.state === 'idle' || st.state === 'done' || done >= total) {
      setStatusMessage(`${t('status_sync_done')} (${done}/${total})`);
      return;
    }
    if (st.state === 'error') {
      throw new Error(st.error || 'Panel sync reported an error');
    }
  }
}

export function initExporterAndDeviceSync() {
  subscribeState(topic => {
    if (topic === 'sign' || topic === 'lang' || topic === 'bake') updateTelemetryDom();
  });

  document.getElementById('btn-dl-vsg')?.addEventListener('click', () => {
    if (!studioState.activeVsgBytes) return;
    const slug = studioState.activeMeta?.id || 'custom_sign';
    triggerDownload(new Blob([studioState.activeVsgBytes], { type: 'application/octet-stream' }), `${slug}.vsg`);
  });

  document.getElementById('btn-dl-svg')?.addEventListener('click', () => {
    if (!studioState.decodedVsg) return;
    const slug = studioState.activeMeta?.id || 'custom_sign';
    const xml = exportDecodedVsgAsSvg(studioState.decodedVsg);
    triggerDownload(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }), `${slug}.svg`);
  });

  document.getElementById('btn-dl-recipe')?.addEventListener('click', () => {
    if (!studioState.decodedVsg) return;
    const rec = {
      id: studioState.activeMeta?.id || 'custom_sign',
      category: studioState.activeMeta?.category || 'publishers',
      tab: studioState.activeMeta?.tab || 'Custom Sign',
      title: studioState.activeMeta?.title,
      tech: studioState.activeMeta?.tech,
      ...studioState.decodedVsg.recipe,
    };
    triggerDownload(
      new Blob([JSON.stringify(rec, null, 2) + '\n'], { type: 'application/json;charset=utf-8' }),
      'recipe.json'
    );
  });

  document.getElementById('btn-device-pin')?.addEventListener('click', async () => {
    try {
      const baseUrl = resolvePanelBaseUrl();
      const slug = studioState.activeMeta?.id || 'custom_sign';
      const res = await fetch(`${baseUrl}/api/signs/preempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: slug, mode3d: studioState.mode3d }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusMessage(`${t('status_pinned')} (${slug})`);
    } catch (err) {
      setStatusMessage(`Panel Preempt: ${err.message}`);
    }
  });

  document.getElementById('btn-device-release')?.addEventListener('click', async () => {
    try {
      const baseUrl = resolvePanelBaseUrl();
      const res = await fetch(`${baseUrl}/api/signs/preempt`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusMessage(t('status_resumed'));
    } catch (err) {
      setStatusMessage(`Panel Resume: ${err.message}`);
    }
  });

  document.getElementById('btn-device-upload')?.addEventListener('click', async () => {
    try {
      if (!studioState.activeVsgBytes) return;
      const baseUrl = resolvePanelBaseUrl();
      const slug = studioState.activeMeta?.id || 'custom_sign';
      const res = await fetch(`${baseUrl}/api/signs/upload?id=${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: studioState.activeVsgBytes,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatusMessage(`${t('status_uploaded')} (${slug}.vsg)`);
    } catch (err) {
      setStatusMessage(`Panel Upload: ${err.message}`);
    }
  });

  document.getElementById('btn-device-sync')?.addEventListener('click', async () => {
    try {
      const baseUrl = resolvePanelBaseUrl();
      setStatusMessage(t('status_syncing'));
      const res = await fetch(`${baseUrl}/api/signs/sync`, { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await pollDeviceSyncProgress(baseUrl);
    } catch (err) {
      setStatusMessage(`Panel GitHub Sync: ${err.message}`);
    }
  });

  updateTelemetryDom();
}
