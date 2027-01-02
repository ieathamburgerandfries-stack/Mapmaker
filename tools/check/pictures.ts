import type { Raster } from '../../src/lib/raster';

/** Phones save a photo as the sensor saw it, with a note on how to turn it. That note, 1 to 8; 1: as it is. */
export function orientation(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] !== 0xff || b[1] !== 0xd8) return 1;
  for (let p = 2; p + 4 < b.length && b[p] === 0xff;) {
    const kind = b[p + 1], n = v.getUint16(p + 2);
    if (kind === 0xda) break;
    if (kind === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78) {
      const t = p + 10, little = v.getUint16(t) === 0x4949, d = t + v.getUint32(t + 4, little), count = v.getUint16(d, little);
      for (let i = 0; i < count; i++) if (v.getUint16(d + 2 + i * 12, little) === 0x0112) { const o = v.getUint16(d + 10 + i * 12, little); return o >= 1 && o <= 8 ? o : 1; }
    }
    p += 2 + n;
  }
  return 1;
}

/** The photo the right way up. */
export function turned(r: Raster, file: Uint8Array): Raster {
  const o = orientation(file);
  if (o === 1) return r;
  const side = o > 4, w = side ? r.h : r.w, h = side ? r.w : r.h, src = new Uint32Array(r.data.buffer, r.data.byteOffset, r.w * r.h), out = new Uint32Array(w * h);
  for (let y = 0, p = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, p++) {
    const X = [0, x, r.w - 1 - x, r.w - 1 - x, x, y, r.h - 1 - y, r.h - 1 - y, y][o], Y = [0, y, y, r.h - 1 - y, r.h - 1 - y, x, x, r.w - 1 - x, r.w - 1 - x][o];
    out[Y * w + X] = src[p];
  }
  return { w, h, data: new Uint8ClampedArray(out.buffer) };
}

/** Part of a picture, averaged down to at most `most` pixels: what the phone's own reader hands over. */
export function box(r: Raster, b: { x0: number; y0: number; x1: number; y1: number }, most: number): { raster: Raster; x: number; y: number; k: number } {
  const x0 = Math.max(0, Math.floor(b.x0)), y0 = Math.max(0, Math.floor(b.y0)), bw = Math.min(r.w, Math.ceil(b.x1)) - x0, bh = Math.min(r.h, Math.ceil(b.y1)) - y0, k = Math.max(1, Math.sqrt((bw * bh) / most)), w = Math.max(1, Math.round(bw / k)), h = Math.max(1, Math.round(bh / k)), data = new Uint8ClampedArray(w * h * 4);
  if (k === 1) { for (let y = 0; y < h; y++) data.set(r.data.subarray(((y0 + y) * r.w + x0) * 4, ((y0 + y) * r.w + x0 + w) * 4), y * w * 4); return { raster: { w, h, data }, x: x0, y: y0, k }; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X0 = Math.floor(x * k), X1 = Math.max(X0 + 1, Math.min(bw, Math.floor((x + 1) * k))), Y0 = Math.floor(y * k), Y1 = Math.max(Y0 + 1, Math.min(bh, Math.floor((y + 1) * k)));
    let a = 0, g = 0, c = 0, e = 0, n = 0;
    for (let v = Y0; v < Y1; v++) for (let u = X0; u < X1; u++) { const i = ((y0 + v) * r.w + x0 + u) * 4; a += r.data[i]; g += r.data[i + 1]; c += r.data[i + 2]; e += r.data[i + 3]; n++; }
    const o = (y * w + x) * 4; data[o] = a / n; data[o + 1] = g / n; data[o + 2] = c / n; data[o + 3] = e / n;
  }
  return { raster: { w, h, data }, x: x0, y: y0, k };
}

/** A phone hands the app its photos in plain sRGB; a file converted from them on a Mac may still be in Apple's wider colours. */
export function plainColours(r: Raster, file: Uint8Array): Raster {
  if (!Buffer.from(file.buffer, file.byteOffset, Math.min(file.byteLength, 40000)).toString('latin1').replace(/\0/g, '').includes('Display P3')) return r;
  const d = r.data, lin = Float32Array.from({ length: 256 }, (_, i) => (i > 10 ? ((i / 255 + 0.055) / 1.055) ** 2.4 : i / 3294.6)), back = Uint8Array.from({ length: 4097 }, (_, i) => { const v = i / 4096; return Math.round(255 * (v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v)); }), to = (v: number) => back[v <= 0 ? 0 : v >= 1 ? 4096 : Math.round(v * 4096)];
  for (let i = 0; i < d.length; i += 4) { const a = lin[d[i]], b = lin[d[i + 1]], c = lin[d[i + 2]]; d[i] = to(1.2249 * a - 0.2247 * b); d[i + 1] = to(-0.0420 * a + 1.0419 * b); d[i + 2] = to(-0.0197 * a - 0.0786 * b + 1.0979 * c); }
  return r;
}
