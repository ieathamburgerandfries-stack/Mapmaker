import { haversine } from './geo';
import { GeoRef, pxToGeo } from './georef';
import { Building, fitOutline, OutlineFit } from './footprint';
import { Fetcher, fromTilePx, get, inSingapore, officialOutline, squares, toTilePx } from './onemap';
import type { LatLng, Px } from './types';

/**
 * Placing a floor plan from the GPS position alone. The plan's own shape is the kernel: it is slid over everything built
 * around that position, turned all the way round, at every size, and kept where it lies on building with open ground
 * along its edge. No name, no pins. The best places are then settled on the surveyed outline.
 *
 * It is matched to the map and not to satellite pictures: in those, roofs lean away from where the walls stand.
 */
export type Ground = { w: number; h: number; /** 1 = building, 0 = open, between = part of each or hidden by lettering. */ b: Float32Array; /** 1 where a line is drawn: buildings that touch are told apart by it. */ line?: Uint8Array; metersPerPx: number; toGeo: (p: Px) => LatLng; toPx: (g: LatLng) => Px };

export type Spot = { c: Px; k: number; r: number; score: number; /** How far outside it the phone was, as a share of how far it may be off. */ off: number };
const N_RIM = 72, LINE = 0.6;

/** The kernel: spots just inside and just outside the plan's edge, and some spread over its inside. Centred on 0, area 1. */
export function kernelOf(outline: Px[]): { c: Px; size: number; rim: { x: number; y: number; nx: number; ny: number }[]; inner: Px[]; poly: Px[] } {
  let a = 0, cx = 0, cy = 0;
  outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length], k = p.x * q.y - q.x * p.y; a += k; cx += (p.x + q.x) * k; cy += (p.y + q.y) * k; });
  const c = { x: cx / (3 * a), y: cy / (3 * a) }, size = Math.sqrt(Math.abs(a) / 2), out = a > 0 ? 1 : -1;
  const poly = outline.map((p) => ({ x: (p.x - c.x) / size, y: (p.y - c.y) / size })), len = poly.map((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(q.x - p.x, q.y - p.y); }), total = len.reduce((t, v) => t + v, 0);
  const rim = [];
  for (let k = 0, i = 0, gone = 0; k < N_RIM; k++) {
    const d = ((k + 0.5) / N_RIM) * total;
    while (gone + len[i] < d) gone += len[i++];
    const p = poly[i], q = poly[(i + 1) % poly.length], t = (d - gone) / (len[i] || 1), l = len[i] || 1;
    rim.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, nx: (out * (q.y - p.y)) / l, ny: (-out * (q.x - p.x)) / l });
  }
  const x0 = Math.min(...poly.map((p) => p.x)), x1 = Math.max(...poly.map((p) => p.x)), y0 = Math.min(...poly.map((p) => p.y)), y1 = Math.max(...poly.map((p) => p.y)), inner: Px[] = [], step = 0.16;
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (holds(poly, x, y)) inner.push({ x, y });
  // A few spread out first: most places are turned down on those alone.
  const mixed = inner.map((p, i) => ({ p, o: (i * 0.618034) % 1 })).sort((p, q) => p.o - q.o).map((v) => v.p);
  return { c, size, rim, inner: mixed, poly };
}
/** Every mark made wider by R on all sides. */
function widen(m: Uint8Array, w: number, h: number, R: number): Uint8Array {
  const pass = (src: Uint8Array, n: number, rows: number, sn: number, sr: number) => { const out = new Uint8Array(src.length); for (let j = 0; j < rows; j++) for (let i = 0, last = -1e9, at = j * sr; i < n + R; i++) { if (i < n && src[at + i * sn]) last = i; if (i >= R && i - last <= 2 * R) out[at + (i - R) * sn] = 1; } return out; };
  return pass(pass(m, w, h, 1, w), h, w, w, 1);
}
const holds = (poly: Px[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit; }
  return hit;
};
const edgeAway = (poly: Px[], x: number, y: number) => {
  let best = Infinity;
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(a.x + t * dx - x, a.y + t * dy - y)); });
  return best;
};

/**
 * Slides the kernel. `at` is where the phone says it was, `reach` how far that may be off, in metres: only places that
 * have the phone inside the building, or within reach of it, are looked at.
 */
export async function slide(g: Ground, outline: Px[], at: Px, reach: number, pause: () => Promise<void> = async () => {}, sizes: [number, number] = [14, 210]): Promise<Spot[]> {
  const K = kernelOf(outline), { w, h, b, metersPerPx: m } = g, R = reach / m, TURNS = 40, first = 12, third = Math.ceil(N_RIM / 3);
  const found: Spot[] = [], far = Math.max(...K.poly.map((p) => Math.hypot(p.x, p.y))), inner = K.inner.length;
  // With a wide margin of open ground round it, every spot of the kernel is one fixed step away from its middle.
  const M = Math.ceil(2.15 * ((far * sizes[1]) / m) + R) + 4, W = w + 2 * M, B = new Uint8Array(W * (h + 2 * M)), drawn = new Uint8Array(B.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y + M) * W + x + M; B[q] = Math.round(4 * b[y * w + x]); if (g.line?.[y * w + x]) drawn[q] = 1; }
  const iN = new Int32Array(N_RIM), oN = new Int32Array(N_RIM), eN = new Int32Array(N_RIM), nN = new Int32Array(inner), LINE4 = 4 * LINE;
  const X0 = Math.round(at.x) + M, Y0 = Math.round(at.y) + M;
  if (X0 < 0 || Y0 < 0 || X0 >= W) return [];
  for (let s = sizes[0] / m; s <= sizes[1] / m; s *= 1.13) {
    await pause();
    const step = Math.max(1, Math.round(s * 0.07)), band = Math.max(1.6, s * 0.065), n = Math.ceil((far * s + R) / step), L = widen(drawn, W, h + 2 * M, Math.max(1, Math.round(band * 0.6))), limit = (far * s + R) ** 2;
    for (let t = 0; t < TURNS; t++) {
      const r = (t * 2 * Math.PI) / TURNS, c = Math.cos(r), q = Math.sin(r);
      for (let i = 0; i < inner; i++) { const p = K.inner[i]; nN[i] = Math.round(s * (q * p.x + c * p.y)) * W + Math.round(s * (c * p.x - q * p.y)); }
      // Every third spot of the edge first, then the rest: most places are turned down early.
      K.rim.forEach((p, i) => { const k = Math.floor(i / 3) + (i % 3) * third, x = s * (c * p.x - q * p.y), y = s * (q * p.x + c * p.y), u = (c * p.nx - q * p.ny) * band, v = (q * p.nx + c * p.ny) * band; eN[k] = Math.round(y) * W + Math.round(x); iN[k] = Math.round(y - v) * W + Math.round(x - u); oN[k] = Math.round(y + v) * W + Math.round(x + u); });
      const n0 = nN[0], n1 = nN[1], n2 = nN[2], n3 = nN[3];
      let one: Spot | null = null, two: Spot | null = null; // blocks of flats stand side by side, all alike
      for (let v = -n; v <= n; v++) for (let u = -n; u <= n; u++) {
        const X = X0 + u * step, Y = Y0 + v * step;
        if (X < M || Y < M || X >= W - M || Y >= h + M || (u * u + v * v) * step * step > limit) continue;
        const at0 = Y * W + X;
        let on = B[at0 + n0] + B[at0 + n1] + B[at0 + n2] + B[at0 + n3];
        if (on < 9) continue;
        let i = 4;
        for (; i < first; i++) on += B[at0 + nN[i]];
        if (on < 3.12 * first) continue;
        let edge = 0;
        // One spot of the edge: open ground outside, or at least a line where the next building starts.
        for (i = 0; i < third; i++) { const a = B[at0 + iN[i]], o = B[at0 + oN[i]]; edge += a && o && L[at0 + eN[i]] && a - o < LINE4 ? LINE4 * a * 0.25 : a - o; }
        if (edge < third) continue;
        for (; i < N_RIM; i++) { const a = B[at0 + iN[i]], o = B[at0 + oN[i]]; edge += a && o && L[at0 + eN[i]] && a - o < LINE4 ? LINE4 * a * 0.25 : a - o; }
        for (i = first; i < inner; i++) on += B[at0 + nN[i]];
        const score = 0.35 * (on / inner / 4) + 0.65 * (edge / N_RIM / 4);
        if (two && score <= two.score) continue;
        // The phone was in there, or near it.
        const x = X - M, y = Y - M, px = (at.x - x) / s, py = (at.y - y) / s, qx = c * px + q * py, qy = c * py - q * px;
        if (!holds(K.poly, qx, qy) && edgeAway(K.poly, qx, qy) * s > R) continue;
        const p: Spot = { c: { x, y }, k: s / K.size, r, score, off: 0 };
        if (!one || Math.hypot(one.c.x - x, one.c.y - y) < 0.5 * s) { if (!one || score > one.score) one = p; } else if (score > one.score) { two = one; one = p; } else two = p;
      }
      if (one) found.push(one);
      if (two) found.push(two);
    }
  }
  // The best of each neighbourhood, brought into place.
  found.sort((p, q) => q.score - p.score);
  const same = (p: Spot, q: Spot, tight: number) => Math.hypot(p.c.x - q.c.x, p.c.y - q.c.y) < tight * q.k * K.size && Math.abs(Math.atan2(Math.sin(p.r - q.r), Math.cos(p.r - q.r))) < 0.25 && Math.abs(Math.log(p.k / q.k)) < 0.22;
  const pick: Spot[] = [];
  // Small shapes fit in many places by luck, so each range of sizes sends its own few.
  const range = (f: Spot) => Math.floor(Math.log2((f.k * K.size * m) / sizes[0]) / 1.05), sent = new Map<number, number>();
  for (const f of found) { const z = range(f), have = sent.get(z) ?? 0; if (have < 9 && f.score > 0.45 * found[0].score && !pick.some((q) => same(f, q, 0.3))) { pick.push(f); sent.set(z, have + 1); } }
  const exact = scorer(g, K);
  for (const p of pick) {
    p.score = exact(p);
    for (let f = 1; f > 0.08;) {
      let better = false;
      const d = 0.05 * f * p.k * K.size;
      for (const t of [{ c: { x: p.c.x + d, y: p.c.y } }, { c: { x: p.c.x - d, y: p.c.y } }, { c: { x: p.c.x, y: p.c.y + d } }, { c: { x: p.c.x, y: p.c.y - d } }, { r: p.r + 0.06 * f }, { r: p.r - 0.06 * f }, { k: p.k * (1 + 0.05 * f) }, { k: p.k / (1 + 0.05 * f) }]) {
        const q = { ...p, ...t }, e = exact(q);
        if (e > p.score + 1e-6) { Object.assign(p, q); p.score = e; better = true; }
      }
      if (!better) f /= 2;
    }
  }
  for (const p of pick) { p.off = offOf(K, p, at) / R; }
  pick.sort((p, q) => q.score - p.score);
  return pick.filter((p, i) => !pick.slice(0, i).some((q) => same(p, q, 0.2)));
}
/** How far a spot of the ground is outside the shape as it lies there. */
const offOf = (K: Kernel, p: { c: Px; k: number; r: number }, at: Px) => { const s = p.k * K.size, x = (at.x - p.c.x) / s, y = (at.y - p.c.y) / s, C = Math.cos(p.r), S = Math.sin(p.r), u = C * x + S * y, v = C * y - S * x; return holds(K.poly, u, v) ? 0 : edgeAway(K.poly, u, v) * s; };
type Kernel = ReturnType<typeof kernelOf>;
function scorer(g: Ground, K: Kernel) {
  const { w, h, b } = g, thin = g.line && widen(g.line, w, h, 1), val = (x: number, y: number) => { const X = Math.round(x), Y = Math.round(y); return X < 0 || Y < 0 || X >= w || Y >= h ? 0 : b[Y * w + X]; };
  return (p: { c: Px; k: number; r: number }) => {
    const s = p.k * K.size, C = Math.cos(p.r), S = Math.sin(p.r), band = Math.max(1.4, s * 0.03);
    let on = 0, edge = 0;
    for (const q of K.inner) on += val(p.c.x + s * (C * q.x - S * q.y), p.c.y + s * (S * q.x + C * q.y));
    for (const q of K.rim) {
      const x = p.c.x + s * (C * q.x - S * q.y), y = p.c.y + s * (S * q.x + C * q.y), nx = (C * q.nx - S * q.ny) * band, ny = (S * q.nx + C * q.ny) * band, a = val(x - nx, y - ny), o = val(x + nx, y + ny), X = Math.round(x), Y = Math.round(y);
      edge += a && o && thin && X >= 0 && Y >= 0 && X < w && Y < h && thin[Y * w + X] ? Math.max(a - o, LINE * a) : a - o;
    }
    return 0.35 * (on / K.inner.length) + 0.65 * (edge / N_RIM);
  };
}

/** The same building again nearby, as with blocks of flats: at the same size, turned any way, within reach of the phone. */
function twins(g: Ground, K: Kernel, p: { c: Px; k: number; r: number }, at: Px, R: number): Spot[] {
  const score = scorer(g, K), s = p.k * K.size, step = Math.max(1, s * 0.07), far = Math.max(...K.poly.map((q) => Math.hypot(q.x, q.y))), n = Math.ceil((far * s + R) / step), least = 0.72 * score(p), found: Spot[] = [];
  for (let t = 0; t < 24; t++) for (let v = -n; v <= n; v++) for (let u = -n; u <= n; u++) {
    const q = { c: { x: at.x + u * step, y: at.y + v * step }, k: p.k, r: p.r + (t * Math.PI) / 12 };
    if (Math.hypot(q.c.x - p.c.x, q.c.y - p.c.y) < 0.4 * s || g.b[Math.round(q.c.y) * g.w + Math.round(q.c.x)] < 0.5 || !quick(g, K, q, s)) continue;
    const e = score(q);
    if (e < least) continue;
    const off = offOf(K, q, at) / R;
    if (off > 1) continue;
    const i = found.findIndex((f) => Math.hypot(f.c.x - q.c.x, f.c.y - q.c.y) < 0.4 * s);
    if (i < 0) found.push({ ...q, score: e, off }); else if (e > found[i].score) found[i] = { ...q, score: e, off };
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 6);
}
const quick = (g: Ground, K: Kernel, p: { c: Px; r: number }, s: number) => {
  const C = Math.cos(p.r), S = Math.sin(p.r);
  let on = 0;
  for (let i = 0; i < 8; i++) { const q = K.inner[i % K.inner.length], X = Math.round(p.c.x + s * (C * q.x - S * q.y)), Y = Math.round(p.c.y + s * (S * q.x + C * q.y)); if (X >= 0 && Y >= 0 && X < g.w && Y < g.h) on += g.b[Y * g.w + X]; if (on < i - 1) return false; }
  return true;
};

// ---- What is built there ----------------------------------------------------------

/** On OneMap: colours that stand for open ground, water, roads and car parks. Everything else flat is built on. */
const OPEN = [[251, 248, 243], [172, 226, 164], [208, 248, 208], [109, 168, 228], [241, 245, 250], [250, 232, 162], [245, 194, 194]];
const BUILT = [[230, 223, 215], [223, 224, 236], [196, 172, 154], [204, 172, 102], [253, 248, 183]];
const LINES = [[215, 199, 180], [158, 162, 207], [178, 178, 172]];

/** The official map round a spot, reduced to what is building and what is not. */
export async function groundFromOneMap(at: LatLng, half: number, load: Fetcher = get): Promise<Ground> {
  const z = 18, c = toTilePx(at, z), per = haversine(at, fromTilePx({ x: c.x + 100, y: c.y }, z)) / 100, r = half / per, T = 256;
  const x0 = Math.floor((c.x - r) / T), y0 = Math.floor((c.y - r) / T), x1 = Math.floor((c.x + r) / T), y1 = Math.floor((c.y + r) / T), { w: W, h: H, data } = await squares(z, x0, y0, x1, y1, load);
  // Two map pixels to one here: 1.2 m, finer than the drawing needs.
  const w = W >> 1, h = H >> 1, b = new Float32Array(w * h), line = new Uint8Array(w * h), like = (i: number, l: number[][], d: number) => l.some(([R, G, B]) => Math.abs(data[i] - R) + Math.abs(data[i + 1] - G) + Math.abs(data[i + 2] - B) <= d);
  // White is road, but also the glow around lettering: near dark print it says nothing.
  const ink = new Uint8Array(w * h), printed = (R: number, G: number, B: number) => { const top = Math.max(R, G, B); return top < 125 || (top - Math.min(R, G, B) > 92 && Math.abs(R - 109) + Math.abs(G - 168) + Math.abs(B - 228) > 12 && Math.abs(R - 204) + Math.abs(G - 172) + Math.abs(B - 102) > 12); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (printed(data[i], data[i + 1], data[i + 2])) for (let v = (y - 5) >> 1; v <= (y + 5) >> 1; v++) for (let u = (x - 5) >> 1; u <= (x + 5) >> 1; u++) if (u >= 0 && v >= 0 && u < w && v < h) ink[v * w + u] = 1; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let on = 0, off = 0;
    const four = [(2 * y * W + 2 * x) * 4, (2 * y * W + 2 * x + 1) * 4, ((2 * y + 1) * W + 2 * x) * 4, ((2 * y + 1) * W + 2 * x + 1) * 4];
    if (four.some((i) => like(i, LINES, 14))) line[y * w + x] = 1;
    for (const i of four) if (like(i, BUILT, 8)) on++; else if (like(i, OPEN, 5) || (!ink[y * w + x] && data[i] + data[i + 1] + data[i + 2] > 752)) off++;
    b[y * w + x] = on + off ? on / (on + off) : -1;
  }
  fillIn(b, w, h);
  return { w, h, b, line, metersPerPx: per * 2, toGeo: (p) => fromTilePx({ x: p.x * 2 + x0 * T, y: p.y * 2 + y0 * T }, z), toPx: (g) => { const p = toTilePx(g, z); return { x: (p.x - x0 * T) / 2, y: (p.y - y0 * T) / 2 }; } };
}
/** Names and symbols hide what is under them: taken from what surrounds them. */
function fillIn(b: Float32Array, w: number, h: number) {
  for (let round = 0; round < 24; round++) {
    const was = b.slice();
    let left = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (was[p] >= 0) continue;
      let t = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && was[Y * w + X] >= 0) { t += was[Y * w + X]; n++; } }
      if (n) b[p] = t / n > 0.5 ? 1 : 0; else left++;
    }
    if (!left) break;
  }
  for (let p = 0; p < b.length; p++) if (b[p] < 0) b[p] = 0;
}

/** The same from outlines, for places without an official map. */
export function groundFromBuildings(list: Building[], at: LatLng, half: number): Ground {
  const per = 1.2, w = Math.ceil((2 * half) / per), h = w, b = new Float32Array(w * h), ky = 111320, kx = ky * Math.cos((at.lat * Math.PI) / 180);
  const toPx = (g: LatLng) => ({ x: w / 2 + ((g.lng - at.lng) * kx) / per, y: h / 2 - ((g.lat - at.lat) * ky) / per });
  for (const { ring } of list) {
    const p = ring.map(toPx), y0 = Math.max(0, Math.floor(Math.min(...p.map((q) => q.y)))), y1 = Math.min(h - 1, Math.ceil(Math.max(...p.map((q) => q.y))));
    for (let y = y0; y <= y1; y++) {
      const xs: number[] = [];
      p.forEach((a, i) => { const c = p[(i + 1) % p.length]; if (a.y > y + 0.5 !== c.y > y + 0.5) xs.push(a.x + ((y + 0.5 - a.y) * (c.x - a.x)) / (c.y - a.y)); });
      xs.sort((a, c) => a - c);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.round(xs[i])); x < Math.min(w, Math.round(xs[i + 1])); x++) b[y * w + x] = 1;
    }
  }
  return { w, h, b, metersPerPx: per, toPx, toGeo: (p) => ({ lng: at.lng + ((p.x - w / 2) * per) / kx, lat: at.lat - ((p.y - h / 2) * per) / ky }) };
}

// ---- All of it --------------------------------------------------------------------

export type Placement = OutlineFit & {
  ring: LatLng[]; official: boolean;
  /** How far the phone's position is outside the building, in metres; or, if "You are here" was found on the plan, how far from that. */ off: number;
};

/**
 * Ways the plan can lie on what is around `at`, best first. `reach`: how far off the phone's position may be, in metres.
 * `here`: the plan's own "You are here", which tells one way round from the other in a building that is nearly the same both ways.
 */
export async function placeByShape(outline: Px[], width: number, height: number, at: LatLng, reach: number, { here, pause, load, buildings }: {
  here?: Px; pause?: () => Promise<void>; load?: Fetcher; buildings?: (at: LatLng, radius: number) => Promise<Building[]>;
} = {}): Promise<Placement[]> {
  const sg = inSingapore(at), half = Math.min(300, reach + 170), list = sg || !buildings ? [] : await buildings(at, half);
  const g = sg ? await groundFromOneMap(at, half, load) : groundFromBuildings(list, at, half), K = kernelOf(outline), out: Placement[] = [];
  // The larger the shape, the more of the map it had to agree with.
  const worth = (s: Spot) => (s.score - 0.25 * s.off) * (1 + 0.12 * Math.log2(Math.max(1, (s.k * K.size * g.metersPerPx) / 14)));
  const spots = (await slide(g, outline, g.toPx(at), reach, pause)).sort((a, b) => worth(b) - worth(a)), rings: { c: Px; r: number }[] = [];
  const add = (fits: OutlineFit[], ring: LatLng[]) => {
    for (const f of fits) {
      if (f.match < 0.5) continue;
      const i = out.findIndex((o) => near(o.ref, f.ref, width, height)), mine = outline.map((p) => pxToGeo(f.ref, p));
      if (i >= 0 && out[i].match >= f.match) continue; // the same place met twice: the better one stays
      const p = { ...f, ring, official: sg, off: here ? haversine(pxToGeo(f.ref, here), at) : outside(mine, at) };
      if (i >= 0) out[i] = p; else out.push(p);
    }
  };
  const attempt = async (s: Spot) => {
    await pause?.();
    const lay = (p: Px) => { const x = s.k * (p.x - K.c.x), y = s.k * (p.y - K.c.y), C = Math.cos(s.r), S = Math.sin(s.r); return g.toGeo({ x: s.c.x + C * x - S * y, y: s.c.y + S * x + C * y }); };
    const rough = outline.map(lay), ring = sg ? await officialOutline(rough, load).catch(() => null) : ringUnder(list, rough);
    if (!ring) return;
    const c = kernelOf(ring.map(g.toPx).slice(0, -1)).c;
    // A building met before is tried only the new way round.
    if (rings.some((q) => Math.hypot(q.c.x - c.x, q.c.y - c.y) < 3 && Math.abs(Math.sin((q.r - s.r) / 2)) < 0.1)) return;
    // Both ways round, for the best building; for the others, the way it was found.
    add(fitOutline(outline, ring, width, height, rings.length ? s.r : undefined), ring);
    rings.push({ c, r: s.r });
  };
  for (const s of spots.slice(0, 12)) {
    // Once one fits this well with the phone inside it, only others that looked nearly as good can still matter.
    const best = Math.max(0, ...out.map((o) => (o.off < 5 ? o.match : 0)));
    if (worth(s) < (best > 0.93 ? 0.88 : 0.72) * worth(spots[0])) break;
    await attempt(s);
  }
  // Whatever won, is there another one like it?
  const best = out.sort((a, b) => rank(b) - rank(a))[0];
  if (best && best.match > 0.75) {
    const a = g.toPx(pxToGeo(best.ref, K.c)), b = g.toPx(pxToGeo(best.ref, { x: K.c.x + K.size, y: K.c.y }));
    for (const s of twins(g, K, { c: a, k: Math.hypot(b.x - a.x, b.y - a.y) / K.size, r: Math.atan2(b.y - a.y, b.x - a.x) }, g.toPx(at), reach / g.metersPerPx)) await attempt(s);
  }
  // A red label is easily taken for "You are here". If it is nowhere near the phone in any place that fits well, it is not that.
  if (here && out.length) {
    const top = Math.max(...out.map((o) => o.match));
    if (!out.some((o) => o.match > top - 0.08 && o.off < 35)) for (const o of out) o.off = outside(outline.map((p) => pxToGeo(o.ref, p)), at);
  }
  out.sort((a, b) => rank(b) - rank(a));
  // The outline was followed from a rough position. Followed again from the settled one, it takes in what belongs to it.
  for (let n = 0; sg && n < Math.min(3, out.length); n++) for (let round = 0; round < 2 && out[n].match > 0.75; round++) {
    const was = out[n], ring = await officialOutline(outline.map((p) => pxToGeo(was.ref, p)), load).catch(() => null), p = g.toPx(pxToGeo(was.ref, K.c)), q = g.toPx(pxToGeo(was.ref, { x: K.c.x + K.size, y: K.c.y }));
    const f = ring && fitOutline(outline, ring, width, height, Math.atan2(q.y - p.y, q.x - p.x))[0];
    if (!f || f.match <= was.match + 0.002) break;
    out[n] = { ...was, ...f, ring };
  }
  out.sort((a, b) => rank(b) - rank(a));
  for (let n = out.length - 1; n > 0; n--) if (out.slice(0, n).some((o) => near(o.ref, out[n].ref, width, height))) out.splice(n, 1);
  return out;
}
/** Shape counts most; among equals, where the phone was. */
export const rank = (p: Placement) => p.match - Math.min(0.12, p.off / 500);
/**
 * Sure enough to need no question: the shapes agree well, and any other that agrees about as well is too far from the phone
 * to be meant. GPS indoors is off by tens of metres, so it does not settle which of two twins it is.
 */
export const certain = (l: Placement[]) => !!l[0] && l[0].match >= 0.86 && l.slice(1).every((p) => l[0].match - p.match > 0.06 || p.off - l[0].off > 50);

const near = (a: GeoRef, b: GeoRef, w: number, h: number) => { const d = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }].map((p) => haversine(pxToGeo(a, p), pxToGeo(b, p))); return Math.max(...d) < 0.3 * Math.hypot(w, h) * a.metersPerPx; };
const outside = (ring: LatLng[], at: LatLng) => { const kx = 111320 * Math.cos((at.lat * Math.PI) / 180), p = ring.map((g) => ({ x: (g.lng - at.lng) * kx, y: (g.lat - at.lat) * 111320 })); return holds(p, 0, 0) ? 0 : edgeAway(p, 0, 0); };
function ringUnder(list: Building[], rough: LatLng[]): LatLng[] | null {
  const c = { lat: rough.reduce((t, p) => t + p.lat, 0) / rough.length, lng: rough.reduce((t, p) => t + p.lng, 0) / rough.length };
  return list.map((b) => ({ b, d: outside(b.ring, c) })).sort((p, q) => p.d - q.d || q.b.ring.length - p.b.ring.length)[0]?.b.ring ?? null;
}
