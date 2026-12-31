import { geoToPx, GeoRef } from './georef';
import { Network, simplify } from './raster';
import { inRing } from './ring';
import type { LatLng, Px } from './types';

/**
 * The ways one can walk on a map, for planning a route: the real roads and paths that run there, not lines read off the
 * picture. Nothing is drawn where there is no way, and ways meet where they really do.
 */
export function realNet(lines: LatLng[][], ref: GeoRef, w: number, h: number, ring?: Px[]): Network {
  const at = 0.02 * Math.max(w, h), on = (p: Px) => (ring ? inRing(ring, p) : p.x > -at && p.y > -at && p.x < w + at && p.y < h + at), key = (g: LatLng) => `${g.lat.toFixed(6)},${g.lng.toFixed(6)}`;
  // Pieces that lie on the map, each point with its name: ways that cross share a point there.
  const pieces: { k: string; p: Px }[][] = [], uses = new Map<string, number>(), seen = new Set<string>();
  for (const l of lines) {
    let now: { k: string; p: Px }[] = [];
    const end = () => { if (now.length > 1) pieces.push(now); now = []; };
    for (const g of l) { const p = geoToPx(ref, g); if (on(p)) now.push({ k: key(g), p }); else end(); }
    end();
  }
  for (const l of pieces) l.forEach((q, i) => uses.set(q.k, (uses.get(q.k) ?? 0) + (i === 0 || i === l.length - 1 ? 2 : 1)));
  const nodes = new Map<string, { id: string; x: number; y: number }>(), edges: Network['edges'] = [], node = (k: string, p: Px) => { if (!nodes.has(k)) nodes.set(k, { id: `r${nodes.size}`, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }); return nodes.get(k)!.id; };
  const eps = 0.8 / ref.metersPerPx;
  for (const l of pieces) for (let i = 0; i < l.length - 1;) {
    let j = i + 1;
    while (j < l.length - 1 && uses.get(l[j].k)! < 2) j++;
    // Between two meeting points only the bends that matter are kept.
    const part = l.slice(i, j + 1), kept = simplify(part.map((q) => q.p), eps), names = kept.map((p) => part.find((q) => q.p.x === p.x && q.p.y === p.y)!);
    for (let n = 1; n < names.length; n++) { const a = node(names[n - 1].k, names[n - 1].p), b = node(names[n].k, names[n].p), id = a < b ? `${a} ${b}` : `${b} ${a}`; if (a !== b && !seen.has(id)) { seen.add(id); edges.push({ a, b }); } }
    i = j;
  }
  return mainPiece(link({ nodes: [...nodes.values()], edges }, 14 / ref.metersPerPx));
}

/** What hangs together with most of it. A yard's own lane or a path cut off at the map's edge leads nowhere. */
function mainPiece(n: Network): Network {
  const up = new Map<string, string>(), top = (x: string): string => { while (up.has(x)) x = up.get(x)!; return x; }, at = new Map(n.nodes.map((q) => [q.id, q])), sum = new Map<string, number>();
  for (const e of n.edges) { const a = top(e.a), b = top(e.b); if (a !== b) up.set(a, b); }
  for (const e of n.edges) { const a = at.get(e.a)!, b = at.get(e.b)!, k = top(e.a); sum.set(k, (sum.get(k) ?? 0) + Math.hypot(a.x - b.x, a.y - b.y)); }
  const best = [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { nodes: n.nodes.filter((q) => top(q.id) === best), edges: n.edges.filter((e) => top(e.a) === best) };
}

/** Pieces that come within `near` of each other are joined there: a path often starts at the kerb, not in the middle of the road. */
export function link(n: Network, near: number): Network {
  const up = new Map<string, string>(), top = (x: string): string => { while (up.has(x)) x = up.get(x)!; return x; }, cells = new Map<string, Network['nodes']>(), pairs: { a: string; b: string; d: number }[] = [];
  for (const e of n.edges) { const a = top(e.a), b = top(e.b); if (a !== b) up.set(a, b); }
  for (const p of n.nodes) {
    const cx = Math.floor(p.x / near), cy = Math.floor(p.y / near);
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) for (const q of cells.get(`${x},${y}`) ?? []) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < near && top(p.id) !== top(q.id)) pairs.push({ a: p.id, b: q.id, d }); }
    const k = `${cx},${cy}`, c = cells.get(k); if (c) c.push(p); else cells.set(k, [p]);
  }
  const more: Network['edges'] = [];
  for (const { a, b } of pairs.sort((p, q) => p.d - q.d)) { const x = top(a), y = top(b); if (x !== y) { up.set(x, y); more.push({ a, b, inferred: true }); } }
  return more.length ? { nodes: n.nodes, edges: [...n.edges, ...more] } : n;
}
