import { crossCheck } from './align';
import { GeoRef, geoToPx } from './georef';
import { Detection, detectPale, detectWalkways, Network, Raster, RGB } from './raster';
import type { LatLng, Px } from './types';

/**
 * Finding a map's paths without being shown one. Once a map is placed, it is known where real roads and paths run on it.
 * A colour that is found along those far more often than beside them is the one paths are drawn in; what is drawn in it
 * and does not lie on a real one (a title, a building) is no path.
 */
export type Tracks = Network & { colours: RGB[]; /** Share of what was traced that lies on a real road or path. */ match: number };

/** The `route` of a join between two pieces, which is drawn in no colour of its own. */
export const LINK = -1;
const DIFF = 54, PALE: RGB = [255, 255, 255];
const like = (d: Uint8ClampedArray | Uint8Array, i: number, c: RGB) => Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < DIFF;

/** Colours that lie under these lines and not beside them, the likeliest first. */
export function pathColours(r: Raster, lines: Px[][]): { colour: RGB; near: number; far: number }[] {
  const { w, h, data } = r, side = Math.max(w, h), near = Math.max(4, Math.round(0.008 * side)), far = [Math.round(0.03 * side), Math.round(0.05 * side)], step = Math.max(3, side / 250);
  // Straight stretches of real path, looked at across.
  const cuts: { x: number; y: number; nx: number; ny: number }[] = [];
  for (const l of lines) for (let i = 1, left = 0; i < l.length; i++) {
    const a = l[i - 1], b = l[i], n = Math.hypot(b.x - a.x, b.y - a.y);
    if (n < 1e-6) continue;
    for (; left < n; left += step) { const x = a.x + ((b.x - a.x) * left) / n, y = a.y + ((b.y - a.y) * left) / n; if (x > 0 && y > 0 && x < w && y < h) cuts.push({ x, y, nx: -(b.y - a.y) / n, ny: (b.x - a.x) / n }); }
    left -= n;
  }
  if (cuts.length < 40) return [];
  const some = cuts.length > 4000 ? cuts.filter((_, i) => i % Math.ceil(cuts.length / 4000) === 0) : cuts, at = (c: (typeof cuts)[number], t: number) => { const x = Math.round(c.x + c.nx * t), y = Math.round(c.y + c.ny * t); return x < 0 || y < 0 || x >= w || y >= h ? -1 : (y * w + x) * 4; };
  // What is there at all, commonest first.
  const bins = new Map<number, number[]>();
  for (const c of some) for (let t = -near; t <= near; t++) { const i = at(c, t); if (i < 0) continue; const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4), b = bins.get(k); if (b) { b[0]++; b[1] += data[i]; b[2] += data[i + 1]; b[3] += data[i + 2]; } else bins.set(k, [1, data[i], data[i + 1], data[i + 2]]); }
  const kinds: RGB[] = [];
  for (const b of [...bins.values()].sort((a, b) => b[0] - a[0])) { const c: RGB = [b[1] / b[0], b[2] / b[0], b[3] / b[0]]; if (!kinds.some((k) => Math.abs(k[0] - c[0]) + Math.abs(k[1] - c[1]) + Math.abs(k[2] - c[2]) < 36)) kinds.push(c); if (kinds.length >= 24) break; }
  const has = (c: (typeof cuts)[number], from: number, to: number, k: RGB) => { for (let t = from; t <= to; t++) { const i = at(c, t); if (i >= 0 && like(data, i, k)) return true; } return false; };
  // A band of it: here, and gone again on both sides. Looked for where a path is, and as far beside it as there should be none.
  const band = (c: (typeof cuts)[number], t: number, k: RGB) => { let on = 0; for (let q = t - near; q <= t + near; q++) { const i = at(c, q); if (i >= 0 && like(data, i, k)) on++; } if (!on) return false; const g = Math.round(1.7 * near) + 1; return !has(c, t - g - 2, t - g + 1, k) && !has(c, t + g - 1, t + g + 2, k); };
  return kinds.map((colour) => {
    let n = 0, f = 0;
    for (const c of some) { if (band(c, 0, colour)) n++; for (const t of [-far[1], -far[0], far[0], far[1]]) if (band(c, t, colour)) f++; }
    return { colour, near: n / some.length, far: f / 4 / some.length };
  }).sort((a, b) => b.near - b.far - (a.near - a.far));
}

/**
 * `kinds`: real lines, by kind (streets, park connectors, footpaths): each is drawn in a colour of its own. `ref`: where the
 * picture lies, in its own pixels; `scale`: those to one of the raster's. `parks`: the outlines it was placed by, if so. `fine`: the picture with more detail, for thin paths.
 */
export function findTracks(r: Raster, scale: number, ref: GeoRef, kinds: LatLng[][][], fine?: { r: Raster; scale: number }, parks?: LatLng[][]): Tracks | null {
  // A sign of one park, placed by its outline, shows that park and nothing around it.
  const lawns = parks?.map((l) => l.map((g) => geoToPx(ref, g))), inPark = (p: Px) => !lawns || lawns.some((l) => { let z = false, near = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const a = l[j], b = l[i]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) z = !z; const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); near ||= Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < 0.012 * Math.max(r.w, r.h) * scale; } return z || near; });
  const side = Math.max(r.w, r.h), every = kinds.flat(), tol = 0.014 * side * scale * ref.metersPerPx, tries: RGB[] = [];
  // Lawns, water and buildings are areas, not lines: most of what has their colour has it all round.
  const broad = (c: RGB) => { const { w, h, data } = r, q = Math.round(0.011 * side); let n = 0, full = 0; for (let y = q; y < h - q; y += 2) for (let x = q; x < w - q; x += 2) { const i = (y * w + x) * 4; if (!like(data, i, c)) continue; n++; if (like(data, i - 4 * q, c) && like(data, i + 4 * q, c) && like(data, i - 4 * w * q, c) && like(data, i + 4 * w * q, c)) full++; } return full > 0.5 * n; };
  // The edge of a grey line is a paler grey: of shades that are one colour thinned with white, the fullest.
  const thinned = (c: RGB, d: RGB) => { const e = d.map((v) => v - 255), t = c.reduce((a, v, i) => a + (v - 255) * e[i], 0) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2 || 1); return t < 1 && Math.hypot(...c.map((v, i) => v - 255 - t * e[i])) < 16; };
  for (const lines of kinds) {
    const px = lines.map((l) => l.map((g) => { const p = geoToPx(ref, g); return { x: p.x / scale, y: p.y / scale }; }));
    const found = pathColours(r, px).filter((c) => c.near > 0.09 && c.near - c.far > 0.05 && c.near > 1.4 * c.far && !broad(c.colour) && !(c.colour[2] > c.colour[0] + 25 && c.colour[2] >= c.colour[1])); // blue is water
    const likely = found.filter((c) => !found.some((d) => d !== c && d.near - d.far > 0.65 * (c.near - c.far) && thinned(c.colour, d.colour)));
    for (const { colour: c } of likely.slice(0, 4)) if (!tries.some((t) => Math.abs(t[0] - c[0]) + Math.abs(t[1] - c[1]) + Math.abs(t[2] - c[2]) < 90)) tries.push(c);
  }
  const length = (n: Network, only?: (i: number) => boolean) => { const at = new Map(n.nodes.map((q) => [q.id, q])); return n.edges.reduce((t, e, i) => { const a = at.get(e.a), b = at.get(e.b); return a && b && (!only || only(i)) ? t + Math.hypot(a.x - b.x, a.y - b.y) : t; }, 0); };
  const parts: { net: Network; colour: RGB; good: number; match: number }[] = [];
  for (const c of [...tries, PALE]) {
    const one: Detection = c === PALE ? detectPale(fine?.r ?? r, { scale: fine?.scale ?? scale }) : detectWalkways(r, [c], { scale });
    if (lawns) { const at = new Map(one.nodes.map((n) => [n.id, n])); one.edges = one.edges.filter((e) => { const a = at.get(e.a)!, b = at.get(e.b)!; return inPark({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); }); }
    const all = length(one);
    if (!all) continue;
    const off = new Set(crossCheck(one, ref, every, tol)), good = length(one, (i) => !off.has(i)), match = good / all;
    if (match < (c === PALE ? 0.5 : 0.25) || good < 0.25 * side * scale) continue;
    parts.push({ net: { nodes: one.nodes, edges: one.edges.filter((_, i) => !off.has(i)) }, colour: c, good, match });
  }
  if (!parts.length) return null;
  parts.sort((a, b) => b.good - a.good);
  // What lies outside the map itself, in an inset or a title, is on a real road by accident only.
  const main = hull(largest(parts[0].net)), colours: RGB[] = [], out: Network = { nodes: [], edges: [] };
  for (const { net, colour } of parts.slice(0, 3)) {
    const at = new Map(net.nodes.map((n) => [n.id, n])), k = colours.length, edges = net.edges.filter((e) => { const a = at.get(e.a)!, b = at.get(e.b)!; return colour === PALE /* on green already */ || within(main, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 0.02 * side * scale); });
    if (!edges.length) continue;
    const used = new Set(edges.flatMap((e) => [e.a, e.b]));
    colours.push(colour);
    out.nodes.push(...net.nodes.filter((n) => used.has(n.id)).map((n) => ({ ...n, id: `${k}-${n.id}` })));
    out.edges.push(...edges.map((e) => ({ ...e, a: `${k}-${e.a}`, b: `${k}-${e.b}`, route: k })));
  }
  return { ...link(out, 0.02 * side * scale), colours, match: parts[0].match };
}

/** Pieces that come within `near` of each other are joined there, so that a route can go from a street onto a path. */
export function link(n: Network, near: number): Network {
  const up = new Map<string, string>(), top = (x: string): string => { while (up.has(x)) x = up.get(x)!; return x; }, cells = new Map<string, Network['nodes']>(), pairs: { a: string; b: string; d: number }[] = [];
  for (const e of n.edges) { const a = top(e.a), b = top(e.b); if (a !== b) up.set(a, b); }
  for (const p of n.nodes) {
    const cx = Math.floor(p.x / near), cy = Math.floor(p.y / near);
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) for (const q of cells.get(`${x},${y}`) ?? []) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < near && top(p.id) !== top(q.id)) pairs.push({ a: p.id, b: q.id, d }); }
    const k = `${cx},${cy}`, c = cells.get(k); if (c) c.push(p); else cells.set(k, [p]);
  }
  const more: Network['edges'] = [];
  for (const { a, b } of pairs.sort((p, q) => p.d - q.d)) { const x = top(a), y = top(b); if (x !== y) { up.set(x, y); more.push({ a, b, inferred: true, route: LINK }); } }
  return more.length ? { nodes: n.nodes, edges: [...n.edges, ...more] } : n;
}

/** The points of the largest connected piece. */
function largest(n: Network): Px[] {
  const up = new Map<string, string>(), top = (x: string): string => { while (up.has(x)) x = up.get(x)!; return x; }, at = new Map(n.nodes.map((q) => [q.id, q])), sum = new Map<string, number>();
  for (const e of n.edges) { const a = top(e.a), b = top(e.b); if (a !== b) up.set(a, b); }
  for (const e of n.edges) { const a = at.get(e.a)!, b = at.get(e.b)!, k = top(e.a); sum.set(k, (sum.get(k) ?? 0) + Math.hypot(a.x - b.x, a.y - b.y)); }
  const best = [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
  return n.nodes.filter((q) => top(q.id) === best);
}
function hull(p: Px[]): Px[] {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y), half = (l: Px[]) => { const o: Px[] = []; for (const q of l) { while (o.length > 1 && (o[o.length - 1].x - o[o.length - 2].x) * (q.y - o[o.length - 2].y) - (o[o.length - 1].y - o[o.length - 2].y) * (q.x - o[o.length - 2].x) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
  return [...half(s), ...half(s.reverse())];
}
/** In a convex shape, or no more than `slack` outside. */
const within = (l: Px[], p: Px, slack: number) => l.every((a, i) => { const b = l[(i + 1) % l.length], n = Math.hypot(b.x - a.x, b.y - a.y) || 1; return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / n > -slack; });

/** The network with everything of colour `i` taken out, and `by` put in its place. Null: the colours after it move up. */
export function replaceRoute(n: Network, i: number, by: Network | null, near: number): Network {
  const kept = n.edges.filter((e) => (e.route ?? 0) !== i && e.route !== LINK).map((e) => (!by && (e.route ?? 0) > i ? { ...e, route: (e.route ?? 0) - 1 } : e)), used = new Set(kept.flatMap((e) => [e.a, e.b])), tag = `${i}${Math.random().toString(36).slice(2, 7)}-`;
  return link({
    nodes: [...n.nodes.filter((q) => used.has(q.id)), ...(by?.nodes.map((q) => ({ ...q, id: tag + q.id })) ?? [])],
    edges: [...kept, ...(by?.edges.map((e) => ({ ...e, a: tag + e.a, b: tag + e.b, route: i })) ?? [])],
  }, near);
}
