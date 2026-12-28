import { unzlibSync, Zlib } from 'fflate';

import type { Raster } from './raster';

/**
 * PNG, written and read in JavaScript. A clean print is mostly pure white, which PNG keeps exactly (JPEG leaves a grey haze
 * round every line) and in little space. It can be written a strip at a time, so a large picture never has to be in
 * memory whole, and a PDF can carry the very same bytes.
 */
const SIGN = [137, 80, 78, 71, 13, 10, 26, 10];
let table: Uint32Array | null = null;
function crc(b: Uint8Array): number {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(kind: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  out.set(u32(data.length), 0);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(data, 8);
  out.set(u32(crc(out.subarray(4, 8 + data.length))), 8 + data.length);
  return out;
}
export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Writes a picture from top to bottom, as many rows at a time as are at hand. */
export function pngWriter(w: number, h: number) {
  const packed: Uint8Array[] = [], z = new Zlib({ level: 4, mem: 8 }, (d) => { if (d.length) packed.push(d); });
  let rows = 0;
  return {
    /** The next rows, four bytes a pixel. */
    add(data: ArrayLike<number>, n: number) {
      const line = w * 3 + 1, raw = new Uint8Array(line * n);
      for (let y = 0, i = 0; y < n; y++) {
        let o = y * line;
        // "Up" where there is a row above in this strip: straight walls and white then become runs of nothing.
        raw[o++] = y ? 2 : 0;
        if (y) for (let x = 0, a = i - w * 4; x < w; x++, i += 4, a += 4) { raw[o++] = data[i] - data[a]; raw[o++] = data[i + 1] - data[a + 1]; raw[o++] = data[i + 2] - data[a + 2]; }
        else for (let x = 0; x < w; x++, i += 4) { raw[o++] = data[i]; raw[o++] = data[i + 1]; raw[o++] = data[i + 2]; }
      }
      rows += n;
      z.push(raw, rows >= h);
    },
    done(): Uint8Array {
      return pngFrom(w, h, join(packed));
    },
  };
}
export function encodePng(r: Raster): Uint8Array {
  const p = pngWriter(r.w, r.h), N = 256;
  for (let y = 0; y < r.h; y += N) p.add(r.data.subarray(y * r.w * 4, Math.min(r.h, y + N) * r.w * 4), Math.min(N, r.h - y));
  return p.done();
}

/** A PNG file around pixels packed the way PNG and PDF both do: three bytes a pixel, every row with its filter. */
export const pngFrom = (w: number, h: number, idat: Uint8Array): Uint8Array =>
  join([Uint8Array.from(SIGN), chunk('IHDR', Uint8Array.from([...u32(w), ...u32(h), 8, 2, 0, 0, 0])), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))]);

export const looksLikePng = (b: Uint8Array) => SIGN.every((v, i) => b[i] === v);

/** Size, kind and packed pixels, without unpacking them. */
export function pngParts(b: Uint8Array): { w: number; h: number; depth: number; kind: number; interlaced: boolean; idat: Uint8Array; palette?: Uint8Array; clear?: Uint8Array } {
  if (!looksLikePng(b)) throw new Error('Not a PNG picture.');
  const at = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0, idat: Uint8Array[] = [];
  let palette: Uint8Array | undefined, clear: Uint8Array | undefined;
  for (let i = 8; i + 8 <= b.length;) {
    const n = at(i), kind = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]), data = b.subarray(i + 8, i + 8 + n);
    if (kind === 'IDAT') idat.push(data);
    else if (kind === 'PLTE') palette = data;
    else if (kind === 'tRNS') clear = data;
    else if (kind === 'IEND') break;
    i += n + 12;
  }
  return { w: at(16), h: at(20), depth: b[24], kind: b[25], interlaced: b[28] === 1, idat: idat.length === 1 ? idat[0] : join(idat), palette, clear };
}

export function decodePng(b: Uint8Array): Raster {
  const { w, h, depth, kind, interlaced, idat, palette } = pngParts(b), channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[kind] ?? 0;
  if (interlaced || !channels || (depth !== 8 && kind !== 3 && kind !== 0) || depth > 8) throw new Error('That kind of PNG cannot be read.');
  const raw = unzlibSync(idat), line = Math.ceil((w * channels * depth) / 8), bpp = Math.max(1, (channels * depth) >> 3), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const s = y * (line + 1) + 1, up = s - line - 1, f = raw[s - 1];
    for (let x = 0; f && x < line; x++) {
      const a = x >= bpp ? raw[s + x - bpp] : 0, u = y ? raw[up + x] : 0, c = y && x >= bpp ? raw[up + x - bpp] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = u; else if (f === 3) add = (a + u) >> 1;
      else { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      raw[s + x] += add;
    }
    for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
      if (depth < 8 || kind === 3 || kind === 0) {
        const bit = x * depth, v = (raw[s + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        if (kind === 3) { out[o] = palette![v * 3]; out[o + 1] = palette![v * 3 + 1]; out[o + 2] = palette![v * 3 + 2]; } else out[o] = out[o + 1] = out[o + 2] = (v * 255) / ((1 << depth) - 1);
      } else {
        const i = s + x * channels;
        out[o] = raw[i]; out[o + 1] = raw[i + (channels > 2 ? 1 : 0)]; out[o + 2] = raw[i + (channels > 2 ? 2 : 0)];
      }
      out[o + 3] = 255;
    }
  }
  return { w, h, data: out };
}
