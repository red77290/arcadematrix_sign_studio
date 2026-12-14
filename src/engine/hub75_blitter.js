/**
 * @file src/engine/hub75_blitter.js
 * @brief Physical SMD2121 HUB75 RGB565 LED Matrix simulator & zero-GC `ImageData` blitter.
 *        Matches the high-contrast SMD2121 circular diode aperture, dark epoxy cavity,
 *        hot die core boost, and 4-neighbor optical LED bloom of the reference simulator.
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
    this.pitch = 7;
    this.imgData = null;
    this.bloomRgb = null;
    this.smdWeightLut = null;
    this.smdCoreLut = null;
  }

  /**
   * Resizes the simulated HUB75 panel to `(W, H)` logical LEDs.
   * @param {number} W
   * @param {number} H
   */
  resize(W, H) {
    const pitch = W >= 256 ? 5 : W >= 128 || H >= 128 ? 7 : 10;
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

    this.smdWeightLut = new Float32Array(pitch * pitch);
    this.smdCoreLut = new Float32Array(pitch * pitch);
    const c = (pitch - 1) * 0.5;
    const rMax = pitch * 0.44;

    for (let dy = 0; dy < pitch; dy++) {
      for (let dx = 0; dx < pitch; dx++) {
        const dist = Math.hypot(dx - c, dy - c);
        this.smdWeightLut[dy * pitch + dx] = dist <= rMax
          ? 1.0
          : Math.max(0, Math.exp(-Math.pow((dist - rMax) / (pitch * 0.16), 1.8)) * 0.42);
        this.smdCoreLut[dy * pitch + dx] = dist <= pitch * 0.19 ? 0.55 : 0.0;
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
   * Blits `rgbBuffer` (`W * H * 3` floats `0..255`) onto the canvas with RGB565 quantization,
   * adjustable 4-neighbor optical LED bloom (`0.0 .. 1.0`), and SMD2121 physical diode pitch mask.
   *
   * @param {Float32Array} rgbBuffer
   * @param {boolean} [physicalMask=true]
   * @param {number} [ledBloom=0.65]
   */
  blit(rgbBuffer, physicalMask = true, ledBloom = 0.65) {
    const { W, H, pitch, bloomRgb, imgData, smdWeightLut, smdCoreLut } = this;
    const cw = W * pitch;
    const out = imgData.data;

    if (!physicalMask) {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i3 = (y * W + x) * 3;
          const r5 = Math.min(255, Math.max(0, rgbBuffer[i3] | 0)) & 0xF8;
          const g6 = Math.min(255, Math.max(0, rgbBuffer[i3 + 1] | 0)) & 0xFC;
          const b5 = Math.min(255, Math.max(0, rgbBuffer[i3 + 2] | 0)) & 0xF8;
          for (let dy = 0; dy < pitch; dy++) {
            let pOff = ((y * pitch + dy) * cw + x * pitch) * 4;
            for (let dx = 0; dx < pitch; dx++) {
              out[pOff] = r5;
              out[pOff + 1] = g6;
              out[pOff + 2] = b5;
              out[pOff + 3] = 255;
              pOff += 4;
            }
          }
        }
      }
      this.ctx.putImageData(imgData, 0, 0);
      return;
    }

    const bleed = Math.max(0, Math.min(1.0, Number(ledBloom ?? 0.65))) * 0.14;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i3 = (y * W + x) * 3;
        let sr = 0, sg = 0, sb = 0;
        if (bleed > 0.002) {
          if (x > 0) { sr += rgbBuffer[i3 - 3]; sg += rgbBuffer[i3 - 2]; sb += rgbBuffer[i3 - 1]; }
          if (x < W - 1) { sr += rgbBuffer[i3 + 3]; sg += rgbBuffer[i3 + 4]; sb += rgbBuffer[i3 + 5]; }
          if (y > 0) { const u = i3 - W * 3; sr += rgbBuffer[u]; sg += rgbBuffer[u + 1]; sb += rgbBuffer[u + 2]; }
          if (y < H - 1) { const d = i3 + W * 3; sr += rgbBuffer[d]; sg += rgbBuffer[d + 1]; sb += rgbBuffer[d + 2]; }
        }

        bloomRgb[i3] = (Math.min(255, Math.max(0, (rgbBuffer[i3] + sr * bleed) | 0)) >> 3) << 3;
        bloomRgb[i3 + 1] = (Math.min(255, Math.max(0, (rgbBuffer[i3 + 1] + sg * bleed) | 0)) >> 2) << 2;
        bloomRgb[i3 + 2] = (Math.min(255, Math.max(0, (rgbBuffer[i3 + 2] + sb * bleed) | 0)) >> 3) << 3;
      }
    }

    const centerIdx = Math.floor(pitch * 0.5) * pitch + Math.floor(pitch * 0.5);
    for (let y = 0; y < H; y++) {
      const basePy = y * pitch;
      for (let x = 0; x < W; x++) {
        const i3 = (y * W + x) * 3;
        const r = bloomRgb[i3];
        const g = bloomRgb[i3 + 1];
        const b = bloomRgb[i3 + 2];
        const hot = r > 218 || g > 218 || b > 218;
        const unlit = r + g + b < 8;
        const basePx = x * pitch;

        for (let dy = 0; dy < pitch; dy++) {
          let pOff = ((basePy + dy) * cw + basePx) * 4;
          const lutRow = dy * pitch;
          for (let dx = 0; dx < pitch; dx++) {
            const k = lutRow + dx;
            if (unlit) {
              const cav = k === centerIdx ? 14 : 5;
              out[pOff] = cav;
              out[pOff + 1] = cav + 1;
              out[pOff + 2] = cav + 4;
              out[pOff + 3] = 255;
            } else {
              const w = smdWeightLut[k];
              const boost = hot ? smdCoreLut[k] * 135 : 0;
              out[pOff] = Math.min(255, 4 + r * w + boost);
              out[pOff + 1] = Math.min(255, 5 + g * w + boost);
              out[pOff + 2] = Math.min(255, 8 + b * w + boost);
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
