import type { Px } from './types';

export const dist = (a: Px, b: Px) => Math.hypot(a.x - b.x, a.y - b.y);

/** Closest point to `p` on segment a–b, with its position `t` in [0, 1] along the segment. */
export function projectOnSegment(p: Px, a: Px, b: Px): { point: Px; t: number; d: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { point, t, d: dist(p, point) };
}

export function polylineLength(pts: Px[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

export type Progress = {
  /** Where the user is, pulled onto the route. */
  point: Px;
  /** Distance already covered along the route. */
  along: number;
  total: number;
  /** How far the user is from the route. */
  off: number;
  /** The route split at the user's position, for drawing. */
  done: Px[];
  remaining: Px[];
};

/**
 * Finds how far along `route` the position `p` is.
 * `hintAlong` (the previous result) stops the marker jumping to a later or
 * earlier leg where the route doubles back or crosses itself: a candidate
 * further from the hint has to be clearly closer to the user to win.
 */
export function progressAlong(route: Px[], p: Px, hintAlong?: number): Progress | null {
  if (route.length < 2) return null;
  const total = polylineLength(route);
  let best: { i: number; point: Px; along: number; off: number; score: number } | null = null;
  let acc = 0;
  for (let i = 1; i < route.length; i++) {
    const seg = dist(route[i - 1], route[i]);
    const pr = projectOnSegment(p, route[i - 1], route[i]);
    const along = acc + pr.t * seg;
    const score = pr.d + (hintAlong === undefined ? 0 : 0.15 * Math.abs(along - hintAlong));
    if (!best || score < best.score) best = { i, point: pr.point, along, off: pr.d, score };
    acc += seg;
  }
  const b = best!;
  return {
    point: b.point,
    along: b.along,
    total,
    off: b.off,
    done: [...route.slice(0, b.i), b.point],
    remaining: [b.point, ...route.slice(b.i)],
  };
}
