import { inRing } from './ring';
import { close, fillHoles, removeSmall, slide, thin } from './raster';
import { geoToPx, fitGeoRef, GeoRef, pxToGeo, withTies } from './georef';
import { applyH, H, homography, isConvexQuad } from './homography';
import type { Raster } from './raster';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Placing a park sign by its roads, with nothing pinned. What is DRAWN is the kernel, slid over the real network: at every
 * turn and size, with the phone's own spot anywhere on the sign. A sign leaves many streets out, so "is every real street
 * drawn here?" is the wrong question; "is there a real street under every drawn one, running the same way?" is the right one.
 */
export type Stroke = { x: number; y: number; /** Which way it runs, 0..pi. */ a: number; /** What it is part of, and so what it has to lie on: ROAD if not said. */ k?: number };
/** A road; a line in dark green, which is a park connector or a road with one; the edge of water; the edge of a park. */
export const ROAD = 0, GREEN = 1, WATER = 2, RIM = 3;
/** What there is to lie on. `big`, `wide`: the part of the roads and the water that no sign would leave out. */
export type World = { roads: LatLng[][]; big?: LatLng[][]; green?: LatLng[][]; /** Those of them that a sign can be expected to show. */ listed?: LatLng[][]; water?: LatLng[][]; wide?: LatLng[][]; rims?: LatLng[][] };
const worldOf = (w: LatLng[][] | World): World => (Array.isArray(w) ? { roads: w } : w);
/** By kind of stroke: the real lines it may lie on. */
const groundOf = (w: World): LatLng[][][] => [w.roads, [...w.roads, ...(w.green ?? [])], w.water ?? [], w.rims ?? []];

/**
 * Spots along the drawn roads, evenly spread, with the way the road runs there: any band darker than what lies on both sides
 * of it, grey or in a route's colour, but not blue (water), not lettering. Blots (trees, icons) run no way at all and drop
 * out, and so do the sign's own frame and a circle drawn round the map.
 */
/** How a map draws its roads: darker than the paper, paler than what is around them, or in the grey of a print that was cleaned and recoloured. */
export type RoadsAs = 'dark' | 'light' | 'grey';

export function strokesOf(r: Raster, most = 520, as: RoadsAs = 'dark', ring?: Px[]): Stroke[] {
  const { w, h, data } = r, n = w * h, side = Math.max(w, h), lum = new Float32Array(n), band = new Uint8Array(n), W2 = Math.max(4, Math.round(side * 0.011));
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  for (let y = W2; y < h - W2; y++) for (let x = W2; x < w - W2; x++) {
    const p = y * w + x, i = p * 4, v = lum[p], a = data[i], b = data[i + 1], c = data[i + 2];
    if (as === 'grey') { if ((v > 150 && v < 205 && Math.max(a, b, c) - Math.min(a, b, c) < 16) || orange(a, b, c)) band[p] = 1; continue; }
    if (as === 'light') {
      // Pale, without a colour of its own, and no wider than a road: darker on both sides, not far off.
      if (v < 165 || Math.max(a, b, c) - Math.min(a, b, c) > 42) continue;
      const dark = (dx: number, dy: number) => { for (let t = 3; t <= 2.6 * W2; t += 2) { const X = Math.round(x + dx * t), Y = Math.round(y + dy * t); if (X < 0 || Y < 0 || X >= w || Y >= h) return false; if (v - lum[Y * w + X] > 32) return true; } return false; };
      for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]]) if (dark(dx, dy) && dark(-dx, -dy)) { band[p] = 1; break; }
      continue;
    }
    if (v > 238 || v < 45 || (c > a + 14 && c > b - 6)) continue;
    // Lighter on both sides, in some direction, within the width of a road.
    for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]]) {
      const q = Math.round(dy * W2) * w + Math.round(dx * W2), m = Math.min(lum[p - q], lum[p + q]);
      if (m - v > 13) { band[p] = 1; break; }
    }
  }
  // Wide ones by their middle line.
  if (as !== 'dark') { const m = removeSmall(close({ w, h, data: band }), Math.round(0.00012 * n)); if (as === 'light') streetsOnly(m, side); band.set(thin(m).data); }
  const out = along(band, w, h, ring);
  if (as === 'dark') for (const p of out) if (greenAt(r, p)) p.k = GREEN;
  const mixed = out.map((p, i) => ({ p, o: (i * 0.61803398875) % 1 })).sort((p, q) => p.o - q.o).map((v) => v.p);
  return (ring || as === 'light' ? mixed : withoutCircle(mixed, side)).slice(0, most);
}

/** A road with a cycling path on it, on NParks' signs. */
const orange = (a: number, b: number, c: number) => a > 190 && a - c > 55 && a - b > 18 && b - c > 18 && a - b < 110;
const isRoute = (a: number, b: number, c: number) => a > b + 30 && a > c + 30 && a < 225 && b < 130 && c < 130;
const isGreen = (a: number, b: number, c: number) => b > a + 14 && b > c + 2 && 0.299 * a + 0.587 * b + 0.114 * c < 118 && a < 75;
const greenAt = ({ w, h, data }: Raster, p: Stroke) => { let n = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const i = (Math.max(0, Math.min(h - 1, Math.round(p.y) + y)) * w + Math.max(0, Math.min(w - 1, Math.round(p.x) + x))) * 4; if (isGreen(data[i], data[i + 1], data[i + 2])) n++; } return n > 4; };

/** Spots evenly along thin lines, with the way each runs there. */
export function along(band: Uint8Array, w: number, h: number, ring?: Px[], k?: number): Stroke[] {
  const side = Math.max(w, h);
  const R = Math.max(6, Math.round(side * 0.012)), gap = Math.max(3, Math.round(side * 0.006)), gw = Math.ceil(w / gap), taken = new Uint8Array(gw * Math.ceil(h / gap)), out: Stroke[] = [], rim = 0.03 * side;
  const mx0 = ring ? ring.reduce((t, p) => t + p.x, 0) / ring.length : 0, my0 = ring ? ring.reduce((t, p) => t + p.y, 0) / ring.length : 0, inner = ring?.map((p) => ({ x: mx0 + (p.x - mx0) * 0.97, y: my0 + (p.y - my0) * 0.97 }));
  for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
    if (!band[y * w + x] || x < rim || y < rim || x > w - rim || y > h - rim) continue;
    const c = Math.floor(y / gap) * gw + Math.floor(x / gap);
    if (taken[c]) continue;
    let m = 0, mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
    for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) if (u * u + v * v <= R * R && band[(y + v) * w + x + u]) { m++; mx += u; my += v; xx += u * u; xy += u * v; yy += v * v; }
    if (m < 1.6 * R) continue;
    mx /= m; my /= m; xx = xx / m - mx * mx; xy = xy / m - mx * my; yy = yy / m - my * my;
    const mid = (xx + yy) / 2, e = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy);
    if (Math.hypot(mx, my) > 0.3 * R || e < 0.7 * mid || mid + e < 0.2 * R * R) continue;
    if (inner && !inRing(inner, { x, y })) continue;
    taken[c] = 1;
    const a = 0.5 * Math.atan2(2 * xy, xx - yy);
    out.push({ x: x + mx, y: y + my, a: a < 0 ? a + Math.PI : a, ...(k ? { k } : {}) });
  }
  return out;
}

/** In no order, so that the first so many are spread over the whole sign. */
export const mix = (l: Stroke[]) => l.map((p, i) => ({ p, o: (i * 0.61803398875) % 1 })).sort((p, q) => p.o - q.o).map((v) => v.p);

/**
 * Everything on a sign that has a real line to lie on: its roads, its park connectors, and the edges of its water. Each
 * kind has a share of the whole, or a long coast would outvote the streets.
 */
export function drawnOn(r: Raster, as: RoadsAs, ring?: Px[], world?: World): { /** For fitting. */ strokes: Stroke[]; /** All there is. */ all: Stroke[] } {
  const { w, h, data } = r, n = w * h, side = Math.max(w, h), roads = strokesOf(r, 1e9, as, ring), all = [...roads];
  if (as === 'grey') {
    const m = new Uint8Array(n); for (let p = 0, i = 0; p < n; p++, i += 4) if (isGreen(data[i], data[i + 1], data[i + 2])) m[p] = 1;
    const paths = along(thin(removeSmall(close({ w, h, data: m }), Math.round(0.0002 * n))).data, w, h, ring, GREEN);
    // A route picked out in brown or red runs along a connector: one path, not two beside each other.
    m.fill(0); for (let p = 0, i = 0; p < n; p++, i += 4) if (isRoute(data[i], data[i + 1], data[i + 2])) m[p] = 1;
    for (const p of along(thin(removeSmall(close({ w, h, data: m }), Math.round(0.0015 * n))).data, w, h, ring, GREEN)) if (!paths.some((q) => Math.abs(q.x - p.x) < 0.015 * side && Math.abs(q.y - p.y) < 0.015 * side)) paths.push(p);
    all.push(...paths);
  }
  if (world?.water?.length && as !== 'light') {
    const m = new Uint8Array(n); for (let p = 0, i = 0; p < n; p++, i += 4) if (data[i + 2] > data[i] + 30 && data[i + 2] > data[i + 1] + 4 && data[i + 1] > data[i] && data[i + 2] > 95) m[p] = 1;
    // Names and symbols on it are water too.
    const wet = fillHoles(removeSmall({ w, h, data: slide(slide(Float32Array.from(m), w, h, 3, true), w, h, 3, false) as unknown as Uint8Array }, Math.round(0.001 * n)), Math.round(0.002 * n)).data, edge = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1, p = y * w + 1; x < w - 1; x++, p++) if (wet[p] && !(wet[p - 1] && wet[p + 1] && wet[p - w] && wet[p + w])) edge[p] = 1;
    all.push(...along(edge, w, h, ring, WATER));
  }
  const by = [ROAD, GREEN, WATER].map((k) => mix(all.filter((p) => (p.k ?? ROAD) === k))), first = [200, 50, 50], most = [520, 130, 100], order = (l: Stroke[]) => mix(l).sort((p, q) => rank(p) - rank(q));
  // Where it lies is for all of them to say. How exactly, mostly for the roads: water and greenery are drawn with a free hand.
  return { strokes: [...order(by.flatMap((l, k) => l.slice(0, first[k]))), ...order(by.flatMap((l, k) => l.slice(first[k], most[k])))], all };
}
const rank = (p: Stroke) => (Math.sin(p.x * 12.9898 + p.y * 78.233) * 43758.5453) % 1;

/** Roads hang together over a good part of the map. Gaps between letters, roofs and symbols do not. */
function longOnly(m: { w: number; h: number; data: Uint8Array }, least: number) {
  const { w, h, data } = m, seen = new Uint8Array(w * h), stack: number[] = [];
  for (let s = 0; s < seen.length; s++) {
    if (!data[s] || seen[s]) continue;
    const all: number[] = []; let x0 = w, x1 = 0, y0 = h, y1 = 0;
    seen[s] = 1; stack.push(s);
    while (stack.length) { const p = stack.pop()!, x = p % w, y = (p - x) / w; all.push(p); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < seen.length && data[q] && !seen[q]) { seen[q] = 1; stack.push(q); } }
    if (Math.hypot(x1 - x0, y1 - y0) < least) for (const p of all) data[p] = 0;
  }
}

/** Streets, rather than the driveways off them, if the map has both; and no open ground. */
function streetsOnly(m: { w: number; h: number; data: Uint8Array }, side: number) {
  const { w, h } = m, least = 0.14 * side, count = (d: Uint8Array) => d.reduce((t, v) => t + v, 0);
  // What is left of it after shrinking by R, grown back: whatever is wider than 2R.
  const wider = (d: Uint8Array, R: number) => slide(slide(Float32Array.from(d), w, h, R, false), w, h, R + 1, true);
  m.data.set(fillHoles(m, Math.round(0.0003 * w * h)).data);
  const open = wider(m.data, Math.round(0.017 * side));
  for (let p = 0; p < w * h; p++) if (open[p]) m.data[p] = 0;
  longOnly(m, least);
  const broad = wider(m.data, Math.max(1, Math.round(0.0032 * side))), o = { w, h, data: m.data.map((v, p) => (v && broad[p] ? 1 : 0)) as Uint8Array };
  longOnly(o, least);
  if (count(o.data) > 0.4 * count(m.data)) m.data.set(o.data);
}

/** A circle drawn round the map is not a road: found from pairs of strokes, whose square lines meet in its middle. */
function withoutCircle(s: Stroke[], side: number): Stroke[] {
  let best: { x: number; y: number; r: number; n: number } | null = null;
  const on = (c: { x: number; y: number; r: number }, p: Stroke) => { const d = Math.hypot(p.x - c.x, p.y - c.y); return Math.abs(d - c.r) < 0.012 * side && Math.abs(Math.cos(Math.atan2(p.y - c.y, p.x - c.x) - p.a)) < 0.2; };
  for (let i = 0; i < Math.min(140, s.length); i++) for (let j = i + 1; j < Math.min(140, s.length); j++) {
    const p = s[i], q = s[j], a = { x: -Math.sin(p.a), y: Math.cos(p.a) }, b = { x: -Math.sin(q.a), y: Math.cos(q.a) }, det = a.x * b.y - a.y * b.x;
    if (Math.abs(det) < 0.35) continue;
    const t = ((q.x - p.x) * b.y - (q.y - p.y) * b.x) / det, c = { x: p.x + t * a.x, y: p.y + t * a.y, r: Math.abs(t) };
    if (c.r < 0.25 * side || c.r > 0.75 * side || Math.abs(Math.hypot(q.x - c.x, q.y - c.y) - c.r) > 0.02 * side) continue;
    let n = 0;
    for (let k = 0; k < s.length; k += 2) if (on(c, s[k])) n++;
    if (!best || n > best.n) best = { ...c, n };
  }
  if (!best || best.n * 2 < Math.max(24, 0.07 * s.length)) return s;
  const c = best;
  // Inside it is the map; outside, the board.
  return s.filter((p) => !on(c, p) && Math.hypot(p.x - c.x, p.y - c.y) < c.r * 1.01);
}

/** A sign of a few streets is drawn to be read, not measured: its roads are off by metres, however large the drawing. */
const FINE = 2;

const WAYS = 12;
const wayOf = (a: number) => ((Math.round((a / Math.PI) * WAYS) % WAYS) + WAYS) % WAYS;
type Net = { size: number; /** Column and row of the phone; not the grid's own middle, if that was put elsewhere. */ px: number; py: number; m: Uint16Array; /** How often a spot thrown down anywhere has a road running that way. */ chance: Float64Array };
/** The same for every kind of stroke, one grid after the other: `m` from `k * size * size`, `chance` from `k * WAYS`. */
function netsOf(ground: Px[][][], ...[reach, cell, R, known, spot]: [number, number, number, number, Px?]): Net {
  const l = ground.map((g) => (g.length ? netOf(g, reach, cell, R, known, spot) : null)), a = l.find((v) => v)!, m = new Uint16Array(a.m.length * l.length), chance = new Float64Array(WAYS * l.length);
  l.forEach((v, k) => { if (v) { m.set(v.m, k * a.m.length); chance.set(v.chance, k * WAYS); } });
  return { ...a, m, chance };
}

/** The real roads round a spot (the phone, unless said), north up, as a grid: per cell, which ways a road runs within `R` cells. `cell` in metres. */
function netOf(roads: Px[][], reach: number, cell: number, R: number, known: number, spot: Px = { x: 0, y: 0 }): Net {
  const mid = Math.ceil(reach / cell) + 2, px = mid - Math.round(spot.x / cell), py = mid - Math.round(spot.y / cell), size = 2 * mid + 1, m = new Uint16Array(size * size), line = new Uint16Array(size * size);
  for (const l of roads) for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], ax = a.x / cell + px, ay = a.y / cell + py, bx = b.x / cell + px, by = b.y / cell + py;
    if (Math.max(ax, bx) < -R || Math.max(ay, by) < -R || Math.min(ax, bx) > size + R || Math.min(ay, by) > size + R) continue;
    let t = Math.atan2(by - ay, bx - ax); if (t < 0) t += Math.PI;
    const w = wayOf(t), bits = (1 << w) | (1 << (w + 1) % WAYS) | (1 << (w + WAYS - 1) % WAYS), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let s = 0; s <= n; s++) { const x = Math.round(ax + ((bx - ax) * s) / n), y = Math.round(ay + ((by - ay) * s) / n); if (x >= 0 && y >= 0 && x < size && y < size) line[y * size + x] |= bits; }
  }
  // Wider by R on all sides: along the rows, then down the columns.
  const tmp = new Uint16Array(line.length);
  for (let p = 0; p < line.length; p++) { const b = line[p]; if (b) { const x = p % size, a = p - Math.min(R, x), z = p + Math.min(R, size - 1 - x); for (let q = a; q <= z; q++) tmp[q] |= b; } }
  for (let p = 0; p < tmp.length; p++) { const b = tmp[p]; if (b) for (let q = Math.max(p % size, p - R * size); q <= p + R * size && q < m.length; q += size) m[q] |= b; }
  const chance = new Float64Array(WAYS);
  let n = 0;
  // Judged where roads are known: past that the grid is empty only because nobody asked.
  for (let p = 0; p < m.length; p += 5) { const x = p % size - px, y = (p - (p % size)) / size - py; if (Math.hypot(x, y) * cell > known) continue; n++; const b = m[p]; if (b) for (let k = 0; k < WAYS; k++) if (b & (1 << k)) chance[k]++; }
  for (let k = 0; k < WAYS; k++) chance[k] = Math.min(0.9, chance[k] / n);
  return { size, px, py, m, chance };
}

export type Guess = { /** Where the phone is on the sign, in field pixels. */ x: number; y: number; /** Turn from north-up to the picture. */ turn: number; /** Metres per field pixel. */ m: number; /** How far beyond chance, in standard deviations. */ z: number; /** Share of the drawn roads with a real one under them. */ share: number };

/** The best few ways the drawn roads lie on the real ones. `phone` must be on the sign; `range`: metres across the sign's longer side. */
export async function slideRoads(f: { w: number; h: number }, strokes: Stroke[], phone: LatLng, lines: LatLng[][] | World, range: [number, number], { north, at: spot, pause = async () => {}, note = () => {} }: { north?: number; /** Where on the sign the phone is, if the sign says so, and how far off that may be, in its pixels. */ at?: Px & { r: number }; pause?: () => Promise<void>; note?: (share: number) => void } = {}): Promise<Guess[]> {
  const side = Math.max(f.w, f.h), K = side / 250, kx = 111320 * Math.cos((phone.lat * Math.PI) / 180), ground = groundOf(worldOf(lines)).map((g) => g.map((l) => l.map((g) => ({ x: (g.lng - phone.lng) * kx, y: -(g.lat - phone.lat) * 111320 }))));
  const known = 0.9 * Math.max(1, ...ground[0].map((l) => Math.min(Math.hypot(l[0].x, l[0].y), Math.hypot(l[l.length - 1].x, l[l.length - 1].y))));
  const pts = strokes.slice(0, 180), n = pts.length, FIRST = 40, GLANCE = 13, TURNS = 108, RATIO = 1.07, diag = Math.hypot(f.w, f.h);
  if (n < 60 || !ground[0].length) return [];
  const all: Guess[] = [], steps = Math.ceil(Math.log(range[1] / range[0]) / Math.log(RATIO)), off = new Int32Array(n), bit = new Uint16Array(n), STEP = 3, gw = Math.floor(f.w / K), gh = Math.floor(f.h / K);
  const [left, right] = spot ? [Math.max(1, Math.floor((spot.x - spot.r) / K)), Math.min(gw, Math.ceil((spot.x + spot.r) / K))] : [1, gw], [top, bottom] = spot ? [Math.max(1, Math.floor((spot.y - spot.r) / K)), Math.min(gh, Math.ceil((spot.y + spot.r) / K))] : [1, gh];
  for (let q = 0; q <= steps; q++) {
    note(q / steps); await pause();
    const m = (range[0] * RATIO ** q) / side, net = netsOf(ground, diag * m, K * m, 2, known), { size, px: mid, m: G, chance } = net;
    for (let r = 0; r < TURNS; r++) {
      const turn = (r * 2 * Math.PI) / TURNS;
      if (north !== undefined && Math.cos(turn - north) < 0.97) continue;
      if (r % 5 === 4) await pause();
      // From the picture back to north-up.
      const c = Math.cos(-turn), s = Math.sin(-turn);
      let e = 0, v = 0, e1 = 0, v1 = 0, need0 = 0;
      for (let i = 0; i < n; i++) {
        const p = pts[i], X = p.x / K, Y = p.y / K, w = wayOf(((p.a - turn) % Math.PI + Math.PI) % Math.PI), kind = p.k ?? ROAD;
        off[i] = kind * size * size + Math.round(s * X + c * Y) * size + Math.round(c * X - s * Y); bit[i] = 1 << w;
        const by = chance[kind * WAYS + w]; e += by; v += by * (1 - by);
        if (i === GLANCE - 1) need0 = e + 0.4 * Math.sqrt(v);
        if (i === FIRST - 1) { e1 = e; v1 = v; }
      }
      const need1 = Math.max(0.3 * FIRST, e1 + 2 * Math.sqrt(v1)), sd = Math.sqrt(v) || 1;
      let a: Guess | null = null, b: Guess | null = null;
      for (let y = top; y < bottom; y += STEP) for (let x = left; x < right; x += STEP) {
        const at = (mid - Math.round(s * x + c * y)) * size + mid - Math.round(c * x - s * y);
        let t = 0, i = 0;
        // Most spots are hopeless, which a glance at a few strokes tells.
        for (; i < GLANCE; i++) if (G[at + off[i]] & bit[i]) t++;
        if (t < need0) continue;
        for (; i < FIRST; i++) if (G[at + off[i]] & bit[i]) t++;
        if (t < need1) continue;
        for (; i < n; i++) if (G[at + off[i]] & bit[i]) t++;
        const z = (t - e) / sd;
        if (b && z <= b.z) continue;
        const g = { x: x * K, y: y * K, turn, m, z, share: t / n };
        if (!a || Math.hypot(a.x - g.x, a.y - g.y) < 0.08 * side) { if (!a || z > a.z) a = g; } else if (z > a.z) { b = a; a = g; } else b = g;
      }
      if (a) all.push(a);
      if (b) all.push(b);
    }
  }
  all.sort((p, q) => q.z - p.z);
  const picked: Guess[] = [];
  for (const g of all) { if (picked.length >= 12) break; if (!picked.some((o) => alike(o, g, side, 1))) picked.push(g); }
  // Finer: with all strokes, and the closer the better.
  const out: Guess[] = [], some = strokes.slice(0, 260);
  for (const g of picked) {
    await pause();
    const cell = Math.max(FINE, (K / 2) * g.m), middle = applyH(asH(g), { x: f.w / 2, y: f.h / 2 }), nets = [1, 3, 6].map((R) => netsOf(ground, 0.6 * diag * g.m, cell, R, known, middle));
    const value = (o: Guess, tell = false) => {
      const c = Math.cos(-o.turn), s = Math.sin(-o.turn), k = o.m / cell;
      let z = 0, share = 0;
      nets.forEach((net, j) => {
        let t = 0, e = 0, v = 0;
        for (const p of some) { const w = wayOf(((p.a - o.turn) % Math.PI + Math.PI) % Math.PI), X = (p.x - o.x) * k, Y = (p.y - o.y) * k, u = net.px + Math.round(c * X - s * Y), y = net.py + Math.round(s * X + c * Y); const kind = p.k ?? ROAD, by = net.chance[kind * WAYS + w]; if (u >= 0 && y >= 0 && u < net.size && y < net.size && net.m[(kind * net.size + y) * net.size + u] & (1 << w)) t++; e += by; v += by * (1 - by); }
        z += (t - e) / Math.sqrt(v || 1) / 3;
        if (j === 1) share = t / some.length;
      });
      if (tell) o.share = share;
      return z;
    };
    const b = { ...g }; b.z = value(b);
    for (let q = 1; q > 0.1;) {
      let better = false;
      await pause();
      for (const u of [{ turn: b.turn + 0.03 * q }, { turn: b.turn - 0.03 * q }, { m: b.m * (1 + 0.03 * q) }, { m: b.m / (1 + 0.03 * q) }, { x: b.x + 0.012 * side * q }, { x: b.x - 0.012 * side * q }, { y: b.y + 0.012 * side * q }, { y: b.y - 0.012 * side * q }]) { const o = { ...b, ...u }; o.z = value(o); if (o.z > b.z + 1e-6) { Object.assign(b, o); better = true; } }
      if (!better) q /= 2;
    }
    value(b, true);
    const i = out.findIndex((o) => alike(o, b, side, 1));
    if (i < 0) out.push(b); else if (b.z > out[i].z) out[i] = b;
  }
  return out.sort((p, q) => q.z - p.z);
}
const alike = (a: Guess, b: Guess, side: number, k: number) => Math.abs(Math.log(a.m / b.m)) < 0.07 * k && Math.cos(a.turn - b.turn) > 0.99 && Math.hypot(a.x - b.x, a.y - b.y) < 0.05 * side * k;

/** Three pins that say the same as a guess. */
export function pinsOf(g: Guess, phone: LatLng, w: number, h: number, scale: number): ControlPoint[] {
  return [[0.1, 0.1], [0.9, 0.15], [0.5, 0.9]].map(([u, v], i) => ({ id: `auto${i}`, px: { x: u * w * scale, y: v * h * scale }, geo: onGround(asH(g), phone, u * w, v * h) }));
}
/** Picture to metres east and south of the phone. */
const asH = (g: Guess): H => { const c = g.m * Math.cos(-g.turn), s = g.m * Math.sin(-g.turn); return [c, -s, -c * g.x + s * g.y, s, c, -s * g.x - c * g.y, 0, 0, 1]; };
const onGround = (H_: H, phone: LatLng, x: number, y: number): LatLng => { const q = applyH(H_, { x, y }); return { lat: phone.lat - q.y / 111320, lng: phone.lng + q.x / (111320 * Math.cos((phone.lat * Math.PI) / 180)) }; };

/** The view that takes many points to many others as nearly as possible. */
function fitMany(t: { from: Px; to: Px }[]): H | null {
  const k = 1 / Math.max(1, ...t.map((v) => Math.hypot(v.to.x, v.to.y))), f = 1 / Math.max(1, ...t.map((v) => Math.hypot(v.from.x, v.from.y))), A = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const { from, to } of t) {
    const x = from.x * f, y = from.y * f, u = to.x * k, v = to.y * k;
    for (const [row, r] of [[[x, y, 1, 0, 0, 0, -x * u, -y * u], u], [[0, 0, 0, x, y, 1, -x * v, -y * v], v]] as [number[], number][]) for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += row[i] * row[j]; A[i][8] += row[i] * r; }
  }
  for (let i = 6; i < 8; i++) A[i][i] += 0.002 * t.length; // no wilder a tilt than the points ask for
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const q = A[r][c] / A[c][c]; for (let j = c; j < 9; j++) A[r][j] -= q * A[c][j]; }
  }
  const m = A.map((r, i) => r[8] / r[i]);
  return [(m[0] * f) / k, (m[1] * f) / k, m[2] / k, (m[3] * f) / k, (m[4] * f) / k, m[5] / k, m[6] * f, m[7] * f, 1];
}

export type Laid = { /** Pins all over the sign, for a placement that bends with it. */ pins: ControlPoint[]; /** Share of the drawn roads with a real one close under them, running the same way. */ share: number };

/**
 * From a guess to the exact placement: first the sign is let tilt, as a photo taken at an angle does; then each part of it
 * is let shift a little by itself, since signs are drawings and not surveys.
 */
export async function layDown(r: { w: number; h: number }, strokes: Stroke[], phone: LatLng, lines: LatLng[][] | World, g: Guess, scale: number, pause: () => Promise<void> = async () => {}): Promise<Laid> {
  const { w, h } = r, side = Math.max(w, h), kx = 111320 * Math.cos((phone.lat * Math.PI) / 180), ground = groundOf(worldOf(lines)).map((g) => g.map((l) => l.map((q) => ({ x: (q.lng - phone.lng) * kx, y: -(q.lat - phone.lat) * 111320 }))));
  const cell = Math.max(FINE, (side / 500) * g.m), reach = 0.65 * Math.hypot(w, h) * g.m, middle = applyH(asH(g), { x: w / 2, y: h / 2 }), known = 0.9 * Math.max(1, ...ground[0].map((l) => Math.hypot(l[0].x, l[0].y))), nets = [1, 2, 4, 7, 11].map((R) => netsOf(ground, reach, cell, R, known, middle));
  // Moves as corners of the picture on the ground: eight numbers, all metres.
  const box = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], base = asH(g), corners = box.map((p) => applyH(base, p));
  const hits = (H_: H, list: Stroke[], dx = 0, dy = 0, only?: number) => {
    let z = 0;
    const [a, b, c, d, e, f, g_, h_] = H_, { px, py, size } = nets[0];
    for (let i = 0; i < list.length; i++) {
      const p = list[i], q = 1 / (g_ * p.x + h_ * p.y + 1), x = (a * p.x + b * p.y + c) * q, y = (d * p.x + e * p.y + f) * q;
      const u = px + Math.round((x + dx) / cell), v = py + Math.round((y + dy) / cell);
      if (u < 0 || v < 0 || u >= size || v >= size) continue;
      // Which way the stroke runs once it is on the ground.
      const C = Math.cos(p.a), S = Math.sin(p.a), k = g_ * C + h_ * S;
      let t = Math.atan2(d * C + e * S - y * k, a * C + b * S - x * k); if (t < 0) t += Math.PI;
      const bit = 1 << wayOf(t % Math.PI), at = ((p.k ?? ROAD) * size + v) * size + u, on = nets;
      if (only !== undefined) { if (on[only].m[at] & bit) z++; } else for (let j = 0; j < on.length; j++) if (on[j].m[at] & bit) { z += on.length - j; break; }
    }
    return z / list.length;
  };
  // A tilt, not a collapse: squeezed onto one road, everything fits.
  const sane = (M: H | null): M is H => {
    if (!M) return false;
    const c = box.map((p) => applyH(M, p)), k = (i: number, j: number) => Math.hypot(c[i].x - c[j].x, c[i].y - c[j].y) / (Math.hypot(box[i].x - box[j].x, box[i].y - box[j].y) * g.m), l = [k(0, 1), k(1, 2), k(2, 3), k(3, 0), k(0, 2), k(1, 3)];
    return isConvexQuad(c) && Math.min(...l) > 0.6 && Math.max(...l) < 1.7 && box.every((p) => M[6] * p.x + M[7] * p.y + 1 > 0.4);
  };
  const some = strokes.slice(0, 260);
  let H_ = base, best = hits(base, some);
  for (const from of [2, 1]) for (let q = from; q > 0.06;) {
    let better = false;
    await pause();
    const d = 0.03 * side * g.m * q;
    // Single corners, and pairs: a tilt moves two together.
    for (const set of [[0], [1], [2], [3], [0, 1], [1, 2], [2, 3], [3, 0], [0, 2], [1, 3], [0, 1, 2, 3]]) for (const [x, y] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
      const c = corners.map((p, i) => (set.includes(i) ? { x: p.x + x, y: p.y + y } : p)), H2 = homography(box, c);
      if (!sane(H2)) continue;
      const v = hits(H2, some);
      if (v > best + 1e-6) { best = v; H_ = H2; c.forEach((p, i) => { corners[i] = p; }); better = true; }
    }
    // Wider, narrower, longer, shorter, and turned.
    for (const [k, l, t] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [1, 1, 0], [-1, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const mx = corners.reduce((a, p) => a + p.x, 0) / 4, my = corners.reduce((a, p) => a + p.y, 0) / 4, e = 0.05 * q, u = { x: corners[1].x - corners[0].x, y: corners[1].y - corners[0].y }, L = Math.hypot(u.x, u.y) || 1, ux = u.x / L, uy = u.y / L;
      const c = corners.map((p) => { const a = (p.x - mx) * ux + (p.y - my) * uy, b = (p.y - my) * ux - (p.x - mx) * uy, A = a * (1 + k * e) - t * e * b, B = b * (1 + l * e) + t * e * a; return { x: mx + A * ux - B * uy, y: my + A * uy + B * ux }; }), H2 = homography(box, c);
      if (!sane(H2)) continue;
      const v = hits(H2, some);
      if (v > best + 1e-6) { best = v; H_ = H2; c.forEach((p, i) => { corners[i] = p; }); better = true; }
    }
    if (!better) q /= 2;
  }
  // Each part of the sign is asked where IT would rather be, first from afar, and the tilt is then worked out from all their answers.
  const N = 6, R = 0.13 * side, parts = Array.from({ length: N * N }, (_, i) => { const x = (((i % N) + 0.5) / N) * w, y = ((Math.floor(i / N) + 0.5) / N) * h, near = strokes.filter((p) => Math.hypot(p.x - x, p.y - y) < R); return { x, y, near, both: new Set(near.map((p) => Math.round((p.a / Math.PI) * 4) % 4)).size > 1 }; }).filter((p) => p.near.length >= 14);
  best = hits(H_, strokes);
  const wish = (M: H, far: number) => parts.map((p) => {
    let b = { v: hits(M, p.near), dx: 0, dy: 0 };
    const v0 = b.v;
    if (p.both) for (let v = -5; v <= 5; v++) for (let u = -5; u <= 5; u++) { const dx = (u / 5) * far, dy = (v / 5) * far, z = hits(M, p.near, dx, dy) - 0.12 * Math.hypot(u, v) / 5; if (z > b.v + 0.03) b = { v: z, dx, dy }; }
    const q = applyH(M, p);
    return { from: { x: p.x, y: p.y }, to: { x: q.x + b.dx, y: q.y + b.dy }, sure: p.both && b.v > 0.5 * nets.length, gain: b.v - v0 };
  });
  for (const far of [0.05, 0.03, 0.02, 0.02]) {
    await pause();
    const t = wish(H_, far * side * g.m).filter((v) => v.sure);
    if (t.length < 7) break;
    // Those that disagree with the rest are left out, one at a time.
    for (let M = fitMany(t); M; M = fitMany(t)) {
      const off = t.map((v) => { const q = applyH(M!, v.from); return Math.hypot(q.x - v.to.x, q.y - v.to.y); }), worst = off.indexOf(Math.max(...off));
      if (off[worst] > 0.015 * side * g.m && t.length > 7) { t.splice(worst, 1); continue; }
      const v = sane(M) ? hits(M, strokes) : 0;
      if (v > best) { best = v; H_ = M; }
      break;
    }
  }
  const share = hits(H_, strokes.filter((p) => p.k !== RIM), 0, 0, 2), pins: ControlPoint[] = wish(H_, 0.015 * side * g.m).map((v, i) => ({ id: `road${i}`, px: { x: v.from.x * scale, y: v.from.y * scale }, geo: { lat: phone.lat - v.to.y / 111320, lng: phone.lng + v.to.x / kx } }));
  return { pins, share };
}

/**
 * How far a placement can be believed. `on`: of all that is drawn, the share with its real line under it, each kind of line
 * counting by itself. `seen`: the other way round, of the main roads, the park connectors and the rivers and coast that are
 * really there, the share that is drawn. A few streets can be laid on other streets almost anywhere; the expressway and the
 * river that would then have to run across the sign give it away.
 */
export type Verdict = { on: number; seen: number; /** Metres of real lines that had to be there. */ length: number };
export function judge(r: { w: number; h: number }, all: Stroke[], scale: number, ref: GeoRef, lines: LatLng[][] | World, ring?: Px[]): Verdict {
  const { w, h } = r, W_ = worldOf(lines), side = Math.max(w, h), px = (g: LatLng) => { const p = geoToPx(ref, g); return { x: p.x / scale, y: p.y / scale }; }, cell = side / 250, gw = Math.ceil(w / cell) + 1, gh = Math.ceil(h / cell) + 1, NEAR = 0.014 * side, FAR = 0.022 * side;
  const mx = ring ? ring.reduce((t, p) => t + p.x, 0) / ring.length : w / 2, my = ring ? ring.reduce((t, p) => t + p.y, 0) / ring.length : h / 2, frame = (ring ?? [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]).map((p) => ({ x: mx + (p.x - mx) * 0.94, y: my + (p.y - my) * 0.94 }));
  /** Spots along lines on the picture, by cell, and whether one lies within reach of a spot and runs the same way. */
  const field = (spots: Stroke[]) => { const m = new Map<number, Stroke[]>(); for (const p of spots) { const k = Math.floor(p.y / cell) * gw + Math.floor(p.x / cell), l = m.get(k); if (l) l.push(p); else m.set(k, [p]); } return (q: Stroke, reach: number) => { const n = Math.ceil(reach / cell), cx = Math.floor(q.x / cell), cy = Math.floor(q.y / cell); for (let y = Math.max(0, cy - n); y <= Math.min(gh, cy + n); y++) for (let x = Math.max(0, cx - n); x <= Math.min(gw, cx + n); x++) for (const p of m.get(y * gw + x) ?? []) if (Math.hypot(p.x - q.x, p.y - q.y) < reach && Math.abs(Math.cos(p.a - q.a)) > 0.86) return true; return false; }; };
  const spots = (l: LatLng[][], step: number): Stroke[] => l.flatMap((line) => { const q = line.map(px), out: Stroke[] = []; let left = 0; for (let i = 1; i < q.length; i++) { const a = q[i - 1], b = q[i], d = Math.hypot(b.x - a.x, b.y - a.y); if (!d || (Math.max(a.x, b.x) < 0 || Math.max(a.y, b.y) < 0 || Math.min(a.x, b.x) > w || Math.min(a.y, b.y) > h)) { left = 0; continue; } const t = Math.atan2(b.y - a.y, b.x - a.x); for (; left < d; left += step) out.push({ x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d, a: t }); left -= d; } return out.filter((p) => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h); });
  const real = groundOf(W_).map((l) => field(spots(l, cell))), by = [ROAD, GREEN, WATER].map((k) => all.filter((p) => (p.k ?? ROAD) === k)), shares = by.map((l, k) => ({ n: Math.min(l.length, 150), v: l.filter((p) => real[k](p, NEAR)).length / (l.length || 1) })), n = shares.reduce((t, v) => t + v.n, 0) || 1;
  const lines_ = field(all.filter((p) => (p.k ?? ROAD) !== WATER)), shore = field(by[WATER]);
  let must = 0, got = 0;
  // Of a dual carriageway both sides count, which is as it should be: it is a wide road.
  for (const [l, has] of [[W_.big ?? [], lines_], [W_.listed ?? W_.green ?? [], lines_], [W_.wide ?? [], shore]] as [LatLng[][], typeof shore][]) for (const p of spots(l, 2 * cell)) if (inRing(frame, p)) { must++; if (has(p, FAR)) got++; }
  return { on: shares.reduce((t, v) => t + v.v * v.n, 0) / n, seen: must ? got / must : 0, length: must * 2 * cell * scale * ref.metersPerPx };
}

/** Tried on right and wrong places over a full street map: right ones lay down at 0.76 and up, wrong ones at 0.67 and below. */
export const SURE_ROADS = 0.72;
/**
 * The same with all kinds of lines, asked both ways (see `judge`), for a place with main roads, connectors or water to ask about.
 * Nine real signs: right places come to 0.60 and up, wrong ones to 0.54 and below.
 */
const SURE = 0.58;
/** From here on a park's outline has nothing to add. */
export const WELL = 0.65;
export type OnStreets = { ref: GeoRef; /** What rebuilds `ref`: see MapDoc.roads. */ pins: ControlPoint[]; reach: number; noise: number; /** How well the sign and the real map agree, asked both ways. */ match: number; /** Beyond doubt. */ sure: boolean };

/** One placement, weighed. `q`: how well it agrees; `sure`: by itself, before looking at other places. */
function weigh(r: Raster, d: ReturnType<typeof drawnOn>, scale: number, l: Laid, lines: LatLng[][] | World, ring?: Px[]): OnStreets | null {
  const side = Math.max(r.w, r.h), reach = 0.15 * side * scale, noise = 0.003 * side * scale, ref = l.pins.length >= 6 ? withTies(l.pins, reach, noise) : fitGeoRef(l.pins);
  if (!ref) return null;
  const v = judge(r, d.all, scale, ref, lines, ring), across = ref.metersPerPx * scale * side;
  // Nothing to ask the other way round about: a few back streets, or a world of which only the streets are known.
  const told = v.length > 2 * across, q = told ? Math.sqrt(v.on * v.seen) : l.share;
  return { ref, pins: l.pins, reach, noise, match: q, sure: told ? q >= SURE && v.on > 0.5 && v.seen > 0.45 : q >= SURE_ROADS && !(v.length > across && v.seen < 0.3) };
}

/**
 * The last few metres. Up to here places were told apart in steps of a few hundredths of the sign, which on a sign of four
 * kilometres is eight metres. Now every bit of road looks for the real one beside it, and each part of the sign moves by
 * what most of its bits ask for, across the line only: along it, nothing can be told.
 */
export function polish(r: Raster, all: Stroke[], scale: number, got: OnStreets, lines: LatLng[][] | World): OnStreets {
  const side = Math.max(r.w, r.h), o = got.pins[0].geo, ky = 111320, kx = ky * Math.cos((o.lat * Math.PI) / 180), m = got.ref.metersPerPx * scale, reach = Math.max(12, 0.009 * side * m), cell = reach, flat = (g: LatLng): Px => ({ x: (g.lng - o.lng) * kx, y: -(g.lat - o.lat) * ky });
  type Bit = { x: number; y: number; ux: number; uy: number; l: number };
  const box = got.pins.map((p) => flat(p.geo)), x0 = Math.min(...box.map((p) => p.x)) - 0.25 * side * m, x1 = Math.max(...box.map((p) => p.x)) + 0.25 * side * m, y0 = Math.min(...box.map((p) => p.y)) - 0.25 * side * m, y1 = Math.max(...box.map((p) => p.y)) + 0.25 * side * m;
  const fields = groundOf(worldOf(lines)).slice(0, 3).map((g) => {
    const f = new Map<number, Bit[]>();
    for (const l of g) for (let i = 1; i < l.length; i++) {
      const a = flat(l[i - 1]), b = flat(l[i]), L = Math.hypot(b.x - a.x, b.y - a.y);
      if (!L || Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) continue;
      const bit = { x: a.x, y: a.y, ux: (b.x - a.x) / L, uy: (b.y - a.y) / L, l: L }; let last = -1;
      for (let t = 0; ; t += cell / 2) { const q = Math.min(t, L), k = Math.floor((a.y + bit.uy * q) / cell) * 100003 + Math.floor((a.x + bit.ux * q) / cell); if (k !== last) { const c = f.get(k); if (c) c.push(bit); else f.set(k, [bit]); last = k; } if (t >= L) break; }
    }
    return f;
  });
  const some = all.length > 1400 ? all.filter((_, i) => i % Math.ceil(all.length / 1400) === 0) : all, R = 0.15 * side, near = got.pins.map((c) => some.filter((p) => Math.hypot(p.x - c.px.x / scale, p.y - c.px.y / scale) < R));
  /** Across the nearest real line that runs the same way: how far, and which way that is. */
  const asks = (ref: GeoRef, far: number) => new Map(some.map((p) => {
    const a = flat(pxToGeo(ref, { x: p.x * scale, y: p.y * scale })), b = flat(pxToGeo(ref, { x: (p.x + 2 * Math.cos(p.a)) * scale, y: (p.y + 2 * Math.sin(p.a)) * scale })), L = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
    let best: { d: number; nx: number; ny: number } | null = null;
    for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) for (const s of fields[p.k ?? ROAD].get((cy + y) * 100003 + cx + x) ?? []) {
      if (Math.abs(s.ux * ux + s.uy * uy) < 0.93) continue;
      const t = (a.x - s.x) * s.ux + (a.y - s.y) * s.uy; if (t < -3 || t > s.l + 3) continue;
      const d = (s.x - a.x) * -s.uy + (s.y - a.y) * s.ux; // along its normal
      if (Math.abs(d) < far && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, nx: -s.uy, ny: s.ux };
    }
    return [p, best] as const;
  }));
  const typical = (ref: GeoRef) => { const v = [...asks(ref, reach)].filter(([p]) => (p.k ?? ROAD) === ROAD).map(([, a]) => (a ? Math.abs(a.d) : reach)); return v.reduce((t, d) => t + d, 0) / (v.length || 1); };
  let best = got, least = typical(got.ref), now = got;
  for (let round = 0; round < 5; round++) {
    const ask = asks(now.ref, reach * (round < 2 ? 1 : 0.7)), w = (p: Stroke) => (p.k === WATER ? 0.25 : p.k === GREEN ? 0.6 : 1);
    const pins = now.pins.map((c, i) => {
      // Least squares, holding back: a part with little on it stays with the rest.
      let a = 6, b = 0, d = 6, u = 0, v = 0;
      for (const p of near[i]) { const q = ask.get(p); if (!q) continue; const k = w(p); a += k * q.nx * q.nx; b += k * q.nx * q.ny; d += k * q.ny * q.ny; u += k * q.nx * q.d; v += k * q.ny * q.d; }
      const det = a * d - b * b, dx = (d * u - b * v) / det, dy = (a * v - b * u) / det;
      return { ...c, geo: { lat: c.geo.lat - (0.8 * dy) / ky, lng: c.geo.lng + (0.8 * dx) / kx } };
    }), ref = withTies(pins, now.reach, now.noise);
    if (!ref) break;
    now = { ...now, pins, ref };
    const t = typical(ref);
    if (t < least) { least = t; best = now; }
  }
  return best;
}

/**
 * The placement of a sign by everything on it that has a real line to lie on, or null where nothing fits beyond doubt.
 * `scale`: map pixels per raster pixel. `mark`: the sign's own "You are here", if the phone is known to have been there.
 */
export async function placeByStreets(r: Raster, scale: number, lines: LatLng[][] | World, phone: LatLng, { range = [600, 4500], as = 'dark', ring, mark, north, pause = async () => {}, note = () => {} }: { range?: [number, number]; as?: RoadsAs; /** The map's border, in pixels of `r`. */ ring?: Px[]; /** Likewise. */ mark?: Px; north?: number; pause?: () => Promise<void>; note?: (share: number) => void } = {}): Promise<OnStreets | null> {
  const world = worldOf(lines), d = drawnOn(r, as, ring, world), { strokes } = d, side = Math.max(r.w, r.h);
  if (strokes.length < 60 || strokes.filter((p) => p.k !== WATER).length < 40 || !world.roads.length) return null;
  await pause();
  const kx = Math.cos((phone.lat * Math.PI) / 180), gap = (p: LatLng, q: LatLng) => Math.hypot((p.lng - q.lng) * kx, p.lat - q.lat) * 111320, apart = (a: OnStreets, b: OnStreets) => { const l = a.pins.map((p, i) => gap(p.geo, b.pins[i].geo)).sort((p, q) => p - q); return l[l.length >> 1]; };
  // From its own pin first: that takes a second, and there is hardly anywhere else to go wrong.
  for (const at of mark ? [{ ...mark, r: 0.05 * side }, undefined] : [undefined]) {
    const from = mark && !at ? 0.3 : 0, span = mark && at ? 0.3 : 1 - from, tell = (v: number) => note(from + span * v), laid: (OnStreets & { share: number })[] = [];
    const found = (await slideRoads(r, strokes, phone, world, at ? [Math.min(400, range[0]), Math.max(6000, range[1])] : range, { north, at, pause, note: (v) => tell(v * 0.7) })).slice(0, 5);
    for (const [i, g] of found.entries()) {
      const l = await layDown(r, strokes, phone, world, g, scale, pause), v = weigh(r, d, scale, l, world, ring);
      // The phone was in front of the sign, so it is somewhere on it.
      const me = v && geoToPx(v.ref, phone), slack = 0.05 * side * scale;
      if (v && me!.x > -slack && me!.y > -slack && me!.x < r.w * scale + slack && me!.y < r.h * scale + slack) laid.push({ ...v, share: l.share });
      tell(0.7 + (0.3 * (i + 1)) / found.length);
      // Far ahead of everything else, and it holds up: no need to lay down the rest.
      if (i === 0 && v?.sure && v.match > 0.7 && found[0].z > 1.25 * (found.find((o) => !alike(o, found[0], side, 3))?.z ?? 0)) break;
    }
    laid.sort((a, b) => Number(b.sure) - Number(a.sure) || b.match - a.match);
    const best = laid[0];
    if (!best || best.match < 0.5) continue;
    // Another place that fits nearly as well means that neither can be believed.
    const across = gap(best.pins[0].geo, best.pins[best.pins.length - 1].geo), rival = Math.max(0, ...laid.filter((o) => apart(best, o) > 0.15 * across).map((o) => o.match));
    if (rival > best.match - 0.06) continue;
    const { share, ...got } = best;
    if (got.sure) return got.pins.length >= 6 ? polish(r, d.all, scale, got, world) : got;
    // Stains and lettering taken for roads lower the share everywhere. Then it has to stand out from every other place instead.
    const v = judge(r, d.all, scale, got.ref, world, ring), across_ = got.ref.metersPerPx * scale * side;
    if (v.length > 3 * across_ ? rival < 0.7 * got.match : v.length <= across_ && v.on > 0.45 && share >= 0.5 && rival < 0.62 * share && strokes.length >= 150) return polish(r, d.all, scale, { ...got, sure: true }, world);
  }
  return null;
}

/**
 * However a sign draws its roads, tried in turn. In the grey of the cleaned print first, if it was recognised: that is free of
 * stains and reflections. Else darker than the paper, as most are; or pale on a darker ground, as on maps drawn from the air.
 */
export const anyRoads = async <P>(plain: P, clean: P | null, slide: (image: P, as: RoadsAs, turn: number) => Promise<OnStreets | null>): Promise<OnStreets | null> =>
  (clean && await slide(clean, 'grey', 0)) ?? await slide(plain, 'dark', 1) ?? slide(plain, 'light', 2);

/**
 * A placement from elsewhere (a park's outline), settled by whatever roads the sign shows: null where those say nothing.
 * The edge of the park keeps its say, so that a few roads cannot pull the sign off it. `drawn`, `rings`: the green areas as
 * drawn, in raster pixels, and the real parks they were found to be.
 */
export async function roadsUnder(r: Raster, d: ReturnType<typeof drawnOn>, scale: number, lines: LatLng[][] | World, phone: LatLng, by: GeoRef, drawn: Px[][], rings: LatLng[][], pause: () => Promise<void> = async () => {}): Promise<OnStreets | null> {
  const { strokes } = d;
  if (strokes.length < 60 || !worldOf(lines).roads.length) return null;
  const o = geoToPx(by, phone), n = geoToPx(by, { lat: phone.lat + 0.001, lng: phone.lng }), side = Math.max(r.w, r.h), rim: Stroke[] = [];
  drawn.forEach((d, i) => {
    const real = rings[i].map((q) => { const p = geoToPx(by, q); return { x: p.x / scale, y: p.y / scale }; });
    for (let k = 0; k < d.length; k++) {
      const a = d[k], b = d[(k + 1) % d.length], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      // Where the sign ends, a park is cut off: no edge of it runs there.
      const near = real.some((p, j) => { const q = real[(j + 1) % real.length], dx = q.x - p.x, dy = q.y - p.y, t = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x + t * dx - x, p.y + t * dy - y) < 0.03 * side; });
      if (near) { const t = Math.atan2(b.y - a.y, b.x - a.x); rim.push({ x, y, a: ((t % Math.PI) + Math.PI) % Math.PI, k: RIM }); }
    }
  });
  // Evenly mixed: the first tries go by part of them only.
  const every = Math.max(1, strokes.length / Math.max(1, rim.length)), all: Stroke[] = [];
  let used = 0;
  strokes.forEach((p, i) => { all.push(p); while (used < rim.length && used * every <= i) all.push(rim[used++]); });
  const l = await layDown(r, all, phone, { ...worldOf(lines), rims: rings }, { x: o.x / scale, y: o.y / scale, m: 111.32 / (Math.hypot(n.x - o.x, n.y - o.y) / scale), turn: Math.atan2(n.x - o.x, o.y - n.y), z: 0, share: 0 }, scale, pause);
  if (l.pins.length < 6) return null;
  return weigh(r, d, scale, l, lines);
}
