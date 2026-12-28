import { invertH, warp } from './homography';
import type { Registration } from './match';
import { isDark, Raster } from './raster';

/**
 * Turning a photo of a board into a clean print of it: reflections taken out, and the paper made pure white.
 *
 * What makes it possible is that a reflection only ever ADDS light, about equally to red, green and blue. So the
 * differences between the channels are those of the ink underneath, reflection or not. Pixels with the same differences
 * are the same ink, the darkest of them show that ink without any reflection, and whatever the others have on top is
 * the reflection. Paper works the same way. Thin grey lines and lettering cannot be told apart like this, so they
 * take the reflection measured right around them.
 */

/** The reflection is worked out on a copy this large; the picture itself keeps its full detail. */
const WORK = 900;
const PAPER = 250;

type Grid = { gw: number; gh: number; size: number; v: Float32Array };

/** One value per cell of a coarse grid, read back smoothly. */
function read(g: Grid, x: number, y: number): number {
  const fy = Math.min(g.gh - 1, Math.max(0, y / g.size - 0.5)), y0 = fy | 0, y1 = Math.min(g.gh - 1, y0 + 1), ay = fy - y0;
  const fx = Math.min(g.gw - 1, Math.max(0, x / g.size - 0.5)), x0 = fx | 0, x1 = Math.min(g.gw - 1, x0 + 1), ax = fx - x0;
  const a = y0 * g.gw, b = y1 * g.gw;
  return (g.v[a + x0] * (1 - ax) + g.v[a + x1] * ax) * (1 - ay) + (g.v[b + x0] * (1 - ax) + g.v[b + x1] * ax) * ay;
}

/** The p-th percentile, cell by cell, of the pixels for which `value` is not negative. Cells with too few borrow from their neighbours. */
function percentileGrid(w: number, h: number, cells: number, p: number, value: (i: number) => number): Grid {
  const size = Math.max(8, Math.ceil(Math.max(w, h) / cells)), gw = Math.ceil(w / size), gh = Math.ceil(h / size);
  const v = new Float32Array(gw * gh).fill(-1), hist = new Uint32Array(256);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    hist.fill(0);
    let n = 0;
    // Half a cell of overlap all round, so that neighbouring cells agree.
    const o = size >> 1, y1 = Math.min(h, (gy + 1) * size + o), x1 = Math.min(w, (gx + 1) * size + o);
    for (let y = Math.max(0, gy * size - o); y < y1; y += 2) for (let x = Math.max(0, gx * size - o); x < x1; x += 2) {
      const q = value(y * w + x);
      if (q >= 0) { hist[Math.min(255, q | 0)]++; n++; }
    }
    if (n < size * size * 0.02) continue;
    let acc = 0, k = 0;
    while (k < 255 && acc + hist[k] < n * p) acc += hist[k++];
    v[gy * gw + gx] = k;
  }
  // Fill cells that had nothing to go by from those around them, nearest first.
  for (let left = true, round = 0; left && round < gw + gh; round++) {
    left = false;
    const was = v.slice();
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      if (was[y * gw + x] >= 0) continue;
      let t = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < gw && Y < gh && was[Y * gw + X] >= 0) { t += was[Y * gw + X]; n++; }
      }
      if (n) v[y * gw + x] = t / n; else left = true;
    }
  }
  for (let i = 0; i < v.length; i++) if (v[i] < 0) v[i] = 255;
  return { gw, gh, size, v };
}

/** Mean over a square of side 2R+1, in two passes. */
function blur(v: Float32Array, w: number, h: number, R: number): Float32Array {
  const pass = (src: Float32Array, n: number, m: number, sn: number, sm: number) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < m; j++) {
      let t = 0, c = 0;
      const at = j * sm;
      for (let i = 0; i < Math.min(R, n); i++) { t += src[at + i * sn]; c++; }
      for (let i = 0; i < n; i++) {
        if (i + R < n) { t += src[at + (i + R) * sn]; c++; }
        if (i - R - 1 >= 0) { t -= src[at + (i - R - 1) * sn]; c--; }
        out[at + i * sn] = t / c;
      }
    }
    return out;
  };
  return pass(pass(v, w, h, 1, w), h, w, w, 1);
}

function shrink(r: Raster, edge: number): { small: Raster; k: number } {
  const k = Math.max(1, Math.max(r.w, r.h) / edge);
  if (k === 1) return { small: r, k };
  const w = Math.max(1, Math.round(r.w / k)), h = Math.max(1, Math.round(r.h / k)), data = new Uint8ClampedArray(w * h * 4);
  const n = Math.max(1, Math.round(k));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0, b = 0, c = 0, m = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = (Math.min(r.h - 1, ((y * k) | 0) + j) * r.w + Math.min(r.w - 1, ((x * k) | 0) + i)) * 4;
      a += r.data[q]; b += r.data[q + 1]; c += r.data[q + 2]; m++;
    }
    const p = (y * w + x) * 4;
    data[p] = a / m; data[p + 1] = b / m; data[p + 2] = c / m; data[p + 3] = 255;
  }
  return { small: { w, h, data }, k };
}

/** The reflection's strength at every pixel of a small copy, and the level the bare paper has there, per channel. */
function measureLight(r: Raster): { over: Float32Array; paper: Grid[] } {
  const { w, h, data } = r, n = w * h;
  const lum = new Float32Array(n), sat = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const a = data[i], b = data[i + 1], c = data[i + 2];
    lum[p] = 0.299 * a + 0.587 * b + 0.114 * c;
    sat[p] = Math.max(a, b, c) - Math.min(a, b, c);
  }
  // Bright and hardly coloured compared with its surroundings: paper, with or without a reflection on it. The tint of
  // the light itself is judged against the paper's own.
  const top = percentileGrid(w, h, 10, 0.9, (p) => lum[p]);
  const isPaper = new Uint8Array(n);
  // The usual tint of bright, hardly coloured pixels is the paper's (blue in the shade, yellow with age).
  const tint = [0, 2].map((c) => {
    const q: number[] = [];
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const p = y * w + x; if (lum[p] > 0.8 * read(top, x, y) && sat[p] < 0.2 * lum[p] + 14) q.push(data[p * 4 + c] / Math.max(1, data[p * 4 + 1])); }
    q.sort((a, b) => a - b);
    return q.length ? q[q.length >> 1] : 1;
  });
  const neutral = new Uint8Array(n);
  for (let p = 0; p < n; p++) { const g = data[p * 4 + 1], slack = 0.09 * g + 8; if (Math.abs(data[p * 4] - g * tint[0]) < slack && Math.abs(data[p * 4 + 2] - g * tint[1]) < slack) neutral[p] = 1; }
  // How bright paper is without a reflection: the lower part of what is uncoloured and not plainly ink. Judging by the
  // brightest instead would take shaded paper beside a strong reflection for grey.
  const bare = percentileGrid(w, h, 10, 0.3, (p) => (neutral[p] && lum[p] > 0.45 * top.v[Math.min(top.gh - 1, ((p / w / top.size) | 0)) * top.gw + Math.min(top.gw - 1, (((p % w) / top.size) | 0))] ? lum[p] : -1));
  // Light changes slowly over a board. A cell much darker than those around it is one filled by a grey area, not by paper.
  const cells = bare.v.slice();
  for (let y = 0; y < bare.gh; y++) for (let x = 0; x < bare.gw; x++) {
    const q: number[] = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if ((dx || dy) && X >= 0 && Y >= 0 && X < bare.gw && Y < bare.gh) q.push(cells[Y * bare.gw + X]); }
    q.sort((m, k) => m - k);
    const mid = q[q.length >> 1] ?? 0;
    if (cells[y * bare.gw + x] < 0.88 * mid) bare.v[y * bare.gw + x] = mid;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; if (neutral[p] && lum[p] > 0.86 * read(bare, x, y)) isPaper[p] = 1; }
  // Bare paper is the darker part of it: the rest has light on top.
  const paper = [0, 1, 2].map((c) => percentileGrid(w, h, 14, 0.25, (p) => (isPaper[p] ? data[p * 4 + c] : -1)));

  // Inks: pixels grouped by the differences between their channels, once the paper is made neutral.
  const STEP = 14, SIDE = 40, OFF = SIDE >> 1, bin = new Int16Array(n).fill(-1), level = new Float32Array(n), lamp = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4;
    const kr = PAPER / Math.max(40, read(paper[0], x, y)), kg = PAPER / Math.max(40, read(paper[1], x, y)), kb = PAPER / Math.max(40, read(paper[2], x, y));
    const a = data[i] * kr, b = data[i + 1] * kg, c = data[i + 2] * kb;
    level[p] = 0.299 * a + 0.587 * b + 0.114 * c;
    lamp[p] = kg;
    const spread = Math.max(a, b, c) - Math.min(a, b, c);
    // Now that the paper is neutral, a pale ink can be told from it.
    if (isPaper[p] && spread > 24) isPaper[p] = 0;
    if (isPaper[p]) continue;
    const u = Math.round((a - b) / STEP) + OFF, v = Math.round((c - b) / STEP) + OFF;
    if (spread > 24 && u >= 0 && v >= 0 && u < SIDE && v < SIDE) bin[p] = u * SIDE + v;
  }
  const hist = new Map<number, Uint32Array>();
  for (let p = 0; p < n; p++) if (bin[p] >= 0) { let H = hist.get(bin[p]); if (!H) hist.set(bin[p], (H = new Uint32Array(257))); H[Math.min(255, Math.max(0, level[p] | 0))]++; H[256]++; }
  const base = new Map<number, number>();
  for (const [k, H] of hist) {
    if (H[256] < n * 0.0008) continue; // too little of it to know
    let acc = 0, v = 0;
    while (v < 255 && acc + H[v] < H[256] * 0.3) acc += H[v++];
    base.set(k, v);
  }
  const over = new Float32Array(n), known = new Float32Array(n);
  // At the edge of an area the pixels are a blend of two inks, which says nothing about light.
  const kin = (p: number, q: number) => {
    if (isPaper[p] || isPaper[q]) return isPaper[p] === isPaper[q];
    if (bin[p] < 0 || bin[q] < 0) return false;
    const du = ((bin[p] / SIDE) | 0) - ((bin[q] / SIDE) | 0), dv = (bin[p] % SIDE) - (bin[q] % SIDE);
    return du * du + dv * dv <= 4;
  };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x, b = isPaper[p] ? PAPER : base.get(bin[p]);
    if (b === undefined || !kin(p, p - 1) || !kin(p, p + 1) || !kin(p, p - w) || !kin(p, p + w)) continue;
    known[p] = 1;
    over[p] = Math.max(0, level[p] - b);
  }
  // What stands on unknown ground (lettering, grey lines) takes the light measured around it.
  const R = Math.max(2, Math.round(Math.max(w, h) / 220));
  const near = blur(over, w, h, R), nk = blur(known, w, h, R), wide = blur(over, w, h, R * 4), wk = blur(known, w, h, R * 4);
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) out[p] = (known[p] ? over[p] : nk[p] > 0.12 ? near[p] / nk[p] : wk[p] > 0.02 ? wide[p] / wk[p] : 0) / lamp[p];
  return { over: out, paper };
}

/** White-on-black boards: the board itself is the dark level, and every bit of light above it that is not a line is reflection. */
function cleanDark(r: Raster): Raster {
  const { small, k } = shrink(r, WORK), { w, h, data } = small;
  // The board's own level is the middle of what is there; where symbols crowd it out, something lower.
  const floor = [0, 1, 2].map((c) => {
    const mid = percentileGrid(w, h, 30, 0.5, (p) => data[p * 4 + c]), low = percentileGrid(w, h, 30, 0.3, (p) => data[p * 4 + c]);
    return { ...mid, v: mid.v.map((v, i) => Math.min(v, low.v[i] + 12)) };
  });
  const lift = percentileGrid(w, h, 8, 0.97, (p) => Math.max(0, 0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2]));
  const base = percentileGrid(w, h, 8, 0.5, (p) => Math.max(0, 0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2]));
  // How bright a line is above the board; where there are none, the usual.
  const spans = Array.from(lift.v, (v, i) => v - base.v[i]).filter((v) => v > 25).sort((a, b) => a - b), usual = spans[spans.length >> 1] ?? 80;
  const out = new Uint8ClampedArray(r.data.length);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const i = (y * r.w + x) * 4, sx = x / k, sy = y / k;
    const span = Math.max(0.7 * usual, Math.min(1.6 * usual, read(lift, sx, sy) - read(base, sx, sy)));
    const a = r.data[i] - read(floor[0], sx, sy), b = r.data[i + 1] - read(floor[1], sx, sy), c = r.data[i + 2] - read(floor[2], sx, sy);
    const L = 0.299 * a + 0.587 * b + 0.114 * c, g = 255 / span;
    // Printed as ink on paper: light turned over, colours kept.
    const t = Math.max(0, L * g - 40) * (255 / 215), hi = Math.max(a, b, c), colour = hi * g > 60 && hi - Math.min(a, b, c) > 0.45 * hi ? 1 : 0;
    if (colour) {
      const s = Math.min(1, (hi * g - 60) / 90); // a coloured mark: full strength, its own hue, on white
      const m = 200 / hi;
      out[i] = 255 * (1 - s) + Math.max(0, a * m) * s; out[i + 1] = 255 * (1 - s) + Math.max(0, b * m) * s; out[i + 2] = 255 * (1 - s) + Math.max(0, c * m) * s;
    } else out[i] = out[i + 1] = out[i + 2] = 255 - Math.min(225, t);
    out[i + 3] = 255;
  }
  return dropSpecks({ w: r.w, h: r.h, data: out });
}

/** Wipes faint, tiny, separate specks: the texture of a reflection. Letters are as small but far darker, lines far longer. */
function dropSpecks(r: Raster): Raster {
  const { w, h, data } = r, seen = new Uint8Array(w * h), far = 0.014 * Math.max(w, h), stack: number[] = [], blob: number[] = [];
  const ink = (p: number) => 255 - Math.min(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
  // Haze: faint, and with nothing dark next to it whose soft edge it could be.
  const dark = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) dark[p] = ink(p);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    if (dark[p] < 12 || dark[p] > 70) continue;
    let near = false;
    for (let dy = -w; dy <= w && !near; dy += w) for (let dx = -1; dx <= 1; dx++) if (dark[p + dy + dx] > 95) { near = true; break; }
    if (!near) data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 255;
  }
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || ink(s) < 12) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, peak = 0;
    blob.length = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      blob.push(p); peak = Math.max(peak, ink(p));
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !seen[q] && ink(q) >= 12) { seen[q] = 1; stack.push(q); }
    }
    if (Math.max(x1 - x0, y1 - y0) < far && peak < 185) for (const p of blob) data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 255;
  }
  return r;
}

/** A clean print of a photographed board: reflections and shade removed, paper pure white. Boards in white on black come out as black on white. */
export function cleanPrint(r: Raster, dark = isDark(r)): Raster {
  if (dark) return cleanDark(r);
  const { small, k } = shrink(r, WORK), { over, paper } = measureLight(small), { w, h } = small;
  const out = new Uint8ClampedArray(r.data.length), value = [0, 0, 0];
  for (let y = 0; y < r.h; y++) {
    const sy = Math.min(h - 1.001, Math.max(0, (y + 0.5) / k - 0.5)), y0 = sy | 0, ay = sy - y0, r0 = y0 * w, r1 = Math.min(h - 1, y0 + 1) * w;
    for (let x = 0; x < r.w; x++) {
      const sx = Math.min(w - 1.001, Math.max(0, (x + 0.5) / k - 0.5)), x0 = sx | 0, x1 = Math.min(w - 1, x0 + 1), ax = sx - x0;
      const light = (over[r0 + x0] * (1 - ax) + over[r0 + x1] * ax) * (1 - ay) + (over[r1 + x0] * (1 - ax) + over[r1 + x1] * ax) * ay;
      const i = (y * r.w + x) * 4;
      let low = 255, high = 0;
      for (let c = 0; c < 3; c++) {
        const v = ((r.data[i + c] - light) * 262) / Math.max(40, read(paper[c], sx, sy));
        out[i + c] = value[c] = v;
        if (v < low) low = v;
        if (v > high) high = v;
      }
      // On a dull background (metal, grey card) a coloured ink can be brighter than the "paper" in its own colour. Cut off
      // at white it would change hue, red to pink, so the whole colour comes down together.
      if (high > 255 && low < 200) { const q = 255 / high; for (let c = 0; c < 3; c++) out[i + c] = value[c] * q; low *= q; }
      // Nearly paper is paper.
      if (low > 226) { const t = Math.min(1, (low - 226) / 14); for (let c = 0; c < 3; c++) out[i + c] += (255 - out[i + c]) * t; }
      out[i + 3] = 255;
    }
  }
  return { w: r.w, h: r.h, data: out };
}

/**
 * Nudges photo `b`, already laid on `a`, into place piece by piece. One transform for the whole board leaves a few pixels
 * of error where few points matched or the board is not flat, and a line that is a few pixels out shows up twice.
 */
function settle(a: Float32Array, b: Float32Array, has: Float32Array, w: number, h: number): (x: number, y: number) => [number, number] {
  const edge = Math.max(w, h), cell = Math.max(24, Math.round(edge / 16)), reach = Math.max(4, Math.round(edge / 130));
  // Only detail counts: light and shade differ between the photos.
  const sharp = (v: Float32Array) => { const m = blur(v, w, h, Math.max(3, Math.round(edge / 150))); for (let p = 0; p < v.length; p++) m[p] = v[p] - m[p]; return m; };
  const A = sharp(a), B = sharp(b), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const found: ([number, number] | null)[] = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const o = cell >> 1, x0 = Math.max(reach, gx * cell - o), x1 = Math.min(w - reach, (gx + 1) * cell + o), y0 = Math.max(reach, gy * cell - o), y1 = Math.min(h - reach, (gy + 1) * cell + o);
    const score = (dx: number, dy: number, step: number) => {
      let ab = 0, aa = 0, bb = 0;
      for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const p = y * w + x, q = p + dy * w + dx; if (has[q] < 1) continue; ab += A[p] * B[q]; aa += A[p] * A[p]; bb += B[q] * B[q]; }
      return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
    };
    let best = 0, at: [number, number] = [0, 0];
    for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx += 2) { const s = score(dx, dy, 3); if (s > best) { best = s; at = [dx, dy]; } }
    const c = at; best = 0;
    for (let dy = Math.max(-reach, c[1] - 1); dy <= Math.min(reach, c[1] + 1); dy++) for (let dx = Math.max(-reach, c[0] - 1); dx <= Math.min(reach, c[0] + 1); dx++) { const s = score(dx, dy, 2); if (s > best) { best = s; at = [dx, dy]; } }
    found.push(best > 0.45 ? at : null);
  }
  // The middle value of the cells around: one cell fooled by a repeating pattern does not count.
  const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1] ?? 0;
  const gx = new Float32Array(gw * gh), gy = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let near: [number, number][] = [];
    for (let r = 1; r <= 3 && near.length < 3; r++) { near = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const f = x + i >= 0 && x + i < gw && y + j >= 0 && y + j < gh ? found[(y + j) * gw + x + i] : null; if (f) near.push(f); } }
    gx[y * gw + x] = mid(near.map((n) => n[0])); gy[y * gw + x] = mid(near.map((n) => n[1]));
  }
  const X: Grid = { gw, gh, size: cell, v: gx }, Y: Grid = { gw, gh, size: cell, v: gy };
  return (x, y) => [read(X, x, y), read(Y, x, y)];
}

/**
 * Several photos of the same board from different angles, best first. Each spot is taken from whichever photos have the
 * least light on it there. Judged over a small neighbourhood, not pixel by pixel, so that lines are taken whole from
 * one photo: picking the darker pixel each time thickens every line that is a hair out of place.
 */
export function mergeAngles(a: Raster, others: { raster: Raster; reg: Registration }[]): Raster {
  const { w, h } = a, n = w * h, R = Math.max(2, Math.round(Math.max(w, h) / 160));
  const lumOf = (r: Raster, gain = [1, 1, 1]) => { const v = new Float32Array(n); for (let p = 0, i = 0; p < n; p++, i += 4) v[p] = 0.299 * r.data[i] * gain[0] + 0.587 * r.data[i + 1] * gain[1] + 0.114 * r.data[i + 2] * gain[2]; return v; };
  const first = lumOf(a);
  const layers = [{ data: a.data as ArrayLike<number>, gain: [1, 1, 1], low: blur(first, w, h, R) }];
  for (const o of others) {
    const b = warp(o.raster, invertH(o.reg.h), w, h, false);
    // The exposure is matched on the darker half of the ratio, where neither photo has a reflection.
    const gain = [0, 1, 2].map((c) => {
      const q: number[] = [];
      for (let i = 0; i < b.data.length; i += 4 * 37) if (b.data[i + 3] && b.data[i + c] > 20) q.push(a.data[i + c] / b.data[i + c]);
      q.sort((x, y) => x - y);
      return q.length ? Math.min(3, Math.max(0.33, q[q.length >> 1])) : 1;
    });
    const cover = new Float32Array(n);
    for (let p = 0; p < n; p++) cover[p] = b.data[p * 4 + 3] ? 1 : 0;
    const move = settle(first, lumOf(b, gain), cover, w, h), src = b.data;
    b.data = new Uint8ClampedArray(n * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [dx, dy] = move(x, y), i = (y * w + x) * 4;
      const fx = Math.min(w - 1.001, Math.max(0, x + dx)), fy = Math.min(h - 1.001, Math.max(0, y + dy)), x0 = fx | 0, y0 = fy | 0, u = fx - x0, v = fy - y0, j = (y0 * w + x0) * 4, J = j + w * 4;
      if (!src[j + 3] || !src[j + 7] || !src[J + 3] || !src[J + 7]) continue;
      for (let c = 0; c < 3; c++) b.data[i + c] = (src[j + c] * (1 - u) + src[j + 4 + c] * u) * (1 - v) + (src[J + c] * (1 - u) + src[J + 4 + c] * u) * v;
      b.data[i + 3] = 255;
    }
    const lum = lumOf(b, gain);
    for (let p = 0; p < n; p++) { cover[p] = b.data[p * 4 + 3] ? 1 : 0; if (!cover[p]) lum[p] = 0; }
    const low = blur(lum, w, h, R), full = blur(cover, w, h, R);
    for (let p = 0; p < n; p++) low[p] = full[p] > 0.98 ? low[p] / full[p] : 1e6; // near this photo's edge it has no say
    layers.push({ data: b.data, gain, low });
  }
  // A little light is taken out of a single photo well enough. Only where the base has clearly more is another worth its softer lines.
  const SLACK = 12;
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    let least = Infinity;
    for (const l of layers) if (l.low[p] < least) least = l.low[p];
    let t = 0, x = 0, y = 0, z = 0;
    for (let k = 0; k < layers.length; k++) {
      const l = layers[k], d = (l.low[p] - least) / (k ? 5 : SLACK);
      if (d > 6) continue;
      // The base photo is preferred while it is as good as any: mixing photos softens the print.
      const q = Math.exp(-d * d) * (k ? 1 : 8);
      t += q; x += q * l.data[i] * l.gain[0]; y += q * l.data[i + 1] * l.gain[1]; z += q * l.data[i + 2] * l.gain[2];
    }
    out[i] = x / t; out[i + 1] = y / t; out[i + 2] = z / t; out[i + 3] = 255;
  }
  return { w, h, data: out };
}

