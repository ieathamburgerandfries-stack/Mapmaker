import { buildingOutline, lightLines, Raster } from './raster';
import type { Px } from './types';
import { findMarks, Mark } from './symbols';
import { findWalls, inkStrip, Stroke, Walls } from './walls';

/**
 * The last touch on a floor plan. What is white or black already, give or take a little, is made exactly so, and
 * walls that were recognised are made solidly black. Everything else says something and is left alone: coloured symbols and
 * routes, grey areas, and the close lines of stairs and escalators, which from afar look like shade. Standard symbols that could be
 * measured (see symbols.ts) are drawn anew.
 */
export type Tones = { w: number; h: number; /** How much larger it is drawn, so that edges come out smooth. */ s: number; strip: (y0: number, y1: number) => Uint8ClampedArray; /** The building's outer wall, in pixels of the picture given. */ outline: Px[] | null };
const WORK = 1600;

/** Small photos gain from being drawn larger; large ones have enough. */
export const drawnLarger = (w: number, h: number) => Math.max(1, Math.min(3, Math.floor(2600 / Math.max(w, h))));

/** Mean over a square of side 2R+1. */
function mean(v: Float32Array, w: number, h: number, R: number): Float32Array {
  const pass = (src: Float32Array, n: number, rows: number, step: number, hop: number) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < rows; j++) {
      const at = j * hop;
      let t = 0;
      for (let i = 0; i < Math.min(R, n); i++) t += src[at + i * step];
      for (let i = 0; i < n; i++) { if (i + R < n) t += src[at + (i + R) * step]; if (i > R) t -= src[at + (i - R - 1) * step]; out[at + i * step] = t / (Math.min(n - 1, i + R) - Math.max(0, i - R) + 1); }
    }
    return out;
  };
  return pass(pass(v, w, h, 1, w), h, w, w, 1);
}

/** The largest (or, with `up` = -1, the smallest) value within R. */
function far(v: Float32Array, w: number, h: number, R: number, up: 1 | -1): Float32Array {
  const pass = (src: Float32Array, n: number, rows: number, step: number, hop: number) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < rows; j++) for (let i = 0, p = j * hop; i < n; i++, p += step) { let t = src[p]; for (let q = Math.max(-R, -i), e = Math.min(R, n - 1 - i); q <= e; q++) { const z = src[p + q * step]; if (up > 0 ? z > t : z < t) t = z; } out[p] = t; }
    return out;
  };
  return pass(pass(v, w, h, 1, w), h, w, w, 1);
}

/**
 * A tone among close lines. On a soft photo the lines and the gaps between them run into one grey, or one black; what is left of the
 * difference is brought out, so that they can be told apart again. Where there is no difference to speak of, it is a grey area, and stays.
 */
function among(L: number, low: number, high: number): number {
  const range = high - low;
  if (range < 18) return L < 80 ? 0 : L > 248 ? 255 : L;
  const t = (low < 110 ? 0 : 25) + (L - low) * Math.max(1, Math.min(4, 215 / range));
  return t < 0 ? 0 : t > 240 ? 255 : t;
}

const PLAIN = 0, COLOUR = 1, DENSE = 2, WALL = 3;

/** What each spot of the picture is: plain print, colour, close lines, or wall. */
function sort(r: Raster, f: Walls | null): { m: Uint8Array; /** The darkest and the lightest close by. */ low: Float32Array; high: Float32Array; w: number; h: number; k: number } {
  const k = Math.max(1, Math.max(r.w, r.h) / WORK), w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, E = Math.max(w, h), step = Math.max(1, Math.round(k)), d = r.data;
  const deep = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), ink = new Float32Array(n), tone = new Float32Array(n), m = new Uint8Array(n);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let a = 0, b = 0, c = 0;
    const X = Math.min(r.w - step, Math.floor(x * k)), Y = Math.min(r.h - step, Math.floor(y * k));
    for (let j = 0; j < step; j++) for (let i = 0, o = ((Y + j) * r.w + X) * 4; i < step; i++, o += 4) { a += d[o]; b += d[o + 1]; c += d[o + 2]; }
    const q = 1 / (step * step), L = (0.299 * a + 0.587 * b + 0.114 * c) * q;
    deep[p] = 255 - Math.min(a, b, c) * q; u[p] = (a - b) * q; v[p] = (c - b) * q; ink[p] = L < 215 ? 1 : 0; tone[p] = L;
  }
  // A photo scatters false colour over black print, this way and that. Over a few pixels it cancels out, and real colour does not.
  const D = mean(deep, w, h, 2), U = mean(u, w, h, 2), V = mean(v, w, h, 2), full = mean(ink, w, h, Math.max(3, Math.round(0.0042 * E)));
  for (let p = 0; p < n; p++) {
    const spread = Math.max(U[p], V[p], 0) - Math.min(U[p], V[p], 0);
    // Thin or crowded colour is watered down by what is round it: there the spot itself has to be plainly coloured as well.
    const own = Math.max(u[p], v[p], 0) - Math.min(u[p], v[p], 0);
    if (deep[p] > 8 && ((spread > 6 && spread > 0.22 * D[p]) || (own > 26 && own > 0.25 * deep[p] && spread > 4.5 && spread > 0.12 * D[p]))) m[p] = COLOUR; else if (full[p] > 0.5) m[p] = DENSE;
  }
  if (f) for (const { a, b, r: half } of f.strokes) {
    const ax = a.x / k, ay = a.y / k, L = Math.hypot(b.x - a.x, b.y - a.y) / k, ux = L ? (b.x / k - ax) / L : 1, uy = L ? (b.y / k - ay) / L : 0, R = Math.max(1, half / k + 0.6), N = Math.ceil(R);
    for (let t = 0; t <= L; t += 0.7) for (let y = -N; y <= N; y++) for (let x = -N; x <= N; x++) {
      if (x * x + y * y > R * R) continue;
      const X = Math.round(ax + ux * t + x), Y = Math.round(ay + uy * t + y), p = Y * w + X;
      if (X >= 0 && Y >= 0 && X < w && Y < h && m[p] === PLAIN) m[p] = WALL;
    }
  }
  const near = Math.max(2, Math.round(0.0025 * E));
  return { m, low: far(tone, w, h, near, -1), high: far(tone, w, h, near, 1), w, h, k };
}

export async function settle(r: Raster, larger = drawnLarger(r.w, r.h), pause: () => Promise<void> = async () => {}): Promise<Tones> {
  const f = findWalls(r);
  await pause();
  const { m, low, high, w, h, k } = sort(r, f);
  await pause();
  const marks = f ? await findMarks(r, f.strokes, pause) : [], s = larger, W = r.w * s, d = r.data;
  const strip = (y0: number, y1: number) => {
    const out = new Uint8ClampedArray(W * (y1 - y0) * 4);
    for (let y = y0, o = 0; y < y1; y++) {
      const py = Math.min(r.h - 1.001, Math.max(0, (y + 0.5) / s - 0.5)), Y = r.h > 1 ? py | 0 : 0, v = r.h > 1 ? py - Y : 0, row = Math.min(h - 1, Math.round((y + 0.5) / s / k - 0.5)) * w;
      for (let x = 0; x < W; x++, o += 4) {
        const px = Math.min(r.w - 1.001, Math.max(0, (x + 0.5) / s - 0.5)), X = px | 0, u = px - X, i = (Y * r.w + X) * 4, j = i + r.w * 4;
        let a: number, b: number, c: number;
        if (s === 1) { a = d[i]; b = d[i + 1]; c = d[i + 2]; } else {
          a = (d[i] * (1 - u) + d[i + 4] * u) * (1 - v) + (d[j] * (1 - u) + d[j + 4] * u) * v;
          b = (d[i + 1] * (1 - u) + d[i + 5] * u) * (1 - v) + (d[j + 1] * (1 - u) + d[j + 5] * u) * v;
          c = (d[i + 2] * (1 - u) + d[i + 6] * u) * (1 - v) + (d[j + 2] * (1 - u) + d[j + 6] * u) * v;
        }
        out[o + 3] = 255;
        const at = row + Math.min(w - 1, Math.round((x + 0.5) / s / k - 0.5)), is = m[at];
        if (is === COLOUR) { if (Math.min(a, b, c) > 250) a = b = c = 255; out[o] = a; out[o + 1] = b; out[o + 2] = c; continue; }
        const L = 0.299 * a + 0.587 * b + 0.114 * c;
        // Between nearly black and nearly white the tone stays; only its false colour goes.
        const t = is === WALL ? (L < 200 ? 0 : L > 235 ? 255 : (L - 200) * 7.3) : is === DENSE ? among(L, low[at], high[at]) : L < 70 ? 0 : L < 100 ? ((L - 70) / 30) * L : L > 236 ? 255 : L > 218 ? L + ((L - 218) / 18) * (255 - L) : L;
        out[o] = out[o + 1] = out[o + 2] = t;
      }
    }
    for (const mark of marks) draw(mark, out, W, y0, y1, s, (x, y) => m[Math.min(h - 1, Math.max(0, Math.round((y + 0.5) / s / k - 0.5))) * w + Math.min(w - 1, Math.max(0, Math.round((x + 0.5) / s / k - 0.5)))] === WALL);
    return out;
  };
  return { w: W, h: r.h * s, s, strip, outline: f && outlineOf(r, f) };
}

/** One symbol: the photo's smudge wiped away, and the lines drawn sharp. Walls and coloured print stay. */
function draw({ strokes, wipe }: Mark, out: Uint8ClampedArray, W: number, y0: number, y1: number, s: number, wall: (x: number, y: number) => boolean) {
  const each = (l: Stroke, R: number, past: number, put: (i: number, x: number, y: number, d: number) => void) => {
    const ax = (l.a.x + 0.5) * s - 0.5, ay = (l.a.y + 0.5) * s - 0.5, bx = (l.b.x + 0.5) * s - 0.5, by = (l.b.y + 0.5) * s - 0.5, L = Math.hypot(bx - ax, by - ay) || 1e-6, ux = (bx - ax) / L, uy = (by - ay) / L;
    for (let y = Math.max(y0, Math.ceil(Math.min(ay, by) - R)); y <= Math.min(y1 - 1, Math.floor(Math.max(ay, by) + R)); y++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx) - R)); x <= Math.min(W - 1, Math.floor(Math.max(ax, bx) + R)); x++) {
      const t = (x - ax) * ux + (y - ay) * uy, d = Math.abs((y - ay) * ux - (x - ax) * uy);
      if (t < -past || t > L + past || d > R) continue;
      put(((y - y0) * W + x) * 4, x, y, d);
    }
  };
  const vivid = (i: number) => Math.max(out[i], out[i + 1], out[i + 2]) - Math.min(out[i], out[i + 1], out[i + 2]) > 60;
  if (wipe) for (const l of strokes) each(l, wipe * s, 0.4 * s, (i, x, y) => { if (!vivid(i) && !wall(x, y)) out[i] = out[i + 1] = out[i + 2] = 255; });
  for (const l of strokes) { const half = Math.max(0.75, l.r * s); each(l, half + 0.5, 0.5, (i, _x, _y, d) => { if (wipe && vivid(i)) return; const v = 255 * (1 - Math.min(1, half + 0.5 - d)); if (v < out[i]) out[i] = out[i + 1] = out[i + 2] = v; }); }
}

/** Read off a drawing of the walls alone, where no stairs, routes or lettering can be taken for them. */
function outlineOf(r: Raster, f: Walls): Px[] | null {
  const q = Math.min(1, 1000 / Math.max(r.w, r.h)), w = Math.round(r.w * q), h = Math.round(r.h * q), found = buildingOutline(lightLines({ w, h, data: inkStrip(r, f, q, 0, h) }));
  return found && found.map((p) => ({ x: (p.x + 0.5) / q, y: (p.y + 0.5) / q }));
}
