import { geoToPx, GeoRef, pxToGeo, withTies } from './georef';
import { haversine } from './geo';
import { slidePath } from './pathmatch';
import { connectorsNear, longRoutes, stretches } from './pcn';
import { close, Raster, thin } from './raster';
import { along, drawnOn, Guess, GREEN, judge, layDown, mix, OnStreets, polish, slideRoads, Stroke, World } from './roadslide';
import type { LatLng, Px } from './types';

/**
 * Placing a park connector's sign by the one thing it always has: the path itself. What it draws in dark green, or over that in
 * the colour of a route, is a piece of the network whose lines the app carries with it; so this needs no roads, no water, no park,
 * and no internet. Tried on 42 stretches all over the island, drawn by hand-like lines with a quarter of the paths left out: from
 * the sign's "You are here" all 42 came out right, with no idea of the place at all 37, and none of the others was called certain.
 */
export type OnPath = OnStreets & { /** A long route, when that is what the sign shows. */ route?: string };

/** The path of a sign of its own colours: park connectors, and routes drawn along them. */
function networkOn(r: Raster, ring?: Px[]): Stroke[] { return drawnOn(r, 'grey', ring).all.filter((p) => p.k === GREEN).map(({ x, y, a }) => ({ x, y, a })); }

/** Long pale lines on a darker board, each by itself: the route on a trail's sign. Lettering and symbols are short, a frame is straight. */
export function linesOn(r: Raster): Stroke[][] {
  const { w, h, data } = r, n = w * h, side = Math.max(w, h), S = Math.max(3, Math.round(side * 0.011)), lum = new Float32Array(n), m = new Uint8Array(n), out: Stroke[][] = [];
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  for (let y = S; y < h - S; y++) for (let x = S; x < w - S; x++) { const p = y * w + x; for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]]) { const q = Math.round(dy * S) * w + Math.round(dx * S); if (lum[p] - Math.max(lum[p - q], lum[p + q]) > 38) { m[p] = 1; break; } } }
  const on = close({ w, h, data: m }).data, seen = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (!on[s] || seen[s]) continue;
    const a = [s]; seen[s] = 1; let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let i = 0; i < a.length; i++) { const p = a[i], x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = x + u, Y = y + v, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && on[q] && !seen[q]) { seen[q] = 1; a.push(q); } } }
    if (Math.hypot(x1 - x0, y1 - y0) < 0.25 * side || Math.min(x1 - x0, y1 - y0) < 0.06 * side || a.length > 0.2 * (x1 - x0) * (y1 - y0)) continue;
    const one = new Uint8Array(n); for (const p of a) one[p] = 1;
    const l = along(thin({ w, h, data: one }).data, w, h);
    // A frame runs level and upright, all of it.
    if (l.length > 60 && l.filter((p) => Math.abs(Math.sin(2 * p.a)) < 0.12).length < 0.6 * l.length) out.push(l);
  }
  out.sort((p, q) => q.length - p.length);
  // A route broken by a label or a gap is all of its pieces together.
  return out.length > 1 ? [out.flat(), ...out.slice(0, 3)] : out;
}

type Tried = { q: number; l: Awaited<ReturnType<typeof layDown>>; ref: GeoRef };
/** `scale`: map pixels per raster pixel. `at`: where the photo was taken, if known, and `mark` where the sign says that is. */
export async function placeByPath(r: Raster, scale: number, { at, mark, ring, routes, pause = async () => {}, note = () => {} }: { at?: LatLng; mark?: Px; ring?: Px[]; /** A larger copy of the same view, for the thin line of a trail's sign. */ routes?: { r: Raster; scale: number }; pause?: () => Promise<void>; note?: (share: number) => void } = {}): Promise<OnPath | null> {
  const weigh = async (r: Raster, scale: number, all: Stroke[], world: World, found: { guess: Guess; at: LatLng }[], ring?: Px[]): Promise<Tried[]> => {
    const side = Math.max(r.w, r.h), some = mix(all), out: Tried[] = [];
    for (const g of found) {
      const l = await layDown(r, some, g.at, world, g.guess, scale, pause), ref = l.pins.length >= 6 ? withTies(l.pins, 0.15 * side * scale, 0.003 * side * scale) : null;
      if (!ref) continue;
      const me = at && geoToPx(ref, at), slack = 0.06 * side * scale;
      if (me && !(me.x > -slack && me.y > -slack && me.x < r.w * scale + slack && me.y < r.h * scale + slack)) continue;
      const v = judge(r, all, scale, ref, world, ring);
      out.push({ q: Math.sqrt(v.on * v.seen), l, ref });
    }
    return out.sort((a, b) => b.q - a.q);
  };
  const made = (r: Raster, scale: number, all: Stroke[], world: World, t: Tried, sure: boolean): OnStreets => { const side = Math.max(r.w, r.h); return polish(r, all, scale, { ref: t.ref, pins: t.l.pins, reach: 0.15 * side * scale, noise: 0.003 * side * scale, match: t.q, sure }, world); };
  /** The best that lies elsewhere, or is of another size: 0 if there is none. */
  const other = (l: Tried[], r: Raster, scale: number) => { const side = Math.max(r.w, r.h) * scale, mid = { x: (r.w * scale) / 2, y: (r.h * scale) / 2 }, a = l[0]; return l.slice(1).find((b) => Math.abs(Math.log(b.ref.metersPerPx / a.ref.metersPerPx)) > 0.15 || haversine(pxToGeo(a.ref, mid), pxToGeo(b.ref, mid)) > 0.12 * side * a.ref.metersPerPx)?.q ?? 0; };

  const all = networkOn(r, ring), side = Math.max(r.w, r.h); let maybe: OnStreets | null = null;
  if (all.length >= 60) {
    const some = mix(all), every = [...stretches(), ...longRoutes()].flatMap((s) => s.lines), range: [number, number] = [1000, 7000];
    const world: World = { roads: every, big: at ? connectorsNear(at, 9000, true) : stretches().filter((s) => s.loop).flatMap((s) => s.lines) };
    // Less is enough the more is known beforehand.
    for (const [spot, least, ahead] of [...(at && mark ? [[{ ...mark, r: 0.05 * side }, 0.62, 0.12] as const] : []), ...(at ? [[undefined, 0.72, 0.15] as const] : [])]) {
      const t = await weigh(r, scale, all, world, (await slideRoads(r, some, at!, world, range, { at: spot, pause, note: (v) => note(v * 0.4) })).slice(0, 6).map((guess) => ({ guess, at: at! })), ring);
      if (!t[0] || t[0].q < least) continue;
      if (t[0].q - other(t, r, scale) >= ahead) return made(r, scale, all, world, t[0], t[0].q >= 0.72);
      // A nearly straight path fits at more than one size. Worth showing, not worth believing.
      if (spot && t[0].q > 0.75) maybe ??= made(r, scale, all, world, t[0], false);
    }
    // A map of a whole side of the island.
    if (at && !maybe) {
      const big: World = { roads: every, big: stretches().filter((s) => s.loop).flatMap((s) => s.lines) }, t = await weigh(r, scale, all, big, (await slideRoads(r, some, at, big, [14000, 60000], { pause, note: (v) => note(0.4 + v * 0.1) })).slice(0, 6).map((guess) => ({ guess, at })), ring);
      if (t[0] && t[0].q >= 0.66 && t[0].q - other(t, r, scale) >= 0.12) return made(r, scale, all, big, t[0], true);
    }
    if (!at) {
      const t = await weigh(r, scale, all, world, await slidePath(r, some, every, range, { frame: ring, best: 10, pause, note: (v) => note(0.4 + v * 0.4) }), ring);
      if (t[0] && t[0].q >= 0.75 && t[0].q - other(t, r, scale) >= 0.15) return made(r, scale, all, world, t[0], true);
    }
  }
  if (maybe || !routes) return maybe;
  // A trail's sign: its one line against each of the long routes.
  let best: { q: number; route: string; t: Tried; l: Stroke[]; world: World } | null = null, second = 0;
  for (const l of linesOn(routes.r)) for (const R of longRoutes()) {
    await pause();
    const world: World = { roads: R.lines, big: R.lines }, far: [number, number] = [8000, 52000], t = await weigh(routes.r, routes.scale, l, world, await slidePath(routes.r, mix(l), R.lines, far, { best: 5, pause }));
    if (!t[0]) continue;
    if (!best || t[0].q > best.q) { if (best && best.route !== R.name) second = Math.max(second, best.q); best = { q: t[0].q, route: R.name, t: t[0], l, world }; } else if (R.name !== best.route) second = Math.max(second, t[0].q);
  }
  // The Rail Corridor is nearly a straight line, and agrees with any long stroke to some 0.79.
  return best && best.q >= 0.82 && best.q - second >= 0.15 ? { ...made(routes.r, routes.scale, best.l, best.world, best.t, true), route: best.route } : null;
}
