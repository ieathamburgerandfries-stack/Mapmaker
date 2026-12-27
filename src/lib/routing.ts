import { dist, projectOnSegment } from './polyline';
import type { PathEdge, PathNode, Px } from './types';

export type Route = {
  /** Start, the walk along the path network, then the destination. */
  points: Px[];
  /** False when no drawn path connects the two ends and the route is a straight line. */
  viaNetwork: boolean;
};

type Snap = { edge: number; t: number; point: Px; d: number };

/** Closest point on the path network to `p`. */
export function snapToNetwork(nodes: PathNode[], edges: PathEdge[], p: Px): Snap | null {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let best: Snap | null = null;
  edges.forEach((e, i) => {
    const a = byId.get(e.a), b = byId.get(e.b);
    if (!a || !b) return;
    const pr = projectOnSegment(p, a, b);
    if (!best || pr.d < best.d) best = { edge: i, t: pr.t, point: pr.point, d: pr.d };
  });
  return best;
}

/**
 * Shortest route from `start` to `end`.
 *
 * Both ends are joined to the nearest point of the drawn path network (which
 * may be mid-way along a path, not only at a junction), then Dijkstra finds the
 * shortest walk between them. With no network, or when the two ends sit on
 * separate unconnected pieces, the result is a straight line.
 */
export function findRoute(nodes: PathNode[], edges: PathEdge[], start: Px, end: Px): Route {
  const direct: Route = { points: [start, end], viaNetwork: false };
  const s = snapToNetwork(nodes, edges, start);
  const t = snapToNetwork(nodes, edges, end);
  if (!s || !t) return direct;

  // Graph = drawn nodes + two temporary nodes where the ends join the network.
  const pos = new Map<string, Px>(nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  const S = '\u0000start', T = '\u0000end';
  pos.set(S, s.point);
  pos.set(T, t.point);
  const adj = new Map<string, { to: string; w: number }[]>();
  const link = (u: string, v: string) => {
    const w = dist(pos.get(u)!, pos.get(v)!);
    (adj.get(u) ?? adj.set(u, []).get(u)!).push({ to: v, w });
    (adj.get(v) ?? adj.set(v, []).get(v)!).push({ to: u, w });
  };
  edges.forEach((e, i) => {
    if (!pos.has(e.a) || !pos.has(e.b)) return;
    // Split this edge at any temporary node lying on it.
    const cuts = [
      ...(s.edge === i ? [{ id: S, t: s.t }] : []),
      ...(t.edge === i ? [{ id: T, t: t.t }] : []),
    ].sort((p, q) => p.t - q.t);
    const chain = [e.a, ...cuts.map((c) => c.id), e.b];
    for (let k = 1; k < chain.length; k++) link(chain[k - 1], chain[k]);
  });

  // Dijkstra. Networks are a few hundred nodes at most, so a linear scan for the minimum is fine.
  const best = new Map<string, number>([[S, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (;;) {
    let u: string | null = null;
    let du = Infinity;
    for (const [id, dd] of best) if (!done.has(id) && dd < du) { u = id; du = dd; }
    if (u === null) return direct; // destination not reachable
    if (u === T) break;
    done.add(u);
    for (const { to, w } of adj.get(u) ?? []) {
      const nd = du + w;
      if (nd < (best.get(to) ?? Infinity)) { best.set(to, nd); prev.set(to, u); }
    }
  }

  const walk: Px[] = [];
  for (let u: string | undefined = T; u !== undefined; u = prev.get(u)) walk.unshift(pos.get(u)!);
  const points = [start, ...walk, end].filter((p, i, arr) => i === 0 || dist(p, arr[i - 1]) > 1e-6);
  return { points: points.length >= 2 ? points : [start, end], viaNetwork: true };
}
