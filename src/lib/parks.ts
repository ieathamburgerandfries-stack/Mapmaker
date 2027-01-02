import { drawnOn, judge, OnStreets, roadsUnder, World } from './roadslide';
import { fromLocal, toLocal } from './geo';
import { GeoRef, geoToPx, withTies } from './georef';
import { applyH, H, homographyLsq } from './homography';
import type { Raster } from './raster';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Placing a park sign by the park's own outline, for signs that show few roads or none. The green areas on the sign are
 * laid on the outlines of the real parks around: turned, sized, and stretched a little, since the photo may be taken at an
 * angle and the drawing simplified. If the sign shows more than one green area, the others check the answer.
 */
export type Park = { name?: string; ring: LatLng[] };
export type ParkFit = {
  ref: GeoRef; pins: ControlPoint[]; reach: number; noise: number;
  /** Shared by the drawn and the real outline, 0 to 1 (area of overlap over area of both). */ match: number;
  name?: string; rings: LatLng[][];
  /** The green areas that found those parks, in map pixels. */ drawn: Px[][];
  /** How many green areas found their park. */ areas: number;
  /** The same placement, settled by the roads on the sign. */ roads?: OnStreets;
  /** Not to be had by chance: a shape of its own, large enough, and no large green area without its park. */ telling: boolean;
};

// ---- The sign ----------------------------------------------------------------------

/** Printed green areas of some size: outlines, largest first. */
export function greenAreas(r: Raster): Px[][] {
  const { w, h, data } = r, n = w * h, edge = Math.max(w, h), u = edge / 1000, green = new Uint8Array(n), lum = new Float32Array(n);
  const bins = new Map<number, number[]>();
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const R = data[i], G = data[i + 1], B = data[i + 2], low = Math.min(R, B);
    lum[p] = (R + 2 * G + B) / 4;
    if (G >= R - 6 && G >= B && G - low > 26 + 0.05 * G) green[p] = 1;
  }
  // Leaves and grass are never flat; print is.
  const flat = new Uint8Array(n);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const p = y * w + x; if (green[p] && Math.abs(lum[p] - lum[p + 2]) + Math.abs(lum[p] - lum[p - 2]) + Math.abs(lum[p] - lum[p + 2 * w]) + Math.abs(lum[p] - lum[p - 2 * w]) < 22) flat[p] = 1; }
  let all = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) if (flat[p]) { all++; const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4), b = bins.get(k); if (b) { b[0]++; b[1] += data[i]; b[2] += data[i + 1]; b[3] += data[i + 2]; } else bins.set(k, [1, data[i], data[i + 1], data[i + 2]]); }
  if (all < 0.004 * n) return [];
  // The different greens in use: two parks side by side are often told apart by that alone.
  const inks: number[][] = [];
  for (const b of [...bins.values()].sort((p, q) => q[0] - p[0])) {
    const c = [b[1] / b[0], b[2] / b[0], b[3] / b[0]], near = inks.find((k) => Math.hypot(k[1] / k[0] - c[0], k[2] / k[0] - c[1], k[3] / k[0] - c[2]) < 42);
    if (near) for (let j = 0; j < 4; j++) near[j] += b[j]; else if (inks.length < 12) inks.push([...b]);
  }
  const main = inks.filter((k) => k[0] > 0.04 * all).map((k) => [k[1] / k[0], k[2] / k[0], k[3] / k[0]]), masks = main.map(() => new Uint8Array(n)), any = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) if (green[p]) {
    let best = -1, bd = 60 * 60;
    main.forEach((c, j) => { const d = (c[0] - data[i]) ** 2 + (c[1] - data[i + 1]) ** 2 + (c[2] - data[i + 2]) ** 2; if (d < bd) { bd = d; best = j; } });
    if (best >= 0) { masks[best][p] = 1; any[p] = 1; }
  }
  const out: { ring: Px[]; a: number }[] = [], close = Math.max(2, Math.round(4.5 * u)), open = Math.max(2, Math.round(5 * u));
  for (const m of masks.length > 1 ? [...masks, any] : masks) {
    // Paths and icons in it are part of the park; a route or a letter in its colour is not.
    let s = dilate(m, w, h, close);
    s = fill(s, w, h);
    s = erode(s, w, h, close + open);
    s = dilate(s, w, h, open);
    for (const c of pieces(s, w, h)) {
      if (c.area < 0.004 * n) continue;
      let f = 0, g = 0;
      for (const p of c.all) if (green[p]) { g++; f += flat[p]; }
      if (g < 0.3 * c.area || f < 0.12 * g) continue;
      const ring = trace(s, w, h, c.first);
      if (!out.some((o) => overlap(o.ring, ring) > 0.93)) out.push({ ring, a: c.area });
    }
  }
  return out.sort((p, q) => q.a - p.a).map((o) => o.ring);
}

function sweep(m: Uint8Array, w: number, h: number, R: number, want: number): Uint8Array {
  // Marks everything within R (square) of a pixel that has the value `want`.
  const pass = (src: Uint8Array, n: number, rows: number, sn: number, sr: number) => { const o = new Uint8Array(src.length); for (let j = 0; j < rows; j++) for (let i = 0, last = -1e9; i < n + R; i++) { if (i < n && src[j * sr + i * sn]) last = i; const t = i - R; if (t >= 0 && last >= t - R) o[j * sr + t * sn] = 1; } return o; };
  const src = want ? m : m.map((v) => (v ? 0 : 1));
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}
const dilate = (m: Uint8Array, w: number, h: number, R: number) => sweep(m, w, h, R, 1), erode = (m: Uint8Array, w: number, h: number, R: number) => sweep(m, w, h, R, 0).map((v) => (v ? 0 : 1));
/** Whatever is closed in on all sides belongs to it. */
function fill(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length).fill(1), q = new Int32Array(m.length); let n = 0;
  const go = (p: number) => { if (out[p] && !m[p]) { out[p] = 0; q[n++] = p; } };
  for (let x = 0; x < w; x++) { go(x); go((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); }
  for (let i = 0; i < n; i++) { const p = q[i], x = p % w; if (x) go(p - 1); if (x < w - 1) go(p + 1); if (p >= w) go(p - w); if (p < w * (h - 1)) go(p + w); }
  return out;
}
function pieces(m: Uint8Array, w: number, h: number): { first: number; area: number; all: number[] }[] {
  const seen = new Uint8Array(m.length), out = [];
  for (let s = 0; s < m.length; s++) if (m[s] && !seen[s]) {
    const all = [s]; seen[s] = 1;
    for (let i = 0; i < all.length; i++) { const p = all[i], x = p % w; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p < w * (h - 1) ? p + w : -1]) if (q >= 0 && m[q] && !seen[q]) { seen[q] = 1; all.push(q); } }
    out.push({ first: s, area: all.length, all });
  }
  return out;
}
/** Round the outside of a piece, along the seams between pixels. `first`: its topmost, leftmost pixel. */
function trace(m: Uint8Array, w: number, h: number, first: number): Px[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1, D = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const x0 = first % w, y0 = (first / w) | 0, out: Px[] = []; let x = x0, y = y0, d = 0;
  do {
    out.push({ x, y });
    x += D[d][0]; y += D[d][1];
    // Inside on the right hand: turn left if there is something there, else straight on, else right.
    const left = d === 0 ? on(x, y - 1) : d === 1 ? on(x, y) : d === 2 ? on(x - 1, y) : on(x - 1, y - 1), right = d === 0 ? on(x, y) : d === 1 ? on(x - 1, y) : d === 2 ? on(x - 1, y - 1) : on(x, y - 1);
    if (left) d = (d + 3) % 4; else if (!right) d = (d + 1) % 4;
  } while ((x !== x0 || y !== y0) && out.length < 4 * m.length);
  return out;
}

// ---- Shapes --------------------------------------------------------------------------

const areaOf = (r: Px[]) => { let a = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; a += p.x * q.y - q.x * p.y; }); return a / 2; };
function middle(r: Px[]): Px { let a = 0, x = 0, y = 0; const o = r[0]; r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y); a += k; x += (p.x + q.x - 2 * o.x) * k; y += (p.y + q.y - 2 * o.y) * k; }); return { x: o.x + x / (3 * a), y: o.y + y / (3 * a) }; }
/** `n` points evenly round it. */
function round(r: Px[], n: number): Px[] {
  const len = r.map((p, i) => { const q = r[(i + 1) % r.length]; return Math.hypot(q.x - p.x, q.y - p.y); }), total = len.reduce((t, v) => t + v, 0), out: Px[] = [];
  for (let k = 0, i = 0, gone = 0; k < n; k++) { const d = (k / n) * total; while (i < r.length - 1 && gone + len[i] <= d) gone += len[i++]; const p = r[i], q = r[(i + 1) % r.length], t = (d - gone) / (len[i] || 1); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  return out;
}
/** Which cells of a grid a shape covers. */
function cover(r: Px[], x0: number, y0: number, s: number, N: number): Uint8Array {
  const out = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    const Y = y0 + (y + 0.5) * s, xs: number[] = [];
    r.forEach((a, i) => { const b = r[(i + 1) % r.length]; if (a.y > Y !== b.y > Y) xs.push(a.x + ((Y - a.y) / (b.y - a.y)) * (b.x - a.x)); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil((xs[i] - x0) / s - 0.5)); x < N && x0 + (x + 0.5) * s < xs[i + 1]; x++) out[y * N + x] = 1;
  }
  return out;
}
/** Area of overlap over area of both together. */
export function overlap(a: Px[], b: Px[]): number {
  const all = [...a, ...b], x0 = Math.min(...a.map((p) => p.x), ...b.map((p) => p.x)), y0 = Math.min(...a.map((p) => p.y), ...b.map((p) => p.y)); let far = 0;
  for (const p of all) far = Math.max(far, p.x - x0, p.y - y0);
  const N = 160, s = far / N || 1, A = cover(a, x0, y0, s, N), B = cover(b, x0, y0, s, N); let i = 0, u = 0;
  for (let k = 0; k < A.length; k++) { i += A[k] & B[k]; u += A[k] | B[k]; }
  return u ? i / u : 0;
}

/** How unlike an oval it is, 0 to 1. Ovals, however stretched, fit each other anywhere. */
function character(r: Px[]): number {
  const c = middle(r), p = round(r, 200); let xx = 0, xy = 0, yy = 0;
  for (const q of p) { const x = q.x - c.x, y = q.y - c.y; xx += x * x; xy += x * y; yy += y * y; }
  const t = (xx + yy) / 2, d = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy), a = Math.atan2(2 * xy, xx - yy) / 2, k = Math.sqrt((t - d) / (t + d)), A = Math.sqrt(Math.abs(areaOf(r)) / Math.PI / k), B = A * k;
  return 1 - overlap(r, Array.from({ length: 72 }, (_, i) => { const u = A * Math.cos((i * Math.PI) / 36), v = B * Math.sin((i * Math.PI) / 36); return { x: c.x + u * Math.cos(a) - v * Math.sin(a), y: c.y + u * Math.sin(a) + v * Math.cos(a) }; }));
}

type Aff = [number, number, number, number, number, number]; // x' = a x + b y + c, y' = d x + e y + f
const on = (m: Aff, p: Px): Px => ({ x: m[0] * p.x + m[1] * p.y + m[2], y: m[3] * p.x + m[4] * p.y + m[5] });
/** Longest over shortest stretch. */
const skew = (m: Aff) => { const [a, b, , c, d] = m, s = a * a + b * b + c * c + d * d, t = Math.abs(a * d - b * c), q = Math.sqrt(Math.max(0, s * s - 4 * t * t)); return Math.sqrt((s + q) / Math.max(1e-12, s - q)); };
function leastSquares(from: Px[], to: Px[]): Aff | null {
  const M = [0, 0, 0, 0, 0, 0], X = [0, 0, 0], Y = [0, 0, 0];
  from.forEach((p, i) => { const q = to[i]; M[0] += p.x * p.x; M[1] += p.x * p.y; M[2] += p.x; M[3] += p.y * p.y; M[4] += p.y; M[5] += 1; X[0] += p.x * q.x; X[1] += p.y * q.x; X[2] += q.x; Y[0] += p.x * q.y; Y[1] += p.y * q.y; Y[2] += q.y; });
  const [a, b, c, d, e, f] = M, A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const D = a * f - c * c, E = b * c - a * e, F = a * d - b * b, s = (v: number[]) => [(A * v[0] + B * v[1] + C * v[2]) / det, (B * v[0] + D * v[1] + E * v[2]) / det, (C * v[0] + E * v[1] + F * v[2]) / det];
  return [...s(X), ...s(Y)] as Aff;
}
/** Nearest point on a closed line. */
function nearest(r: Px[], p: Px): Px {
  let best = r[0], bd = Infinity;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[i + 1 < r.length ? i + 1 : 0], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))), x = a.x + t * dx, y = a.y + t * dy, d = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (d < bd) { bd = d; best = { x, y }; }
  }
  return best;
}

/** Ways to lay shape A on shape B (both with middle 0 and area 1), best first. */
function lay(A: Px[], B: Px[]): { m: Aff; match: number }[] {
  const a = round(A, 90), b = round(B, 90), tries: { r: number; e: number }[] = [], T = 72;
  // How far each place is from B's outline, looked up; and the other way round.
  const field = (l: Px[]) => { const N = 72, S = 6, f = new Float32Array(N * N), fine = round(l, 240); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const X = ((x + 0.5) / N - 0.5) * S, Y = ((y + 0.5) / N - 0.5) * S; let d = Infinity; for (const p of fine) d = Math.min(d, (p.x - X) ** 2 + (p.y - Y) ** 2); f[y * N + x] = Math.min(0.6, Math.sqrt(d)); } return (x: number, y: number) => { const X = Math.floor((x / S + 0.5) * N), Y = Math.floor((y / S + 0.5) * N); return X < 0 || Y < 0 || X >= N || Y >= N ? 0.6 : f[Y * N + X]; }; };
  const fb = field(b), fa = field(a);
  for (let t = 0; t < T; t++) { const r = (t * 2 * Math.PI) / T, c = Math.cos(r), s = Math.sin(r); let e = 0; for (const p of a) e += fb(c * p.x - s * p.y, s * p.x + c * p.y); for (const p of b) e += fa(c * p.x + s * p.y, c * p.y - s * p.x); tries.push({ r, e: e / 180 }); }
  const best = tries.filter((t, i) => t.e <= tries[(i + 1) % T].e && t.e <= tries[(i + T - 1) % T].e).sort((p, q) => p.e - q.e).slice(0, 4), out: { m: Aff; match: number }[] = [];
  for (const t of best) {
    const c = Math.cos(t.r), s = Math.sin(t.r); let m: Aff = [c, -s, 0, s, c, 0];
    for (let k = 0; k < 40; k++) {
      const laid = a.map((p) => on(m, p)), from = [...a], to = laid.map((p) => nearest(b, p));
      for (const p of b) { let j = 0, d = Infinity; for (let i = 0; i < laid.length; i++) { const e = (laid[i].x - p.x) ** 2 + (laid[i].y - p.y) ** 2; if (e < d) { d = e; j = i; } } from.push(a[j]); to.push(p); }
      // What agrees worst counts least: the two seldom agree on every corner.
      const off = from.map((p, i) => { const q = on(m, p); return Math.hypot(q.x - to[i].x, q.y - to[i].y); }), cut = [...off].sort((x, y) => x - y)[Math.floor(off.length * 0.85)], keep = off.map((v) => v <= cut);
      const n = leastSquares(from.filter((_, i) => keep[i]), to.filter((_, i) => keep[i]));
      if (!n || skew(n) > 1.8 || n[0] * n[4] - n[1] * n[3] <= 0) break;
      const step = Math.max(...n.map((v, i) => Math.abs(v - m[i])));
      m = n;
      if (step < 1e-4) break;
    }
    // A stretch has to earn its keep: any two blobs agree well enough once pulled into shape.
    out.push({ m, match: overlap(A.map((p) => on(m, p)), B) - 0.25 * Math.max(0, skew(m) - 1.12) });
  }
  return out.sort((p, q) => q.match - p.match);
}

// ---- The world -------------------------------------------------------------------------

export const parksQuery = (at: LatLng, radius: number) => {
  const a = `(around:${Math.round(radius)},${at.lat.toFixed(6)},${at.lng.toFixed(6)})`, k = '[leisure~"^(park|nature_reserve|garden|golf_course)$"]';
  return `[out:json][timeout:25];(way${a}${k};relation${a}${k};relation${a}[boundary=protected_area];);out geom;`;
};
type El = { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[]; members?: { role: string; geometry?: { lat: number; lon: number }[] }[] };
export function parseParks(json: unknown): Park[] {
  const els = (json as { elements?: El[] })?.elements ?? [], ll = (g: { lat: number; lon: number }[]) => g.map((p) => ({ lat: p.lat, lng: p.lon })), same = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) < 1e-9;
  return els.flatMap((e) => {
    const name = e.tags?.name;
    if (e.type === 'way') return (e.geometry?.length ?? 0) > 3 ? [{ name, ring: ll(e.geometry!) }] : [];
    // An outline in several stretches: joined end to end.
    const left = (e.members ?? []).filter((m) => m.role !== 'inner' && (m.geometry?.length ?? 0) > 1).map((m) => ll(m.geometry!)), out: Park[] = [];
    while (left.length) {
      let ring = left.pop()!;
      for (let more = true; more && !same(ring[0], ring[ring.length - 1]);) {
        more = false;
        for (let i = 0; i < left.length; i++) { const l = left[i], end = ring[ring.length - 1]; if (same(l[0], end) || same(l[l.length - 1], end)) { ring = [...ring, ...(same(l[0], end) ? l : [...l].reverse()).slice(1)]; left.splice(i, 1); more = true; break; } }
      }
      if (ring.length > 3 && same(ring[0], ring[ring.length - 1])) out.push({ name, ring });
    }
    return out;
  });
}

const holds = (r: Px[], p: Px) => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit; } return hit; };

/**
 * Lays the sign's green areas on the parks round `at` (where the photo was taken), best first. `scale`: the picture's own
 * pixels to one of `r`.
 */
export async function placeByParks(r: Raster, scale: number, parks: Park[], at: LatLng, pause: () => Promise<void> = async () => {}): Promise<ParkFit[]> {
  const drawn = greenAreas(r).slice(0, 6);
  if (!drawn.length) return [];
  await pause();
  const real = parks.map((k) => ({ name: k.name, ll: k.ring, ring: k.ring.slice(0, -1).map((g) => { const { e, s } = toLocal(at, g); return { x: e, y: s }; }) }))
    .map((k) => ({ ...k, area: Math.abs(areaOf(k.ring)), away: holds(k.ring, { x: 0, y: 0 }) ? 0 : (() => { const q = nearest(k.ring, { x: 0, y: 0 }); return Math.hypot(q.x, q.y); })() })).filter((k) => k.area > 4000);
  const unit = (ring: Px[], area: number) => { const c = middle(ring), s = Math.sqrt(area); return { c, s, pts: ring.map((p) => ({ x: (p.x - c.x) / s, y: (p.y - c.y) / s })) }; };
  const found: { m: Aff; match: number; pairs: { d: Px[]; k: (typeof real)[number]; match: number }[]; away: number }[] = [];
  const main = drawn.filter((d) => Math.abs(areaOf(d)) > 0.08 * Math.abs(areaOf(drawn[0]))).slice(0, 5);
  // A sign stands in its park or by the way in.
  const near = real.filter((k) => k.away < 600).sort((p, q) => p.away - q.away || q.area - p.area).slice(0, 40);
  for (const d of main) {
    const D = unit(d, Math.abs(areaOf(d)));
    for (const k of near) {
      await pause();
      const K = unit(k.ring, k.area);
      for (const l of lay(D.pts, K.pts).slice(0, 2)) {
        if (l.match < 0.6) continue;
        const [a, b, c, e, f, g] = l.m, q = K.s / D.s, m: Aff = [a * q, b * q, 0, e * q, f * q, 0];
        m[2] = K.c.x + K.s * c - m[0] * D.c.x - m[1] * D.c.y; m[5] = K.c.y + K.s * g - m[3] * D.c.x - m[4] * D.c.y;
        // The other areas on the sign: do they find a park where they should be?
        const pairs = [{ d, k, match: l.match }]; let sum = l.match, n = 1;
        for (const o of drawn) {
          if (o === d || overlap(o, d) > 0.2) continue;
          const there = o.map((p) => on(m, p)), size = Math.abs(areaOf(there)), mid = middle(there);
          let hit: { k: (typeof real)[number]; v: number } | null = null;
          for (const j of real) if (j !== k && j.area > 0.3 * size && j.area < 3.3 * size) { const c2 = middle(j.ring); if (Math.hypot(c2.x - mid.x, c2.y - mid.y) > 1.2 * Math.sqrt(size)) continue; const v = overlap(there, j.ring); if (!hit || v > hit.v) hit = { k: j, v }; }
          if (hit && hit.v > 0.4) { pairs.push({ d: o, k: hit.k, match: hit.v }); sum += 0.5 + 0.5 * hit.v; n++; }
        }
        found.push({ m, match: sum / n + 0.08 * (n - 1), pairs, away: k.away });
      }
    }
  }
  found.sort((p, q) => q.match - p.match);
  const out: ParkFit[] = [], W = r.w, H_ = r.h, corners = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H_ }, { x: 0, y: H_ }], kept: Aff[] = [];
  for (const f of found) {
    if (out.length >= 5 || f.match < 0.62) break;
    const mpp = Math.sqrt(Math.abs(f.m[0] * f.m[4] - f.m[1] * f.m[3]));
    if (kept.some((o) => Math.max(...corners.map((c) => { const p = on(o, c), q = on(f.m, c); return Math.hypot(p.x - q.x, p.y - q.y); })) < 0.25 * Math.hypot(W, H_) * mpp)) continue;
    await pause();
    // All areas together: first stretched as a whole, then with the photo's angle taken into account as well.
    let h: H = [...f.m, 0, 0, 1]; const D = f.pairs.map((p) => round(p.d, 72)), K = f.pairs.map((p) => p.k.ring), kd = Math.max(W, H_) / 2, big = kd * mpp;
    const pairsUp = (share: number) => {
      const from: Px[] = [], to: Px[] = [];
      D.forEach((d, i) => { const l = d.map((p) => applyH(h, p)); l.forEach((p, j) => { from.push(d[j]); to.push(nearest(K[i], p)); }); for (const p of round(K[i], 72)) { let j = 0, e = Infinity; l.forEach((q, v) => { const x = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (x < e) { e = x; j = v; } }); from.push(d[j]); to.push(p); } });
      const off = from.map((p, i) => { const q = applyH(h, p); return Math.hypot(q.x - to[i].x, q.y - to[i].y); }), cut = [...off].sort((x, y) => x - y)[Math.floor((off.length - 1) * share)];
      return { from: from.filter((_, i) => off[i] <= cut), to: to.filter((_, i) => off[i] <= cut) };
    };
    for (let k = 0; k < 60; k++) {
      const { from, to } = pairsUp(k < 40 ? 0.85 : 0.97); // at last also its far ends, where the slant shows most
      if (k < 20) { const n = leastSquares(from, to); if (!n || skew(n) > 1.9) break; h = [...n, 0, 0, 1]; continue; }
      const n = homographyLsq(from.map((p) => ({ x: p.x / kd - 1, y: p.y / kd - 1 })), to.map((p) => ({ x: p.x / big, y: p.y / big })));
      if (!n) break;
      // Undo the units: x = big * N(p / kd - 1).
      const [a, b, c, d, e, g, u, v, w] = n, t = w - u - v, q: H = [(big * a) / kd / t, (big * b) / kd / t, (big * (c - a - b)) / t, (big * d) / kd / t, (big * e) / kd / t, (big * (g - d - e)) / t, u / kd / t, v / kd / t, 1];
      // A hand-held photo is not taken from more than a steep slant: beyond that, the outline is being chased.
      const depth = corners.map((p) => q[6] * p.x + q[7] * p.y + 1);
      if (!q.every(Number.isFinite) || Math.min(...depth) < 0.45 * Math.max(...depth)) break;
      h = q;
    }
    const pins: ControlPoint[] = [], size = Math.sqrt(Math.abs(areaOf(f.pairs[0].d))) * scale; let off = 0;
    const gaps = D.flatMap((d, i) => d.filter((_, j) => j % 3 === 0).map((p) => { const q = applyH(h, p), t = nearest(K[i], q); return { p, t, e: Math.hypot(t.x - q.x, t.y - q.y) }; })), usual = [...gaps].sort((a, b) => a.e - b.e)[gaps.length >> 1].e;
    for (const [i, g] of gaps.entries()) if (g.e < 3 * usual + 0.004 * size * mpp) { pins.push({ id: `auto-park-${i}`, px: { x: g.p.x * scale, y: g.p.y * scale }, geo: fromLocal(at, g.t.x, g.t.y) }); off += g.e; }
    const reach = 0.45 * size, noise = Math.max(2, (0.7 * (off / pins.length) * scale) / mpp), ref = withTies(pins, reach, noise);
    if (!ref) continue;
    kept.push(f.m);
    const again = f.pairs.map((p, i) => overlap(p.d.map((q) => ({ x: q.x * scale, y: q.y * scale })), p.k.ll.slice(0, -1).map((g) => geoToPx(ref, g))));
    out.push({ ref, pins, reach, noise, match: again.reduce((t, v) => t + v, 0) / again.length, telling: f.pairs[0].k.area > 15000 && f.pairs.reduce((t, p) => t + Math.abs(areaOf(p.d)), 0) > 0.04 * W * H_ && f.pairs.some((p) => character(p.d) > 0.14) && !drawn.some((d) => Math.abs(areaOf(d)) > 0.3 * Math.abs(areaOf(f.pairs[0].d)) && !f.pairs.some((p) => overlap(p.d, d) > 0.2)), name: f.pairs[0].k.name, rings: f.pairs.map((p) => p.k.ll), drawn: f.pairs.map((p) => round(p.d, 160).map((q) => ({ x: q.x * scale, y: q.y * scale }))), areas: f.pairs.length });
  }
  return out;
}
/**
 * The sign's roads have their say on where its green areas might lie: a park that also has the roads under it comes first,
 * and is then placed by them. One small round park looks like the next; one with its streets round it does not.
 */
export async function withRoads(r: Raster, scale: number, fits: ParkFit[], lines: LatLng[][] | World, at: LatLng, pause: () => Promise<void> = async () => {}): Promise<{ fits: ParkFit[]; sure: boolean }> {
  const strokes = drawnOn(r, 'dark', undefined, Array.isArray(lines) ? undefined : lines), out: { f: ParkFit; v: number }[] = [];
  for (const f of fits) {
    const look = judge(r, strokes.all, scale, f.ref, lines);
    // Hardly anything else on the sign lies where it should, and the rivers and main roads that are there are not on it: another shape alike.
    if (f.areas < 2 && look.length > 2 * f.ref.metersPerPx * scale * Math.max(r.w, r.h) && look.on < 0.4 && look.seen < 0.3) continue;
    // On a map of half a city, streets lie close enough together for anything to fit them.
    const across = f.ref.metersPerPx * scale * Math.max(r.w, r.h), on = across < 4500 ? await roadsUnder(r, strokes, scale, lines, at, f.ref, f.drawn.map((d) => d.map((p) => ({ x: p.x / scale, y: p.y / scale }))), f.rings, pause) : null, v = on?.match ?? 0;
    // The green that fitted best has to stay on its park.
    const lie = (ref: GeoRef) => f.drawn.map((d, i) => overlap(d, f.rings[i].slice(0, -1).map((g) => geoToPx(ref, g)))), was = lie(f.ref), best = was.indexOf(Math.max(...was));
    const fits = !!on && (on.sure ? lie(on.ref)[best] > 0.55 : f.areas > 1 && v >= 0.55 && lie(on.ref)[best] > was[best] - 0.12);
    out.push({ f: fits ? { ...f, roads: on! } : f, v: f.match + 0.3 * (f.areas - 1) + (fits ? v : 0) });
  }
  out.sort((a, b) => b.v - a.v);
  const [a, b] = out;
  return { fits: out.map((o) => o.f), sure: !!a?.f.roads?.sure && a.f.match > 0.75 && !((b?.f.roads?.match ?? 0) > a.f.roads.match - 0.06) };
}

/** Beyond doubt: two areas that both found their park, or one that fits far better than anything else around. */
export const surePark = (l: ParkFit[]) => !!l[0]?.telling && (l[0].areas > 1 ? l[0].match > 0.7 && !(l[1]?.areas >= l[0].areas && l[1].match > l[0].match - 0.05) : l[0].match > 0.84 && !(l[1]?.match > l[0].match - 0.07));
