import { geoToPx, GeoRef } from './georef';
import { toLocal } from './geo';
import { applyH, H, homographyLsq } from './homography';
import type { ControlPoint, LatLng, Px } from './types';
import { frameOf } from './upright';

/**
 * A photo whose board could not be told is straightened by the ground instead: once its roads or its park have found their
 * place, they say how the picture would have to lie to be a map. `h`: from the picture to one of w x h2, still the same way up.
 * Null if it lies well enough as it is, or so badly that the placement must be at fault. Signs are never drawn quite to scale.
 */
export function squareByGround(pins: ControlPoint[], w: number, h: number): { h: H; w: number; h2: number } | null {
  if (pins.length < 8) return null;
  const o = pins[0].geo, k = Math.max(w, h), far = Math.max(1, ...pins.map((p) => { const q = toLocal(o, p.geo); return Math.hypot(q.e, q.s); }));
  const g = homographyLsq(pins.map((p) => ({ x: p.px.x / k, y: p.px.y / k })), pins.map((p) => { const q = toLocal(o, p.geo); return { x: q.e / far, y: q.s / far }; }));
  if (!g || !g.every(Number.isFinite)) return null;
  const m: H = [g[0] / k, g[1] / k, g[2], g[3] / k, g[4] / k, g[5], g[6] / k, g[7] / k, g[8]];
  /** How a small square at a spot comes out: its longest over its shortest stretch, and its size. */
  const at = (x: number, y: number) => { const d = k / 200, p = applyH(m, { x, y }), a = applyH(m, { x: x + d, y }), b = applyH(m, { x, y: y + d }), [A, B, C, D] = [a.x - p.x, b.x - p.x, a.y - p.y, b.y - p.y], s = A * A + B * B + C * C + D * D, t = Math.abs(A * D - B * C), q = Math.sqrt(Math.max(0, s * s - 4 * t * t)); return { skew: Math.sqrt((s + q) / Math.max(1e-30, s - q)), size: Math.sqrt(t), up: Math.atan2(-D, -B) }; };
  const mid = at(w / 2, h / 2), sizes = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]].map(([x, y]) => at(x * w, y * h).size), deep = Math.max(...sizes) / Math.min(...sizes);
  if ((mid.skew < 1.05 && deep < 1.08) || mid.skew > 1.7 || deep > 2.2) return null;
  // Turned so that up stays up.
  const t = -Math.PI / 2 - mid.up, c = Math.cos(t), s = Math.sin(t), r: H = [0, 1, 2].map((i) => c * m[i] - s * m[3 + i]).concat([0, 1, 2].map((i) => s * m[i] + c * m[3 + i]), [m[6], m[7], m[8]]);
  return frameOf(r.map((v) => v / m[8]), { x0: 0, y0: 0, x1: w, y1: h }, k);
}

/** Only what runs over the picture, or right beside it, to a tenth of a metre: it is kept with the map, and saved each time anything changes. */
export function over(lines: LatLng[][], ref: GeoRef, w: number, h: number): LatLng[][] {
  const mx = 0.06 * w, my = 0.06 * h, out: LatLng[][] = [], off = (p: Px) => (p.x < -mx ? 1 : p.x > w + mx ? 2 : 0) | (p.y < -my ? 4 : p.y > h + my ? 8 : 0);
  for (const l of lines) {
    let run: LatLng[] = [], was = 0;
    l.forEach((g, i) => { const o = off(geoToPx(ref, g)); if (i && !(o & was)) { if (!run.length) run.push(l[i - 1]); run.push(g); } else if (run.length) { out.push(run); run = []; } was = o; });
    if (run.length) out.push(run);
  }
  return out.map((l) => l.map((g) => ({ lat: Math.round(g.lat * 1e6) / 1e6, lng: Math.round(g.lng * 1e6) / 1e6 })));
}
