/**
 * @file src/engine/hub75_blitter.js
 * @brief Physical SMD2121 HUB75 RGB565 LED Matrix simulator & zero-GC `ImageData` blitter.
 *        Simulates RGB565 quantization, black epoxy pitch mask, circular diode aperture,
 *        hot LED die core, and 4-neighbor optical bleeding.
 */

export class Hub75Blitter {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.W = 0;
    this.H = 0;
    this.pitch = 8;
    this.imgData = null;
    this.bloomRgb = null;
    this.cellGainLut = null;
    this.cellHotLut = null;
  }

  /**
   * Resizes the simulated HUB75 panel to `(W, H)` logical LEDs.
   * @param {number} W
   * @param {number} H
   */
  resize(W, H) {
    const pitch = W >= 256 ? 5 : W >= 128 ? 7 : H >= 128 ? 5 : 10;
    if (this.W === W && this.H === H && this.pitch === pitch && this.imgData) {
      return;
    }

    this.W = W;
    this.H = H;
    this.pitch = pitch;
    const cw = W * pitch;
    const ch = H * pitch;
    this.canvas.width = cw;
    this.canvas.height = ch;
    this.imgData = this.ctx.createImageData(cw, ch);
    this.bloomRgb = new Float32Array(W * H * 3);

    this.cellGainLut = new Float32Array(pitch * pitch);
    this.cellHotLut = new Float32Array(pitch * pitch);
    const center = (pitch - 1) * 0.5;
    const radius = pitch * 0.43;

    for (let dy = 0; dy < pitch; dy++) {
      for (let dx = 0; dx < pitch; dx++) {
        const dist = Math.hypot(dx - center, dy - center);
        if (dist <= radius) {
          this.cellGainLut[dy * pitch + dx] = Math.max(0.18, 1.0 - Math.pow(dist / radius, 2.2) * 0.68);
          this.cellHotLut[dy * pitch + dx] = dist <= radius * 0.42 ? 1.0 : 0.0;
        } else {
          this.cellGainLut[dy * pitch + dx] = 0.04;
          this.cellHotLut[dy * pitch + dx] = 0.0;
        }
      }
    }
  }

  /**
   * Maps client DOM pointer coordinates `(clientX, clientY)` to logical HUB75 LED coordinates `{ px, py }`.
   */
  clientToLogicalPixel(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { px: 0, py: 0 };
    const u = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(0.9999, (clientY - rect.top) / rect.height));
    return {
      px: Math.floor(u * this.W),
      py: Math.floor(v * this.H),
    };
  }

  /**
   * Blits `rgbBuffer` (`W * H * 3` floats `0..255`) onto the canvas with RGB565 quantization
   * and optional SMD2121 physical diode pitch mask.
   *
   * @param {Float32Array} rgbBuffer
   * @param {boolean} [physicalMask=true]
   */
  blit(rgbBuffer, physicalMask = true) {
    const { W, H, pitch, bloomRgb, imgData, cellGainLut, cellHotLut } = this;
    const cw = W * pitch;
    const out = imgData.data;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i3 = (y * W + x) * 3;
        let r = rgbBuffer[i3];
        let g = rgbBuffer[i3 + 1];
        let b = rgbBuffer[i3 + 2];

        if (x > 0) { const n = i3 - 3; r += rgbBuffer[n] * 0.05; g += rgbBuffer[n + 1] * 0.05; b += rgbBuffer[n + 2] * 0.05; }
        if (x < W - 1) { const n = i3 + 3; r += rgbBuffer[n] * 0.05; g += rgbBuffer[n + 1] * 0.05; b += rgbBuffer[n + 2] * 0.05; }
        if (y > 0) { const n = i3 - W * 3; r += rgbBuffer[n] * 0.05; g += rgbBuffer[n + 1] * 0.05; b += rgbBuffer[n + 2] * 0.05; }
        if (y < H - 1) { const n = i3 + W * 3; r += rgbBuffer[n] * 0.05; g += rgbBuffer[n + 1] * 0.05; b += rgbBuffer[n + 2] * 0.05; }

        // Hardware RGB565 quantization (5-6-5 bits) identical to HUB75 DMA framebuffer
        const r8 = (Math.min(255, Math.max(0, r | 0)) >> 3) << 3;
        const g8 = (Math.min(255, Math.max(0, g | 0)) >> 2) << 2;
        const b8 = (Math.min(255, Math.max(0, b | 0)) >> 3) << 3;
        bloomRgb[i3] = r8;
        bloomRgb[i3 + 1] = g8;
        bloomRgb[i3 + 2] = b8;
      }
    }

    for (let y = 0; y < H; y++) {
      const basePy = y * pitch;
      for (let x = 0; x < W; x++) {
        const i3 = (y * W + x) * 3;
        const r = bloomRgb[i3];
        const g = bloomRgb[i3 + 1];
        const b = bloomRgb[i3 + 2];
        const lum = (r + g + b) * 0.3333;
        const hotBoost = lum > 175 ? (lum - 175) * 0.48 : 0;
        const basePx = x * pitch;

        for (let dy = 0; dy < pitch; dy++) {
          let pOff = ((basePy + dy) * cw + basePx) * 4;
          const lutRow = dy * pitch;
          for (let dx = 0; dx < pitch; dx++) {
            if (!physicalMask) {
              out[pOff] = r;
              out[pOff + 1] = g;
              out[pOff + 2] = b;
              out[pOff + 3] = 255;
            } else {
              const gain = cellGainLut[lutRow + dx];
              const hot = cellHotLut[lutRow + dx] * hotBoost;
              out[pOff] = Math.min(255, 6 + r * gain + hot);
              out[pOff + 1] = Math.min(255, 7 + g * gain + hot);
              out[pOff + 2] = Math.min(255, 9 + b * gain + hot);
              out[pOff + 3] = 255;
            }
            pOff += 4;
          }
        }
      }
    }

    this.ctx.putImageData(imgData, 0, 0);
  }
}
