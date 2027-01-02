import { applyH, H, homographyLsq, invertH } from './homography';
import type { Registration } from './match';
import { isDark, Raster } from './raster';
import type { Px } from './types';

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

export type Grid = { gw: number; gh: number; size: number; v: Float32Array };

/** One value per cell of a coarse grid, read back smoothly. */
export function read(g: Grid, x: number, y: number): number {
  const fy = Math.min(g.gh - 1, Math.max(0, y / g.size - 0.5)), y0 = fy | 0, y1 = Math.min(g.gh - 1, y0 + 1), ay = fy - y0;
  const fx = Math.min(g.gw - 1, Math.max(0, x / g.size - 0.5)), x0 = fx | 0, x1 = Math.min(g.gw - 1, x0 + 1), ax = fx - x0;
  const a = y0 * g.gw, b = y1 * g.gw;
  return (g.v[a + x0] * (1 - ax) + g.v[a + x1] * ax) * (1 - ay) + (g.v[b + x0] * (1 - ax) + g.v[b + x1] * ax) * ay;
}

/** The grid read at every pixel at once: the same as `read`, without a call per pixel. */
function spread(g: Grid, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h), row = new Float32Array(g.gw), X = new Int32Array(w), X1 = new Int32Array(w), A = new Float32Array(w);
  for (let x = 0; x < w; x++) { const f = Math.min(g.gw - 1, Math.max(0, x / g.size - 0.5)); X[x] = f | 0; X1[x] = Math.min(g.gw - 1, X[x] + 1); A[x] = f - X[x]; }
  for (let y = 0, p = 0; y < h; y++) {
    const f = Math.min(g.gh - 1, Math.max(0, y / g.size - 0.5)), y0 = f | 0, a = y0 * g.gw, b = Math.min(g.gh - 1, y0 + 1) * g.gw, t = f - y0;
    for (let i = 0; i < g.gw; i++) row[i] = g.v[a + i] * (1 - t) + g.v[b + i] * t;
    for (let x = 0; x < w; x++, p++) { const l = row[X[x]]; out[p] = l + (row[X1[x]] - l) * A[x]; }
  }
  return out;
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

/** Mean over a square of side 2R+1, in two passes; at the edges, over what there is. No calls in the loops: it runs on every pixel many times. */
export function blur(v: Float32Array, w: number, h: number, R: number): Float32Array {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), kx = new Float64Array(w), sum = new Float64Array(w);
  for (let x = 0; x < w; x++) kx[x] = 1 / (Math.min(w - 1, x + R) - Math.max(0, x - R) + 1);
  for (let y = 0, row = 0; y < h; y++, row += w) {
    let t = 0;
    for (let x = 0; x < R && x < w; x++) t += v[row + x];
    for (let x = 0, p = row; x < w; x++, p++) { if (x + R < w) t += v[p + R]; if (x > R) t -= v[p - R - 1]; tmp[p] = t * kx[x]; }
  }
  for (let y = 0; y < R && y < h; y++) for (let x = 0, p = y * w; x < w; x++, p++) sum[x] += tmp[p];
  for (let y = 0, p = 0; y < h; y++) {
    const lead = y + R < h ? R * w : -1, trail = y > R ? (R + 1) * w : -1, k = 1 / (Math.min(h - 1, y + R) - Math.max(0, y - R) + 1);
    for (let x = 0; x < w; x++, p++) { let t = sum[x]; if (lead >= 0) t += tmp[p + lead]; if (trail >= 0) t -= tmp[p - trail]; sum[x] = t; out[p] = t * k; }
  }
  return out;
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

/**
 * A park map's grey roads and buildings can fill a whole neighbourhood of cells, and then pass for paper in poor light:
 * the roads vanish, and the greens beside them come out too light. But light falls evenly on a board, give or take a
 * slope. So a smooth surface is laid through all the cells, and where one is well below it although some of what is
 * uncoloured there is as bright as the surface, that is the paper and the rest is print. Nor is it shade if the
 * colours there are as bright as they are elsewhere.
 */
function levelOut(g: Grid, w: number, h: number, neutral: Uint8Array, lum: Float32Array, data: Raster['data'], sat: Float32Array) {
  const { gw, gh, size, v } = g, n = v.length, at = (i: number) => { const x = ((i % gw) + 0.5) / gw - 0.5, y = (((i / gw) | 0) + 0.5) / gh - 0.5; return [1, x, y, x * x, x * y, y * y]; };
  const weight = new Float32Array(n).fill(1), fit = new Float32Array(n);
  for (let round = 0; round < 12; round++) {
    // Least squares, with less and less say for the cells that do not go along.
    const M = Array.from({ length: 6 }, () => new Float64Array(7));
    for (let i = 0; i < n; i++) { const a = at(i), t = Math.log(Math.max(20, v[i])); for (let r = 0; r < 6; r++) { for (let c = 0; c < 6; c++) M[r][c] += weight[i] * a[r] * a[c]; M[r][6] += weight[i] * a[r] * t; } }
    for (let r = 0; r < 6; r++) { M[r][r] += 1e-3 * n * (r ? 1 : 0) + 1e-9; }
    for (let c = 0; c < 6; c++) { let b = c; for (let r = c + 1; r < 6; r++) if (Math.abs(M[r][c]) > Math.abs(M[b][c])) b = r; [M[c], M[b]] = [M[b], M[c]]; for (let r = 0; r < 6; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 7; k++) M[r][k] -= f * M[c][k]; } }
    for (let i = 0; i < n; i++) { const a = at(i); let t = 0; for (let r = 0; r < 6; r++) t += (a[r] * M[r][6]) / M[r][r]; fit[i] = Math.exp(t); const off = Math.log(Math.max(20, v[i])) - t; weight[i] = 1 / (1 + (off / (off < 0 ? 0.04 : 0.08)) ** 2); }
  }
  const light = new Uint32Array(n), all = new Uint32Array(n);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const p = y * w + x, i = ((y / size) | 0) * gw + ((x / size) | 0); if (!neutral[p]) continue; if (lum[p] > 0.35 * fit[i]) all[i]++; if (Math.abs(lum[p] - fit[i]) < 0.07 * fit[i]) light[i]++; }
  // Each colour's usual brightness, as a share of the paper's; and how bright the colours of each cell are compared with that.
  const hue = (p: number) => { const a = data[p * 4], b = data[p * 4 + 1], c = data[p * 4 + 2], t = a + b + c + 1; return ((32 * a) / t | 0) * 32 + ((32 * c) / t | 0); }, usual = new Map<number, Uint32Array>(), sum = new Float32Array(n), num = new Uint32Array(n);
  const colours = (each: (p: number, i: number, k: number, share: number) => void) => { for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const p = y * w + x, i = ((y / size) | 0) * gw + ((x / size) | 0); if (!neutral[p] && sat[p] > 0.25 * lum[p]) each(p, i, hue(p), lum[p] / fit[i]); } };
  colours((_p, _i, k, share) => { let q = usual.get(k); if (!q) usual.set(k, (q = new Uint32Array(101))); q[Math.min(99, (share * 66) | 0)]++; q[100]++; });
  const mid = new Map([...usual].filter(([, q]) => q[100] > 0.001 * w * h).map(([k, q]) => { let t = 0, j = 0; while (t + q[j] < q[100] / 2) t += q[j++]; return [k, (j + 0.5) / 66]; }));
  colours((_p, i, k, share) => { const m = mid.get(k); if (m) { sum[i] += Math.min(1.3, share / m); num[i]++; } });
  for (let i = 0; i < n; i++) if (v[i] < 0.93 * fit[i] && (light[i] > 0.12 * all[i] || all[i] < 0.005 * size * size || (num[i] > 0.05 * size * size && sum[i] > 0.94 * num[i]))) v[i] = fit[i];
}

/** The reflection's strength at every pixel of a small copy, and the level the bare paper has there, per channel. */
function measureLight(r: Raster, matte = false, pale = false): { over: Float32Array; paper: Float32Array[] } {
  const { w, h, data } = r, n = w * h;
  const lum = new Float32Array(n), sat = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const a = data[i], b = data[i + 1], c = data[i + 2];
    lum[p] = 0.299 * a + 0.587 * b + 0.114 * c;
    sat[p] = Math.max(a, b, c) - Math.min(a, b, c);
  }
  // Bright and hardly coloured compared with its surroundings: paper, with or without a reflection on it. The tint of
  // the light itself is judged against the paper's own.
  const top = percentileGrid(w, h, 10, 0.9, (p) => lum[p]), topAt = spread(top, w, h);
  const isPaper = new Uint8Array(n);
  // The usual tint of bright, hardly coloured pixels is the paper's (blue in the shade, yellow with age).
  const tint = [0, 2].map((c) => {
    const q: number[] = [];
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const p = y * w + x; if (lum[p] > 0.8 * topAt[p] && sat[p] < 0.2 * lum[p] + 14) q.push(data[p * 4 + c] / Math.max(1, data[p * 4 + 1])); }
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
  if (pale) levelOut(bare, w, h, neutral, lum, data, sat);
  const bareAt = spread(bare, w, h);
  for (let p = 0; p < n; p++) if (neutral[p] && lum[p] > 0.86 * bareAt[p]) isPaper[p] = 1;
  // Bare paper is the darker part of it: the rest has light on top.
  const paper = [0, 1, 2].map((c) => spread(percentileGrid(w, h, 14, 0.25, (p) => (isPaper[p] ? data[p * 4 + c] : -1)), w, h)), [P0, P1, P2] = paper;
  // A pale wash that fills a whole cell is not the paper there: paper has the same tint all over the board, give or take the light.
  if (pale) for (let p = 0; p < n; p++) { const a = P1[p] * tint[0], b = P1[p] * tint[1]; P0[p] = Math.min(1.04 * a, Math.max(0.96 * a, P0[p])); P2[p] = Math.min(1.04 * b, Math.max(0.96 * b, P2[p])); }

  if (matte) return { over: new Float32Array(n), paper };

  // Inks: pixels grouped by the differences between their channels, once the paper is made neutral.
  const STEP = 14, SIDE = 40, OFF = SIDE >> 1, bin = new Int16Array(n).fill(-1), level = new Float32Array(n), lamp = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const kr = PAPER / Math.max(40, P0[p]), kg = PAPER / Math.max(40, P1[p]), kb = PAPER / Math.max(40, P2[p]);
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
  // A pale ink can have the same differences as a dark one (a beach and a brown trail) and then looks like the dark one under a
  // strong light. But light does not stop at the edge of an area: if what lies right round it, in other inks, has none, this has none either.
  const seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (seen[s] || !known[s] || over[s] < 40 || isPaper[s]) continue;
    const piece = [s], beside: number[] = []; let same = 0; seen[s] = 1;
    for (let i = 0; i < piece.length; i++) {
      const p = piece[i], x = p % w;
      for (const d of [-1, 1, -w, w]) for (let t = 1, q = p + d; t < 9 && q >= 0 && q < n && (d === w || d === -w || Math.abs((q % w) - x) < 9); t++, q += d) {
        if (!known[q]) continue;
        const kindred = kin(p, q);
        if (kindred && over[q] >= 40) { if (!seen[q]) { seen[q] = 1; piece.push(q); } } else if (kindred) same++; else beside.push(over[q]);
        break;
      }
    }
    if (piece.length < 12 || beside.length < 2 * same + 8) continue;
    const mid = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1], out = mid(beside), own = mid(piece.map((p) => over[p]));
    if (out < 0.35 * own) for (const p of piece) over[p] = Math.min(over[p], out);
  }
  // What stands on unknown ground (lettering, grey lines) takes the light measured around it.
  const R = Math.max(2, Math.round(Math.max(w, h) / 220));
  const near = blur(over, w, h, R), nk = blur(known, w, h, R), wide = blur(over, w, h, R * 4), wk = blur(known, w, h, R * 4);
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) out[p] = (known[p] ? over[p] : nk[p] > 0.12 ? near[p] / nk[p] : wk[p] > 0.02 ? wide[p] / wk[p] : 0) / lamp[p];
  return { over: out, paper };
}

/** Share of a board, given straight on, that lies under a reflection strong enough to hide print: worth another photo from the side. */
export function shine(r: Raster, pale = false): number {
  const { small } = shrink(r, WORK), { over, paper } = measureLight(small, false, pale);
  // How bright blank paper looks at each spot. A large reflection passes for bright paper, so the whole board is the measure.
  const light = over.map((v, p) => v + paper[1][p]), usual = light.slice().sort()[light.length >> 2];
  let n = 0;
  for (let p = 0; p < light.length; p++) if (light[p] > 1.22 * usual || over[p] > 0.4 * paper[1][p] || (usual < 235 && Math.min(small.data[p * 4], small.data[p * 4 + 1], small.data[p * 4 + 2]) > 249)) n++;
  return n / light.length;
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
  // A photo keeps colour far coarser than light, so round small coloured print the two do not match: read pixel by pixel, a
  // red letter comes out red in places and grey in others. Which colour a mark has is asked of all the light close by.
  const f = Math.max(1, Math.max(r.w, r.h) / LINES), tw = Math.floor(r.w / f), th = Math.floor(r.h / f), hop = Math.max(1, Math.round(f)), tint = [0, 1, 2].map(() => new Float32Array(tw * th));
  for (let y = 0, p = 0; y < th; y++) for (let x = 0; x < tw; x++, p++) {
    let a = 0, b = 0, c = 0;
    const X = Math.min(r.w - hop, Math.floor(x * f)), Y = Math.min(r.h - hop, Math.floor(y * f)), q = Math.min(h - 1, Math.floor(Y / k)) * w + Math.min(w - 1, Math.floor(X / k)), F = floor.map((g) => g.v[Math.min(g.gh - 1, Math.floor(q / w / g.size)) * g.gw + Math.min(g.gw - 1, Math.floor((q % w) / g.size))]);
    for (let j = 0; j < hop; j++) for (let i = 0, o = ((Y + j) * r.w + X) * 4; i < hop; i++, o += 4) { a += r.data[o] - F[0]; b += r.data[o + 1] - F[1]; c += r.data[o + 2] - F[2]; }
    const m = 1 / (hop * hop), hi = Math.max(a, b, c) * m;
    if (hi < 12) continue;
    tint[0][p] = Math.max(0, a * m) * hi; tint[1][p] = Math.max(0, b * m) * hi; tint[2][p] = Math.max(0, c * m) * hi;
  }
  const [T0, T1, T2] = tint.map((v) => blur(v, tw, th, Math.max(1, Math.round(1.5 / Math.sqrt(f)))));
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const i = (y * r.w + x) * 4, sx = x / k, sy = y / k;
    const span = Math.max(0.7 * usual, Math.min(1.6 * usual, read(lift, sx, sy) - read(base, sx, sy)));
    const a = r.data[i] - read(floor[0], sx, sy), b = r.data[i + 1] - read(floor[1], sx, sy), c = r.data[i + 2] - read(floor[2], sx, sy);
    const L = 0.299 * a + 0.587 * b + 0.114 * c, g = 255 / span;
    // Printed as ink on paper: light turned over, colours kept.
    const t = Math.max(0, L * g - 40) * (255 / 215), hi = Math.max(a, b, c), n = Math.min(th - 1, Math.floor(y / f)) * tw + Math.min(tw - 1, Math.floor(x / f)), H = Math.max(T0[n], T1[n], T2[n]), tone = H > 0 ? 1 - Math.min(T0[n], T1[n], T2[n]) / H : 0, colour = tone > 0.33;
    if (colour) {
      // Its own hue on white, as strong as the mark is bright, so that small letters stay letters. What is whiter than its surroundings is a white figure on a coloured sign.
      const own = hi > 0 ? 1 - Math.max(0, Math.min(a, b, c)) / hi : 0, figure = hi * g > 110 ? Math.max(0, Math.min(1, (1 - own / tone - 0.2) * 2.2)) : 0;
      const s = Math.max(0, Math.min(1, (hi * g - 45) / 140)) * (1 - figure), m = 205 / H;
      out[i] = 255 * (1 - s) + T0[n] * m * s; out[i + 1] = 255 * (1 - s) + T1[n] * m * s; out[i + 2] = 255 * (1 - s) + T2[n] * m * s;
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

/** Where the lines are, on a copy small enough to search: how much each needs darkening, and 0 where there is no line. */
export type Lines = { w: number; h: number; k: number; gain: Float32Array };
const LINES = 1600;

/**
 * Finds what is drawn before anything is whitened. A thin wall photographed from a step away is a pale grey thread hardly
 * darker than the paper, and by its darkness alone it would go the way of shade and smudges. What gives it away is that the
 * paper on BOTH sides of it is lighter, for a good length. `level` is how light each pixel is once the paper is at 255.
 */
function findLines(level: Float32Array, colour: Float32Array, w: number, h: number, k: number, lift: number): Lines {
  const n = w * h, edge = Math.max(w, h), ridge = new Float32Array(n), M = 7;
  // The grain of the print or the metal: what neighbouring pixels differ by where nothing is drawn.
  const grain = spread(percentileGrid(w, h, 14, 0.75, (p) => (p + 3 < n ? Math.min(255, Math.abs(level[p] - level[p + 3]) * 4) : 0)), w, h);
  for (let y = M; y < h - M; y++) for (let p = y * w + M, end = p + w - 2 * M; p < end; p++) {
    const v = level[p];
    if (v > 250) continue;
    let best = 0;
    for (let s = 2; s <= 6; s += 2) {
      const d = s * w;
      let m = level[p - s] < level[p + s] ? level[p - s] : level[p + s]; if (m - v > best) best = m - v;
      m = level[p - d] < level[p + d] ? level[p - d] : level[p + d]; if (m - v > best) best = m - v;
      m = level[p - d - s] < level[p + d + s] ? level[p - d - s] : level[p + d + s]; if (m - v > best) best = m - v;
      m = level[p - d + s] < level[p + d - s] ? level[p - d + s] : level[p + d - s]; if (m - v > best) best = m - v;
    }
    ridge[p] = best;
  }
  // Follow each line from where it is plain to where it is faint. Long, or plain: a line. Short and faint: a speck.
  const seen = new Uint8Array(n), gain = new Float32Array(n), stack: number[] = [], blob: number[] = [], long = Math.max(14, edge * 0.02);
  for (let s = 0; s < n; s++) {
    if (seen[s] || ridge[s] < Math.max(8, 1.5 * grain[s])) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, peak = 0;
    blob.length = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      blob.push(p); if (ridge[p] > peak) peak = ridge[p];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) { const q = p + dy + dx; if (!seen[q] && ridge[q] > Math.max(5, 0.8 * grain[q])) { seen[q] = 1; stack.push(q); } }
    }
    const size = Math.max(x1 - x0, y1 - y0);
    if (size < long && peak < Math.max(38, 3 * grain[s])) continue;
    if (size < 2 * long && peak < 3 * grain[s]) continue; // the brushing of metal runs in short streaks
    for (const p of blob) gain[p] = 1;
  }
  // A faint line is brought up to print strength by its darkest part nearby, so that its soft edges stay soft. Beside
  // something printed boldly, what is faint is its fringe and not a line.
  const out = new Float32Array(n), dark = new Float32Array(n), FAR = 5;
  for (let p = 0; p < n; p++) if (gain[p]) dark[p] = 255 - level[p];
  const near2 = widest(dark, w, h, 2), near5 = widest(dark, w, h, FAR), bold = widest(colour, w, h, 13);
  for (let y = 1; y < h - 1; y++) for (let p = y * w + 1, end = p + w - 2; p < end; p++) {
    if (!near2[p] || !(gain[p] || gain[p - 1] || gain[p + 1] || gain[p - w] || gain[p + w])) continue;
    if (near5[p] > 110 && near2[p] < 0.45 * near5[p]) continue;
    if (near2[p] > 130 || (bold[p] && near2[p] < 60)) continue; // a photo's compression scatters colour round bold print
    out[p] = Math.max(1, Math.min(lift, 185 / near2[p]));
  }
  return { w, h, k, gain: out };
}

/** The largest value within a square of side 2R+1. */
function widest(v: Float32Array, w: number, h: number, R: number): Float32Array {
  const pass = (src: Float32Array, step: number, len: number, lines: number, hop: number) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < lines; j++) for (let i = 0, p = j * hop; i < len; i++, p += step) {
      const q = src[p];
      if (q) for (let d = Math.max(-R, -i), e = Math.min(R, len - 1 - i); d <= e; d++) if (out[p + d * step] < q) out[p + d * step] = q;
    }
    return out;
  };
  return pass(pass(v, 1, w, h, w), w, h, w, 1);
}

export type CleanOptions = { /** A white-on-black board. Found by looking, if not said. */ dark?: boolean; /** The board does not shine: leave out the search for reflections. */ matte?: boolean; /** Printed with pale lines on purpose (a park sign's grey roads): keep them, but no darker than they are. */ pale?: boolean };

/**
 * A clean print of a photographed board, in two halves: everything is measured on small copies first, then the picture itself
 * is done, all at once or a strip at a time. Lines first; then reflections and shade out; then what is nearly paper, and
 * is not a line, turns pure white.
 */
export function cleaner(r: Raster, opts: CleanOptions = {}): { strip: (y0: number, y1: number, out: Uint8ClampedArray, at: number) => void } {
  const { small, k } = shrink(r, WORK), { over, paper } = measureLight(small, opts.matte, opts.pale), { w, h } = small, src = r.data, W = r.w;
  const [K0, K1, K2] = paper.map((v) => v.map((q) => 262 / Math.max(40, q)));
  const f = Math.max(1, Math.max(r.w, r.h) / LINES), lw = Math.floor(r.w / f), lh = Math.floor(r.h / f), level = new Float32Array(lw * lh), colour = new Float32Array(lw * lh), dark = opts.pale ? [0, 1, 2, 3].map(() => new Float32Array(lw * lh)) : null, step = Math.max(1, Math.round(f));
  for (let y = 0, p = 0; y < lh; y++) {
    const Y = Math.min(r.h - step, Math.floor(y * f)), sy = Math.min(h - 1, Math.floor((Y + 0.5) / k)) * w;
    for (let x = 0; x < lw; x++, p++) {
      const X = Math.min(W - step, Math.floor(x * f)), q = sy + Math.min(w - 1, Math.floor((X + 0.5) / k));
      let a = 0, b = 0, c = 0;
      for (let j = 0; j < step; j++) for (let i = 0, o = ((Y + j) * W + X) * 4; i < step; i++, o += 4) { a += src[o]; b += src[o + 1]; c += src[o + 2]; }
      const m = 1 / (step * step), l = over[q], v0 = (a * m - l) * K0[q], v1 = (b * m - l) * K1[q], v2 = (c * m - l) * K2[q];
      let low = v0 < v1 ? v0 : v1; if (v2 < low) low = v2;
      level[p] = low > 255 ? 255 : low < 0 ? 0 : low;
      const high = Math.max(v0, v1, v2) - low;
      if (high > 90) colour[p] = high;
      if (dark && high + low < 125) { dark[0][p] = 1; dark[1][p] = v0; dark[2][p] = v1; dark[3][p] = v2; }
    }
  }
  // Black or a dark green? One pixel cannot say, a photo's colours being so noisy; the dark ones around it together can.
  const black = dark && new Uint8Array(lw * lh);
  if (dark && black) {
    const [n, a, b, c] = dark.map((v) => blur(v, lw, lh, 5));
    for (let p = 0; p < black.length; p++) if (n[p] > 0.01) { const m = 1 / n[p], hi = Math.max(a[p], b[p], c[p]) * m; if (hi - Math.min(a[p], b[p], c[p]) * m < 5 + 0.1 * hi) black[p] = 1; }
  }
  const lines = findLines(level, colour, lw, lh, f, opts.pale ? 1 : 4), gain = lines.gain;
  // Close lines (stairs, an escalator) look like light shade on a small or soft photo. A patch that is grey all over is something, not paper.
  const grey = new Float32Array(lw * lh);
  if (!opts.pale) { for (let p = 0; p < grey.length; p++) grey[p] = level[p] < 232 ? 1 : 0; grey.set(blur(grey, lw, lh, Math.max(3, Math.round(0.004 * Math.max(lw, lh))))); }
  // Where each column falls in the small copies.
  const X = new Int32Array(W), A = new Float32Array(W), N = new Int32Array(W), L = new Int32Array(W);
  for (let x = 0; x < W; x++) { const g = Math.min(w - 1.001, Math.max(0, (x + 0.5) / k - 0.5)); X[x] = g | 0; A[x] = g - X[x]; N[x] = Math.min(w - 1, Math.round(g)); L[x] = Math.min(lw - 1, Math.floor(x / f)); }
  const strip = (y0: number, y1: number, out: Uint8ClampedArray, at: number) => {
    for (let y = y0, i = y0 * W * 4, o = at; y < y1; y++) {
      const sy = Math.min(h - 1.001, Math.max(0, (y + 0.5) / k - 0.5)), t0 = sy | 0, ay = sy - t0, r0 = t0 * w, r1 = Math.min(h - 1, t0 + 1) * w, near = Math.min(h - 1, Math.round(sy)) * w, row = Math.min(lh - 1, Math.floor(y / f)) * lw;
      for (let x = 0; x < W; x++, i += 4, o += 4) {
        const a = r0 + X[x], b = r1 + X[x], u = A[x], q = near + N[x];
        const o0 = over[a], o1 = over[a + 1], o2 = over[b], o3 = over[b + 1], light = o0 || o1 || o2 || o3 ? (o0 + (o1 - o0) * u) * (1 - ay) + (o2 + (o3 - o2) * u) * ay : 0;
        let v0 = (src[i] - light) * K0[q], v1 = (src[i + 1] - light) * K1[q], v2 = (src[i + 2] - light) * K2[q];
        let low = v0 < v1 ? v0 : v1; if (v2 < low) low = v2;
        out[o + 3] = 255;
        const g = gain[row + L[x]];
        let high = v0 > v1 ? v0 : v1; if (v2 > high) high = v2;
        // On a map in colours, a pale wash (a beach, a neighbouring park) means something: only what has no colour is paper.
        const wash = opts.pale ? high - low > 13 : grey[row + L[x]] > 0.6;
        // Nearly paper is paper, unless it is part of a line.
        if (low >= (g || wash ? 249 : 240)) { out[o] = out[o + 1] = out[o + 2] = 255; continue; }
        // And only what is black already is printed black; browns, dark greens and greys stay what they are.
        if (black && high < 125 && high - low < 40 && black[row + L[x]]) { const d = high <= 85 ? 0 : (high - 85) / 40; out[o] = v0 * d; out[o + 1] = v1 * d; out[o + 2] = v2 * d; continue; }
        // On a dull background (metal, grey card) a coloured ink can be brighter than the "paper" in its own colour. Cut off
        // at white it would change hue, red to pink, so the whole colour comes down together.
        if (high > 255 && low < 200) { const d = 255 / high; v0 *= d; v1 *= d; v2 *= d; }
        // No further than its strongest ink goes: past that a thin red line would turn black.
        if (g > 1) { const e = Math.max(1, Math.min(g, 235 / (255 - low))); v0 = 255 - (255 - v0) * e; v1 = 255 - (255 - v1) * e; v2 = 255 - (255 - v2) * e; }
        else if (!g && !wash && low > 226) { const t = (low - 226) / 14; if (v0 < 255) v0 += (255 - v0) * t; if (v1 < 255) v1 += (255 - v1) * t; if (v2 < 255) v2 += (255 - v2) * t; }
        out[o] = v0; out[o + 1] = v1; out[o + 2] = v2;
      }
    }
  };
  return { strip };
}

/** A clean print of a photographed board: reflections and shade removed, paper pure white. Boards in white on black come out as black on white. */
export function cleanPrint(r: Raster, dark = isDark(r), opts: CleanOptions = {}): Raster {
  if (dark) return cleanDark(r);
  const out = new Uint8ClampedArray(r.data.length);
  cleaner(r, opts).strip(0, r.h, out, 0);
  return { w: r.w, h: r.h, data: out };
}

/**
 * How much brighter one photo is than another, colour by colour, from pairs of the same spot on both. The brighter a spot,
 * the more it counts: the sea on a sign has next to no red in it, and what little there is differs several times over between
 * two photos without saying anything about the light. One camera does not change its colours by much from one photo to the next.
 */
export function exposure(pairs: [number, number][][]): [number, number, number] {
  const g = pairs.map((l) => {
    const v = l.filter(([a, b]) => a > 20 && b > 20).map(([a, b]) => [a / b, Math.min(a, b) ** 2]).sort((p, q) => p[0] - q[0]), half = v.reduce((t, p) => t + p[1], 0) / 2;
    if (v.length < 30) return 0;
    let t = 0, i = 0;
    while (i < v.length - 1 && (t += v[i][1]) < half) i++;
    return Math.min(3, Math.max(0.33, v[i][0]));
  }), mid = [...g].sort((p, q) => p - q)[1] || g.find((v) => v > 0) || 1;
  return g.map((v) => (v ? Math.min(1.25 * mid, Math.max(0.8 * mid, v)) : mid)) as [number, number, number];
}

/** Grey copy at 1/k size, by averaging. */
export function greyAt(r: Raster, k: number): { w: number; h: number; v: Float32Array } {
  const w = Math.max(1, Math.floor(r.w / k)), h = Math.max(1, Math.floor(r.h / k)), v = new Float32Array(w * h), s = r.data, f = 1 / (k * k);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let t = 0;
    for (let j = 0; j < k; j++) { let i = ((y * k + j) * r.w + x * k) * 4; for (let q = 0; q < k; q++, i += 4) t += 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2]; }
    v[y * w + x] = t * f;
  }
  return { w, h, v };
}

export type Shift = (x: number, y: number) => { x: number; y: number };
/**
 * Calls `each` for every pixel of a w x h picture with its place in another. The place is worked out exactly at the corners
 * of small blocks and evenly in between, which is a hundred times less work and never more than a hair off.
 */
export function eachPlace(w: number, h: number, to: Shift, each: (p: number, x: number, y: number) => void, want?: (x0: number, y0: number, x1: number, y1: number) => boolean) {
  const B = 16;
  for (let y0 = 0; y0 < h; y0 += B) for (let x0 = 0; x0 < w; x0 += B) {
    const x1 = Math.min(w, x0 + B), y1 = Math.min(h, y0 + B);
    if (want && !want(x0, y0, x1, y1)) continue;
    const a = to(x0, y0), b = to(x0 + B, y0), c = to(x0, y0 + B), d = to(x0 + B, y0 + B);
    for (let y = y0; y < y1; y++) {
      const t = (y - y0) / B, lx = a.x + (c.x - a.x) * t, ly = a.y + (c.y - a.y) * t, sx = (b.x + (d.x - b.x) * t - lx) / B, sy = (b.y + (d.y - b.y) * t - ly) / B;
      for (let x = x0, p = y * w + x0, X = lx, Y = ly; x < x1; x++, p++, X += sx, Y += sy) each(p, X, Y);
    }
  }
}

/** A grey picture seen through `to`, and which of its pixels the other picture covers. */
export function lay(g: { w: number; h: number; v: Float32Array }, w: number, h: number, to: Shift): { v: Float32Array; has: Float32Array } {
  const v = new Float32Array(w * h), has = new Float32Array(w * h), s = g.v, gw = g.w, X = gw - 1, Y = g.h - 1;
  eachPlace(w, h, to, (p, x, y) => {
    if (!(x >= 0 && y >= 0 && x < X && y < Y)) return;
    const x0 = x | 0, y0 = y | 0, u = x - x0, t = y - y0, i = y0 * gw + x0;
    v[p] = (s[i] * (1 - u) + s[i + 1] * u) * (1 - t) + (s[i + gw] * (1 - u) + s[i + gw + 1] * u) * t;
    has[p] = 1;
  });
  return { v, has };
}

/**
 * How far photo `b`, already laid on `a`, is out of place, piece by piece. One transform for the whole board leaves a few
 * pixels of error where few points matched or the board is not flat, and a line that is a few pixels out shows up twice.
 */
export function settle(a: Float32Array, b: Float32Array, has: Float32Array, w: number, h: number): Shift & { trust: Grid } {
  const edge = Math.max(w, h), cell = Math.max(24, Math.round(edge / 16)), { found, gw, gh, sure } = offsets(a, b, has, w, h, cell, Math.max(3, Math.round(edge / 130)));
  // The middle value of the cells around: one cell fooled by a repeating pattern does not count.
  const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1] ?? 0;
  const gx = new Float32Array(gw * gh), gy = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let near: [number, number][] = [];
    for (let r = 1; r <= 3 && near.length < 3; r++) { near = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const f = x + i >= 0 && x + i < gw && y + j >= 0 && y + j < gh ? found[(y + j) * gw + x + i] : null; if (f) near.push(f); } }
    gx[y * gw + x] = mid(near.map((n) => n[0])); gy[y * gw + x] = mid(near.map((n) => n[1]));
  }
  const X: Grid = { gw, gh, size: cell, v: gx }, Y: Grid = { gw, gh, size: cell, v: gy };
  return Object.assign((x: number, y: number) => ({ x: read(X, x, y), y: read(Y, x, y) }), { trust: { gw, gh, size: cell, v: sure } });
}

/** Cell by cell, how far `b` is out of place on `a`, where there is enough to tell. `sure`: 0 where both show something and it is not the same. */
function offsets(a: Float32Array, b: Float32Array, has: Float32Array, w: number, h: number, cell: number, reach: number) {
  const edge = Math.max(w, h);
  // Only detail counts: light and shade differ between the photos.
  const sharp = (v: Float32Array) => { const m = blur(v, w, h, Math.max(3, Math.round(edge / 150))); for (let p = 0; p < v.length; p++) m[p] = v[p] - m[p]; return m; };
  const A = sharp(a), B = sharp(b), gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), sure = new Float32Array(gw * gh).fill(1);
  const found: ([number, number] | null)[] = [], at = new Int32Array(1200);
  const tell = (V: Float32Array) => { const most = Array.from(V, Math.abs).filter((_, i) => i % 61 === 0).sort((x, y) => x - y); return Math.max(3, most[Math.floor(most.length * 0.7)] ?? 3); }, telling = tell(A), tellingB = tell(B);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const o = cell >> 1, x0 = Math.max(reach + 1, gx * cell - o), x1 = Math.min(w - reach - 1, (gx + 1) * cell + o), y0 = Math.max(reach + 1, gy * cell - o), y1 = Math.min(h - reach - 1, (gy + 1) * cell + o);
    // Only places with something on them can tell: lines, and the paper right beside them.
    let n = 0, seen = 0, also = 0;
    for (let y = y0; y < y1; y++) for (let x = x0 + (y & 1); x < x1; x += 2) { const p = y * w + x; if (!has[p]) continue; if (Math.abs(B[p]) > 2 * tellingB) also++; if (Math.abs(A[p]) > telling) { if (n < at.length) at[n++] = p; else at[(seen * 7919) % n] = p; seen++; } }
    if (n < 40) { found.push(null); continue; }
    const score = (dx: number, dy: number, every = 1) => {
      let ab = 0, aa = 0, bb = 0;
      const m = dy * w + dx;
      for (let i = 0; i < n; i += every) { const p = at[i], u = A[p], v = B[p + m]; ab += u * v; aa += u * u; bb += v * v; }
      return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
    };
    let best = 0, bx = 0, by = 0; const every = reach > 8 ? 3 : 1;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) { const s = score(dx, dy, every); if (s > best) { best = s; bx = dx; by = dy; } }
    if (every > 1) best = score(bx, by);
    if (best < 0.45) { if (best < 0.33 && also > 40) sure[gy * gw + gx] = 0; found.push(null); continue; }
    // Between whole pixels: the top of the curve through the three best.
    const top = (l: number, r: number) => { const k = l - 2 * best + r; return k < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / k)) : 0; };
    found.push([bx + top(score(bx - 1, by), score(bx + 1, by)), by + top(score(bx, by - 1), score(bx, by + 1))]);
  }
  return { found, gw, gh, sure };
}

/**
 * One transform for the whole board, corrected with the whole board. It was found from the spots that stood out, mostly on the
 * map itself; drawn out from there to a title at the top it can be far off. Here every part that shows something has a say.
 * `h`: from `a` to `b`, both in pixels of the copies given.
 */
export function realign(a: { v: Float32Array; w: number; h: number }, b: { v: Float32Array; w: number; h: number }, h: H): H {
  // On copies of about 400 pixels a search of 16 covers an error of 4% of the board.
  const s = Math.max(1, Math.max(a.w, a.h) / 420), w = Math.round(a.w / s), t = Math.round(a.h / s), cell = 28;
  const small = (r: typeof a, W: number, H_: number) => { const o = new Float32Array(W * H_), kx = r.w / W, ky = r.h / H_; for (let y = 0; y < H_; y++) for (let x = 0; x < W; x++) { let v = 0, n = 0; for (let Y = Math.floor(y * ky); Y < Math.min(r.h, (y + 1) * ky); Y++) for (let X = Math.floor(x * kx); X < Math.min(r.w, (x + 1) * kx); X++) { v += r.v[Y * r.w + X]; n++; } o[y * W + x] = n ? v / n : 0; } return o; };
  const A = small(a, w, t), bw = Math.max(2, Math.round(b.w / s)), bh = Math.max(2, Math.round(b.h / s)), B = { v: small(b, bw, bh), w: bw, h: bh }, kx = b.w / bw, ky = b.h / bh;
  let now = h;
  for (const reach of [16, 7]) {
    const go = (x: number, y: number) => applyH(now, { x: (x + 0.5) * s, y: (y + 0.5) * s }), l = lay(B, w, t, (x, y) => { const q = go(x, y); return { x: q.x / kx - 0.5, y: q.y / ky - 0.5 }; });
    const { found, gw } = offsets(A, l.v, l.has, w, t, cell, reach), from: Px[] = [], to: Px[] = [];
    found.forEach((f, i) => { if (!f) return; const x = ((i % gw) + 0.5) * cell, y = (Math.floor(i / gw) + 0.5) * cell; if (x >= w || y >= t) return; from.push({ x: (x + 0.5) * s, y: (y + 0.5) * s }); to.push(go(x + f[0], y + f[1])); });
    if (from.length < 12) return now;
    // Fitted to all, then to those that agree.
    let use = from.map((_, i) => i), fit: H | null = null;
    for (const share of [0.7, 0.8, 0.85, 1]) {
      fit = homographyLsq(use.map((i) => from[i]), use.map((i) => to[i]));
      if (!fit) return now;
      const off = from.map((p, i) => { const q = applyH(fit!, p); return Math.hypot(q.x - to[i].x, q.y - to[i].y) / kx; }), limit = Math.max(1.2, [...off].sort((p, q) => p - q)[Math.floor((off.length - 1) * Math.min(share, 0.85))] * (share === 1 ? 1.5 : 1));
      use = use.length && share === 1 ? use : from.map((_, i) => i).filter((i) => off[i] <= limit);
      if (use.length < 10) return now;
    }
    // Taken only if it lines up more of the board than before.
    const good = (m: H) => from.filter((p, i) => { const q = applyH(m, p); return Math.hypot(q.x - to[i].x, q.y - to[i].y) / kx < 1.5; }).length;
    if (good(fit!) > good(now)) now = fit!;
  }
  return now;
}

/**
 * Several photos of the same board from different angles, best first. Each spot is taken from whichever photos have the
 * least light on it there. Judged over a small neighbourhood, not pixel by pixel, so that lines are taken whole from
 * one photo: picking the darker pixel each time thickens every line that is a hair out of place.
 *
 * The deciding is done on small copies. At full size only the parts where another photo is really used are worked on.
 */
export type Layer = { /** From a pixel of the base to one of this photo. */ to: Shift; gain: number[]; /** How much of the picture comes from it, on the small copy. */ share: Float32Array };
export function weighAngles(a: Raster, others: { raster: Raster; reg: Pick<Registration, 'h'> }[]): { k: number; sw: number; sh: number; layers: Layer[] } {
  const { w, h } = a, edge = Math.max(w, h), half = edge > 700 ? 2 : 1, k = half * (edge > 700 ? 2 : 1); // k: size of the copy that decides
  const fine = greyAt(a, half), rough = greyAt(a, k), sw = rough.w, sh = rough.h, R = Math.max(1, Math.round(edge / 160 / k));
  const base = blur(rough.v, sw, sh, R);
  const layers: (Layer & { low: Float32Array })[] = [];
  for (const { raster: b, reg } of others) {
    const g = greyAt(b, half), scale = (m: H, from: number, to: number): H => m.map((v, i) => v * (i % 3 < 2 ? from : 1) / (i < 6 ? to : 1)) as H;
    // From a pixel of the base to one of this photo; worked on in the copies' pixels.
    const H = scale(realign(fine, g, scale(invertH(reg.h), half, half)), 1 / half, 1 / half);
    const straight = (x: number, y: number) => { const q = H[6] * x + H[7] * y + H[8]; return { x: (H[0] * x + H[1] * y + H[2]) / q, y: (H[3] * x + H[4] * y + H[5]) / q }; };
    /** From pixel numbers in a copy of `a` at 1/s size to those in a copy of `b` at 1/t size. */
    const between = (s: number, t: number, f: Shift): Shift => (x, y) => { const q = f((x + 0.5) * s, (y + 0.5) * s); return { x: q.x / t - 0.5, y: q.y / t - 0.5 }; };
    const first = lay(g, fine.w, fine.h, between(half, half, straight)), move = settle(fine.v, first.v, first.has, fine.w, fine.h);
    const to: Shift = (x, y) => { const m = move(x / half, y / half); return straight(x + m.x * half, y + m.y * half); };
    // The exposure is matched on the darker half of the ratio, where neither photo has a reflection.
    const q: [number, number][][] = [[], [], []];
    for (let y = 3; y < h; y += 11) for (let x = 3; x < w; x += 7) {
      const s = straight(x + 0.5, y + 0.5), X = s.x | 0, Y = s.y | 0;
      if (s.x < 0 || s.y < 0 || X >= b.w || Y >= b.h) continue;
      const i = (Y * b.w + X) * 4, j = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) q[c].push([a.data[j + c], b.data[i + c]]);
    }
    const gain = exposure(q);
    const seen = lay(g, sw, sh, between(k, half, to)), full = blur(seen.has, sw, sh, R), low = blur(seen.v, sw, sh, R), bright = 0.299 * gain[0] + 0.587 * gain[1] + 0.114 * gain[2];
    for (let p = 0; p < low.length; p++) low[p] = full[p] > 0.98 && read(move.trust, ((p % sw) * k) / half, (((p / sw) | 0) * k) / half) > 0.7 ? (low[p] / full[p]) * bright : 1e6; // near this photo's edge it has no say
    layers.push({ to: between(1, 1, to), gain, low, share: new Float32Array(low.length) });
  }
  // A little light is taken out of a single photo well enough. Only where the base has clearly more is another worth its softer lines.
  const SLACK = 12, n = sw * sh;
  for (let p = 0; p < n; p++) {
    let least = base[p];
    for (const l of layers) if (l.low[p] < least) least = l.low[p];
    const d = (base[p] - least) / SLACK;
    let t = 8 * Math.exp(-d * d);
    for (const l of layers) { const e = (l.low[p] - least) / 5; t += l.share[p] = e > 6 ? 0 : Math.exp(-e * e); }
    for (const l of layers) l.share[p] = l.share[p] / t < 0.02 ? 0 : l.share[p] / t;
  }
  return { k, sw, sh, layers };
}
export function mergeAngles(a: Raster, others: { raster: Raster; reg: Pick<Registration, 'h'> }[]): Raster {
  const { w, h } = a, { k, sw, sh, layers } = weighAngles(a, others);
  const out = new Uint8ClampedArray(a.data), took = new Float32Array(w * h), add = new Float32Array(w * h * 3);
  for (const [n, { to, gain, share }] of layers.entries()) {
    const b = others[n].raster, s = b.data, bw = b.w, X = bw - 1, Y = b.h - 1, [g0, g1, g2] = gain;
    eachPlace(w, h, to, (p, x, y) => {
      if (!(x >= 0 && y >= 0 && x < X && y < Y)) return;
      // This photo's share here, read smoothly from the small copy.
      const px = p % w, fx = Math.min(sw - 1.001, Math.max(0, (px + 0.5) / k - 0.5)), fy = Math.min(sh - 1.001, Math.max(0, ((p - px) / w + 0.5) / k - 0.5)), cx = fx | 0, cy = fy | 0, au = fx - cx, av = fy - cy, c = cy * sw + cx;
      const m = (share[c] * (1 - au) + share[c + 1] * au) * (1 - av) + (share[c + sw] * (1 - au) + share[c + sw + 1] * au) * av;
      if (m < 0.01) return;
      const x0 = x | 0, y0 = y | 0, u = x - x0, t = y - y0, i = (y0 * bw + x0) * 4, j = i + bw * 4, A = (1 - u) * (1 - t) * m, B = u * (1 - t) * m, C = (1 - u) * t * m, D = u * t * m, o = p * 3;
      took[p] += m;
      add[o] += (s[i] * A + s[i + 4] * B + s[j] * C + s[j + 4] * D) * g0;
      add[o + 1] += (s[i + 1] * A + s[i + 5] * B + s[j + 1] * C + s[j + 5] * D) * g1;
      add[o + 2] += (s[i + 2] * A + s[i + 6] * B + s[j + 2] * C + s[j + 6] * D) * g2;
    }, (x0, y0, x1, y1) => {
      const c0 = Math.max(0, ((x0 / k) | 0) - 1), c1 = Math.min(sw - 1, ((x1 / k) | 0) + 1), r1 = Math.min(sh - 1, ((y1 / k) | 0) + 1);
      for (let y = Math.max(0, ((y0 / k) | 0) - 1); y <= r1; y++) for (let x = c0; x <= c1; x++) if (share[y * sw + x]) return true;
      return false;
    });
  }
  for (let p = 0, i = 0, o = 0; p < took.length; p++, i += 4, o += 3) {
    if (!took[p]) continue;
    const m = 1 - took[p];
    out[i] = a.data[i] * m + add[o]; out[i + 1] = a.data[i + 1] * m + add[o + 1]; out[i + 2] = a.data[i + 2] * m + add[o + 2];
  }
  return { w, h, data: out };
}
