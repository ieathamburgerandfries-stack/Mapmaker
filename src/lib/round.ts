import type { Ellipse, H } from './homography';
import { inRing, ringOf } from './ring';
import type { Px } from './types';
import type { Line } from './upright';

/**
 * Straightening by the circle a map is drawn in, for photos that do not show the corners of the board. A circle seen at a
 * slant is an ellipse, and with the lens known there are just two ways of holding the camera that give that ellipse. Which
 * of the two it was, and which way is up, the straight things around the circle tell: the title, the frame, the legend.
 */

/** Eigenvalues and vectors of a symmetric 3x3, largest first. */
function eigen(m: number[][]): { value: number; vector: number[] }[] {
  const a = m.map((r) => [...r]), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let round = 0; round < 60; round++) {
    let p = 0, q = 1;
    for (const [i, j] of [[0, 2], [1, 2]]) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) { p = i; q = j; }
    if (Math.abs(a[p][q]) < 1e-14) break;
    const t = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]), c = Math.cos(t), s = Math.sin(t);
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  return [0, 1, 2].map((i) => ({ value: a[i][i], vector: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.value - x.value);
}

/** Flatter than this, and the slant can be read off it. Nearer to round, a hair's breadth would make degrees of difference: then it is only made round. */
const SLANTED = 0.97;

/** What makes the photo square-on: photo pixels to a picture of about the same size. `lens`: 35 mm-equivalent focal length. */
export function squareByCircle(e: Ellipse, w: number, h: number, lens: number | undefined, lines: Line[]): { h: H; /** Degrees it was turned by. */ tilt: number } {
  const f = ((lens ?? 26) / 43.27) * Math.hypot(w, h), cx = w / 2, cy = h / 2, rim = ringOf({ ...e, a: e.a * 1.03, b: e.b * 1.03 }, 90);
  // Inside the circle are roads, which run every way.
  const straight = lines.filter((l) => !inRing(rim, { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 })), total = straight.reduce((t, l) => t + l.len, 0);
  const at = (m: H, p: Px): Px => { const q = m[6] * p.x + m[7] * p.y + m[8]; return { x: (m[0] * p.x + m[1] * p.y + m[2]) / q, y: (m[3] * p.x + m[4] * p.y + m[5]) / q }; };
  /** Turned upright by what is nearly level or upright already; and how much of it then is. */
  const upright = (m: H): { h: H; share: number } => {
    const off = straight.map((l) => { const a = at(m, l.a), b = at(m, l.b), t = Math.atan2(b.y - a.y, b.x - a.x); return { t: t - Math.round(t / (Math.PI / 2)) * (Math.PI / 2), len: l.len }; });
    let turn = 0, most = -1;
    for (let t = -0.2; t <= 0.2; t += 0.004) { const s = off.reduce((v, o) => v + o.len * Math.max(0, 1 - Math.abs(o.t - t) / 0.02), 0) * (1 - 0.5 * Math.abs(t)); if (s > most) { most = s; turn = t; } }
    if (most < 0.12 * total || total < 0.5 * e.a) return { h: m, share: 0 };
    const c = Math.cos(-turn), s = Math.sin(-turn), o = at(m, { x: cx, y: cy }), k = [c, -s, o.x - c * o.x + s * o.y, s, c, o.y - s * o.x - c * o.y];
    return { h: [0, 1, 2].map((i) => k[0] * m[i] + k[1] * m[3 + i] + k[2] * m[6 + i]).concat([0, 1, 2].map((i) => k[3] * m[i] + k[4] * m[3 + i] + k[5] * m[6 + i]), [m[6], m[7], m[8]]), share: most / total };
  };
  if (e.b > SLANTED * e.a) {
    // Drawn out along its short side.
    const c = Math.cos(e.angle), s = Math.sin(e.angle), q = e.a / e.b, a = c * c + q * s * s, b = (1 - q) * c * s, d = s * s + q * c * c;
    return { h: upright([a, b, cx - a * cx - b * cy, b, d, cy - b * cx - d * cy, 0, 0, 1]).h, tilt: (Math.acos(Math.min(1, e.b / e.a)) * 180) / Math.PI };
  }
  // The ellipse as a cone of rays from the camera.
  const c = Math.cos(e.angle), s = Math.sin(e.angle), X = (e.cx - cx) / f, Y = (e.cy - cy) / f, A = e.a / f, B = e.b / f;
  const aa = (c * c) / A / A + (s * s) / B / B, bb = c * s * (1 / A / A - 1 / B / B), dd = (s * s) / A / A + (c * c) / B / B;
  const cone = [[aa, bb, -aa * X - bb * Y], [bb, dd, -bb * X - dd * Y], [-aa * X - bb * Y, -bb * X - dd * Y, aa * X * X + 2 * bb * X * Y + dd * Y * Y - 1]];
  const [l1, l2, l3] = eigen(cone), u = Math.sqrt(Math.max(0, (l1.value - l2.value) / (l1.value - l3.value))), v = Math.sqrt(Math.max(0, (l2.value - l3.value) / (l1.value - l3.value)));
  let best: { h: H; share: number; tilt: number } | null = null;
  for (const sign of [1, -1]) {
    let n = [0, 1, 2].map((i) => sign * u * l1.vector[i] + v * l3.vector[i]);
    if (n[2] < 0) n = n.map((t) => -t);
    // Down on the board is what is down in the photo, as near as can be.
    const k = n[1], down0 = [-k * n[0], 1 - k * n[1], -k * n[2]], L = Math.hypot(...down0), down = down0.map((t) => t / L), right = [down[1] * n[2] - down[2] * n[1], down[2] * n[0] - down[0] * n[2], down[0] * n[1] - down[1] * n[0]];
    // A ray meets the board where n . X = 1.
    const row = (t: number[]): number[] => [t[0] / f, t[1] / f, t[2] - (t[0] * cx + t[1] * cy) / f], R = row(right), D = row(down), N = row(n), mid = at([...R, ...D, ...N] as H, { x: e.cx, y: e.cy }), dx = at([...R, ...D, ...N] as H, { x: e.cx + 1, y: e.cy }), g = 1 / Math.hypot(dx.x - mid.x, dx.y - mid.y);
    const m = [...R.map((t, i) => g * t + (e.cx - g * mid.x) * N[i]), ...D.map((t, i) => g * t + (e.cy - g * mid.y) * N[i]), ...N], t = upright(m);
    if (!best || t.share > best.share) best = { ...t, tilt: (Math.acos(Math.min(1, n[2])) * 180) / Math.PI };
  }
  return { h: best!.h.map((q) => q / best!.h[8]), tilt: best!.tilt };
}
