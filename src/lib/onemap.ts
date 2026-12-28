import { APP_NAME } from './osm';
import { decodePng } from './png';
import type { Raster } from './raster';
import type { LatLng, Px } from './types';

/**
 * Building outlines from OneMap, Singapore's official map (Singapore Land Authority). It has no outlines to download, but it
 * draws every building, so the building's edge is followed on the few map squares around it. OpenStreetMap still says
 * which building is meant; OneMap says where its walls are. Outlines on OpenStreetMap are drawn by volunteers over aerial
 * photos, in which roofs lean away from where the walls stand.
 */
export const ONEMAP_CREDIT = 'Building outline: OneMap © Singapore Land Authority, Singapore Open Data Licence (onemap.gov.sg/legal/opendatalicence.html)';
const TILE = 256; // at its closest zoom a pixel is 30 cm
const tileUrl = (z: number, x: number, y: number) => `https://www.onemap.gov.sg/maps/tiles/Default_HD/${z}/${x}/${y}.png`;

export const inSingapore = (p: LatLng) => p.lat > 1.16 && p.lat < 1.48 && p.lng > 103.6 && p.lng < 104.1;

/** Pixels of the whole world's map at this zoom, and back. */
const world = (z: number) => 2 ** z * TILE;
export const toTilePx = (p: LatLng, z: number): Px => { const n = world(z), s = Math.sin((p.lat * Math.PI) / 180); return { x: ((p.lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n }; };
export const fromTilePx = (p: Px, z: number): LatLng => { const n = world(z); return { lng: (p.x / n) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * p.y) / n))) * 180) / Math.PI }; };

/** The squares that cover an area, sharpest zoom first that needs no more than 16 of them. */
export function squaresFor(ring: LatLng[], margin: number): { z: number; x0: number; y0: number; x1: number; y1: number } {
  for (let z = 19; ; z--) {
    const p = ring.map((g) => toTilePx(g, z)), m = (margin * world(z)) / 40075000;
    const x0 = Math.floor((Math.min(...p.map((q) => q.x)) - m) / TILE), y0 = Math.floor((Math.min(...p.map((q) => q.y)) - m) / TILE);
    const x1 = Math.floor((Math.max(...p.map((q) => q.x)) + m) / TILE), y1 = Math.floor((Math.max(...p.map((q) => q.y)) + m) / TILE);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 16 || z <= 16) return { z, x0, y0, x1, y1 };
  }
}

const within = (poly: Px[], x: number, y: number) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit; }
  return hit;
};

/**
 * Follows the edge of a building on a piece of the map. `rough` is about where it is: an outline from elsewhere, or a small
 * box around a spot inside it. Buildings are filled in one flat colour with a thin line around each part; lettering and
 * symbols lie on top. Null when what is there does not look like a building.
 */
export function traceBuilding(map: Raster, rough: Px[]): Px[] | null {
  const { w, h, data } = map, n = w * h, code = (i: number) => (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
  const x0 = Math.max(1, Math.floor(Math.min(...rough.map((p) => p.x)))), x1 = Math.min(w - 2, Math.ceil(Math.max(...rough.map((p) => p.x))));
  const y0 = Math.max(1, Math.floor(Math.min(...rough.map((p) => p.y)))), y1 = Math.min(h - 2, Math.ceil(Math.max(...rough.map((p) => p.y))));
  const mine = new Uint8Array(n), seen = new Map<number, number>();
  let area = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (within(rough, x + 0.5, y + 0.5)) { mine[y * w + x] = 1; area++; const c = code((y * w + x) * 4); seen.set(c, (seen.get(c) ?? 0) + 1); }
  const [fill, count] = [...seen].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const R = fill >> 16, G = (fill >> 8) & 255, B = fill & 255;
  // The open ground and the roads are nearly white. Nothing to follow there.
  if (area < 12 || count < 0.25 * area || Math.min(R, G, B) > 238) return null;
  const flat = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) if (Math.abs(data[i] - R) + Math.abs(data[i + 1] - G) + Math.abs(data[i + 2] - B) <= 9) flat[p] = 1;
  // The parts it is drawn in: those lying mostly on the rough shape belong to the building.
  const take = new Uint8Array(n), done = new Uint8Array(n), stack: number[] = [], part: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const s = y * w + x;
    if (!mine[s] || !flat[s] || done[s]) continue;
    part.length = 0; stack.push(s); done[s] = 1;
    let on = 0;
    while (stack.length) {
      const p = stack.pop()!, px = p % w;
      part.push(p); on += mine[p];
      if (px > 0 && flat[p - 1] && !done[p - 1]) { done[p - 1] = 1; stack.push(p - 1); }
      if (px < w - 1 && flat[p + 1] && !done[p + 1]) { done[p + 1] = 1; stack.push(p + 1); }
      if (p >= w && flat[p - w] && !done[p - w]) { done[p - w] = 1; stack.push(p - w); }
      if (p < n - w && flat[p + w] && !done[p + w]) { done[p + w] = 1; stack.push(p + w); }
    }
    if (on > 0.4 * part.length || (area < 200 && part.includes(s))) for (const p of part) take[p] = 1;
  }
  // What covers the building inside its rough shape (names, symbols, a cycle path) hides it; open ground and road do not.
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const p = y * w + x, i = p * 4; if (mine[p] && !flat[p] && Math.min(data[i], data[i + 1], data[i + 2]) < 225 && area >= 200) take[p] = 1; }
  // Close the lines between parts, fill what is enclosed, and drop crumbs.
  const near = (m: Uint8Array, r: number, want: number) => { let a = m; for (let k = 0; k < r; k++) { const o = a.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (a[p] !== want && (a[p - 1] === want || a[p + 1] === want || a[p - w] === want || a[p + w] === want)) o[p] = want; } a = o; } return a; };
  let m = near(near(take, 3, 1), 3, 0);
  const out = new Uint8Array(n);
  stack.push(0); out[0] = 1;
  while (stack.length) { const p = stack.pop()!, px = p % w; for (const q of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < n && !out[q] && !m[q]) { out[q] = 1; stack.push(q); } }
  m = m.map((_, p) => (out[p] ? 0 : 1));
  m = near(near(m, 2, 0), 2, 1); // thin tongues: a name that ran over the edge
  const edge = outlineOf(m, w, h);
  if (!edge || edge.length < 4) return null;
  return edge;
}

/** The edge of the largest blob, as few corners as describe it to within a pixel. */
function outlineOf(m: Uint8Array, w: number, h: number): Px[] | null {
  const label = new Int32Array(m.length), stack: number[] = [];
  let best = 0, size = 0, id = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || label[s]) continue;
    let c = 0; label[s] = ++id; stack.push(s);
    while (stack.length) { const p = stack.pop()!, x = p % w; c++; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < m.length && m[q] && !label[q]) { label[q] = id; stack.push(q); } }
    if (c > size) { size = c; best = id; }
  }
  if (size < 60) return null;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === best;
  const s = label.indexOf(best), sx = s % w, sy = (s - sx) / w, pts: Px[] = [];
  // Walk the pixel corners with the blob on the right hand.
  let x = sx, y = sy, d = 0; // 0 right, 1 down, 2 left, 3 up
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
  do {
    pts.push({ x, y });
    x += DX[d]; y += DY[d];
    const ahead = (k: number) => { const q = (d + k) & 3; return q === 0 ? on(x, y) && !on(x, y - 1) : q === 1 ? on(x - 1, y) && !on(x, y) : q === 2 ? on(x - 1, y - 1) && !on(x - 1, y) : on(x, y - 1) && !on(x - 1, y - 1); };
    d = ahead(1) ? (d + 1) & 3 : ahead(0) ? d : ahead(3) ? (d + 3) & 3 : (d + 2) & 3;
  } while ((x !== sx || y !== sy) && pts.length < 60000);
  return thinOut(pts, 1.5);
}
/** Ramer-Douglas-Peucker on a closed line. */
function thinOut(pts: Px[], eps: number): Px[] {
  let far = 0, fd = 0;
  pts.forEach((p, i) => { const q = Math.hypot(p.x - pts[0].x, p.y - pts[0].y); if (q > fd) { fd = q; far = i; } });
  const keep = new Uint8Array(pts.length), todo: [number, number][] = [[0, far], [far, pts.length]];
  keep[0] = keep[far] = 1;
  while (todo.length) {
    const [a, b] = todo.pop()!, p = pts[a], q = pts[b % pts.length], dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1;
    let k = -1, m = eps;
    for (let i = a + 1; i < b; i++) { const e = Math.abs((pts[i].x - p.x) * dy - (pts[i].y - p.y) * dx) / l; if (e > m) { m = e; k = i; } }
    if (k > 0) { keep[k] = 1; todo.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export type Fetcher = (url: string) => Promise<Uint8Array>;
export const get: Fetcher = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': APP_NAME } });
  if (!r.ok) throw new Error(`OneMap replied ${r.status}.`);
  return new Uint8Array(await r.arrayBuffer());
};

/** Squares read lately: the same few are looked at again and again. */
const recent = new Map<string, Raster>();
async function square(url: string, load: Fetcher): Promise<Raster> {
  const had = recent.get(url);
  if (had) return had;
  const t = decodePng(await load(url));
  recent.set(url, t);
  if (recent.size > 48) recent.delete(recent.keys().next().value!);
  return t;
}

/** A block of map squares as one picture. */
export async function squares(z: number, x0: number, y0: number, x1: number, y1: number, load: Fetcher = get): Promise<Raster & { data: Uint8ClampedArray }> {
  const cols = x1 - x0 + 1, rows = y1 - y0 + 1, w = cols * TILE, h = rows * TILE, data = new Uint8ClampedArray(w * h * 4).fill(255);
  await Promise.all(Array.from({ length: cols * rows }, async (_, k) => {
    const cx = k % cols, cy = Math.floor(k / cols), t = await square(tileUrl(z, x0 + cx, y0 + cy), load);
    for (let y = 0; y < Math.min(TILE, t.h); y++) data.set(t.data.subarray(y * t.w * 4, (y * t.w + Math.min(TILE, t.w)) * 4), ((cy * TILE + y) * w + cx * TILE) * 4);
  }));
  return { w, h, data };
}

/** The official outline of the building that `rough` (or a spot in it) stands for. Null outside Singapore, or if there is none. */
export async function officialOutline(rough: LatLng[], load: Fetcher = get): Promise<LatLng[] | null> {
  if (!rough.length || !rough.every(inSingapore)) return null;
  const { z, x0, y0, x1, y1 } = squaresFor(rough, 18), map = await squares(z, x0, y0, x1, y1, load);
  const here = (g: LatLng) => { const p = toTilePx(g, z); return { x: p.x - x0 * TILE, y: p.y - y0 * TILE }; };
  let shape = rough.map(here);
  if (shape.length < 3) { const { x, y } = shape[0], r = 4; shape = [{ x: x - r, y: y - r }, { x: x + r, y: y - r }, { x: x + r, y: y + r }, { x: x - r, y: y + r }]; }
  const edge = traceBuilding(map, shape);
  if (!edge) return null;
  const ring = edge.map((p) => fromTilePx({ x: p.x + x0 * TILE, y: p.y + y0 * TILE }, z));
  return [...ring, ring[0]];
}
