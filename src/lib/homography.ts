import type { Raster } from './raster';
import type { Px } from './types';

/** 3x3 projective transform, row-major, with h[8] = 1. */
export type H = number[];

/** Solves A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** The projective transform that carries the four `from` points onto the four `to` points. */
export function homography(from: Px[], to: Px[]): H | null {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyH(h: H, p: Px): Px {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** True when the four corners (in order round the shape) form a convex outline that can be straightened. */
export function isConvexQuad(q: Px[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Output size for a straightened quad: the longer of each pair of opposite sides. */
export function rectifiedSize(q: Px[]): { w: number; h: number } {
  const d = (a: Px, b: Px) => Math.hypot(a.x - b.x, a.y - b.y);
  return {
    w: Math.max(2, Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2])))),
    h: Math.max(2, Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])))),
  };
}

/** A phone's main camera sees about as much as a 26 mm lens on a 35 mm camera. Used when the photo does not say. */
const USUAL_LENS = 26;

/**
 * The board's true shape, from how perspective has bent it: its proportions, and its four corners
 * in the photo. `lens` is the photo's 35 mm-equivalent focal length, if known.
 *
 * With `openBottom`, the bottom edge is not in the photo, and the lower two points are just places
 * on the left and right edges. A sign's top is level and its sides upright, so where the bottom
 * would run is known: every upright shares a direction in space, "level" is square to it, and both
 * can be read from the three edges that are visible.
 * Null if the edges are too nearly in line to tell.
 */
export function boardShape(quad: Px[], w: number, h: number, lens?: number, openBottom = false): { quad: Px[]; aspect: number } | null {
  type V = [number, number, number];
  const f = ((lens ?? USUAL_LENS) / 43.27) * Math.hypot(w, h);
  const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const ray = (p: Px): V => [(p.x - w / 2) / f, (p.y - h / 2) / f, 1];
  const [tl, tr, br, bl] = quad.map(ray);
  // Each edge and the camera span a plane; two such planes meet in the direction the edges share.
  let down = unit(cross(cross(tl, bl), cross(tr, br)));
  if (down[1] < 0) down = [-down[0], -down[1], -down[2]];
  const topPlane = unit(cross(tl, tr));
  let across = openBottom ? unit(cross(topPlane, down)) : unit(cross(topPlane, cross(bl, br)));
  if (across[0] < 0) across = [-across[0], -across[1], -across[2]];
  let out = unit(cross(across, down));
  if (out[2] < 0) out = [-out[0], -out[1], -out[2]];
  const on = (r: V): V | null => { const k = dot(out, r); return k > 0.02 ? [r[0] / k, r[1] / k, r[2] / k] : null; };
  const P = [tl, tr, br, bl].map(on);
  if (P.some((p) => !p)) return null;
  const [A, B, C, D] = P as V[], len = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  if (!openBottom) return { quad, aspect: (len(A, B) + len(D, C)) / (len(A, D) + len(B, C)) };
  const wide = len(A, B), tall = Math.max(len(A, D), len(B, C));
  const drop = (p: V): Px => { const q = [0, 1, 2].map((i) => p[i] + tall * down[i]); return { x: (q[0] / q[2]) * f + w / 2, y: (q[1] / q[2]) * f + h / 2 }; };
  if (!(wide > 0) || !(tall > 0) || A[2] + tall * down[2] <= 0 || B[2] + tall * down[2] <= 0) return null;
  return { quad: [quad[0], quad[1], drop(B), drop(A)], aspect: wide / tall };
}

/**
 * Perspective correction. `quad` is the map's four corners in the photo, in
 * the order top-left, top-right, bottom-right, bottom-left. The result is the
 * map as if photographed square-on (bilinear sampling).
 */
export function straighten(src: Raster, quad: Px[], size = rectifiedSize(quad), blank = false): Raster | null {
  const { w, h } = size;
  const back = homography(
    [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    quad,
  );
  if (!back) return null;
  if (!blank) return warp(src, back, w, h);
  // Parts of the board that are not in the photo: plain white, rather than its edge smeared out.
  const out = warp(src, back, w, h, false);
  for (let i = 3; i < out.data.length; i += 4) if (!out.data[i]) out.data[i - 3] = out.data[i - 2] = out.data[i - 1] = out.data[i] = 255;
  return out;
}

/** The part of a picture between two opposite corners. */
export function crop(src: Raster, x0: number, y0: number, x1: number, y1: number): Raster {
  const l = Math.max(0, Math.round(Math.min(x0, x1))), t = Math.max(0, Math.round(Math.min(y0, y1)));
  const w = Math.max(1, Math.min(src.w, Math.round(Math.max(x0, x1))) - l), h = Math.max(1, Math.min(src.h, Math.round(Math.max(y0, y1))) - t);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(src.data.subarray(((y + t) * src.w + l) * 4, ((y + t) * src.w + l + w) * 4), y * w * 4);
  return { w, h, data };
}

/** Inverse of a projective transform. */
export function invertH(h: H): H {
  const [a, b, c, d, e, f, g, i, j] = h;
  const A = e * j - f * i, B = -(d * j - f * g), C = d * i - e * g;
  const det = a * A + b * B + c * C;
  return [A, -(b * j - c * i), b * f - c * e, B, a * j - c * g, -(a * f - c * d), C, -(a * i - b * g), a * e - b * d].map((v) => v / det);
}

/** Least-squares projective transform through many point pairs (four or more). */
export function homographyLsq(from: Px[], to: Px[]): H | null {
  if (from.length < 4) return null;
  const N = Array.from({ length: 8 }, () => new Array(8).fill(0)), rhs = new Array(8).fill(0);
  const add = (row: number[], v: number) => { for (let i = 0; i < 8; i++) { rhs[i] += row[i] * v; for (let k = 0; k < 8; k++) N[i][k] += row[i] * row[k]; } };
  for (let i = 0; i < from.length; i++) {
    const { x, y } = from[i], { x: u, y: v } = to[i];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  }
  const h = solve(N, rhs);
  return h ? [...h, 1] : null;
}

/** Builds a w x h picture where each output pixel takes its colour from `back`(pixel) in `src` (bilinear). */
export function warp(src: Raster, back: H, w: number, h: number, clamp = true): Raster {
  const out = new Uint8ClampedArray(w * h * 4);
  const s = src.data, sw = src.w, sh = src.h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5, py = y + 0.5;
      const ww = back[6] * px + back[7] * py + back[8];
      if (!clamp) {
        // Leave pixels that fall outside the source transparent (alpha 0) so callers know they are empty.
        const ux = (back[0] * px + back[1] * py + back[2]) / ww, uy = (back[3] * px + back[4] * py + back[5]) / ww;
        if (!(ww > 0) || ux < 0.5 || uy < 0.5 || ux > sw - 0.5 || uy > sh - 0.5) continue;
      }
      const fx = Math.min(sw - 1.001, Math.max(0, (back[0] * px + back[1] * py + back[2]) / ww - 0.5));
      const fy = Math.min(sh - 1.001, Math.max(0, (back[3] * px + back[4] * py + back[5]) / ww - 0.5));
      const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
      const i = (y0 * sw + x0) * 4, j = i + sw * 4, o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[o + c] =
          (s[i + c] * (1 - ax) + s[i + 4 + c] * ax) * (1 - ay) + (s[j + c] * (1 - ax) + s[j + 4 + c] * ax) * ay;
      }
      out[o + 3] = 255;
    }
  }
  return { w, h, data: out };
}

// ---- Circle correction -------------------------------------------------------

export type Ellipse = { cx: number; cy: number; /** Semi-axes, a >= b. */ a: number; b: number; /** Direction of the long axis, radians. */ angle: number };

/** Least-squares ellipse through five or more points on its outline. Null if they do not form an ellipse. */
export function fitEllipse(pts: Px[]): Ellipse | null {
  if (pts.length < 5) return null;
  const mx = pts.reduce((t, p) => t + p.x, 0) / pts.length, my = pts.reduce((t, p) => t + p.y, 0) / pts.length;
  const sc = Math.max(1e-9, Math.max(...pts.map((p) => Math.hypot(p.x - mx, p.y - my))));
  // Conic A x^2 + B xy + C y^2 + D x + E y = 1 in centred, scaled coordinates.
  const N = Array.from({ length: 5 }, () => new Array(5).fill(0)), rhs = new Array(5).fill(0);
  for (const p of pts) {
    const x = (p.x - mx) / sc, y = (p.y - my) / sc, row = [x * x, x * y, y * y, x, y];
    for (let i = 0; i < 5; i++) { rhs[i] += row[i]; for (let j = 0; j < 5; j++) N[i][j] += row[i] * row[j]; }
  }
  const q = solve(N, rhs);
  if (!q) return null;
  const [A, B, C, D, E] = q;
  const disc = 4 * A * C - B * B;
  if (disc <= 1e-12) return null; // a hyperbola or parabola
  const x0 = (B * E - 2 * C * D) / disc, y0 = (B * D - 2 * A * E) / disc;
  const f = 1 - (A * x0 * x0 + B * x0 * y0 + C * y0 * y0 + D * x0 + E * y0); // A u^2 + B uv + C v^2 = f about the centre
  const mean = (A + C) / 2, diff = Math.hypot((A - C) / 2, B / 2);
  const l1 = mean - diff, l2 = mean + diff; // l1 <= l2: l1 belongs to the long axis
  if (f <= 0 || l1 <= 0) return null;
  return {
    cx: mx + x0 * sc, cy: my + y0 * sc,
    a: Math.sqrt(f / l1) * sc, b: Math.sqrt(f / l2) * sc,
    angle: Math.abs(B) < 1e-12 && A <= C ? 0 : Math.atan2(l1 - A, B / 2),
  };
}

/** Roughly how far a point is from an ellipse's outline, measured along the line to its centre. */
export function offEllipse(e: Ellipse, p: Px): number {
  const c = Math.cos(e.angle), s = Math.sin(e.angle), dx = p.x - e.cx, dy = p.y - e.cy;
  const u = (c * dx + s * dy) / e.a, v = (-s * dx + c * dy) / e.b, r = Math.hypot(u, v);
  return r < 1e-9 ? e.b : Math.abs(1 - 1 / r) * Math.hypot(dx, dy);
}

/**
 * The best ellipse through points tapped by hand. With seven or more, a stray point (a slip of the
 * finger) is recognised by how much better the rest agree without it, and left out.
 */
export function fitRim(pts: Px[]): { ellipse: Ellipse | null; stray: boolean[]; /** Typical distance of the points used from the outline, in pixels. */ error: number } {
  const stray = pts.map(() => false);
  const typical = (e: Ellipse, list: Px[]) => Math.sqrt(list.reduce((t, p) => t + offEllipse(e, p) ** 2, 0) / list.length);
  let used = pts.map((_, i) => i), ellipse = fitEllipse(pts);
  while (used.length >= 7) {
    const now = ellipse ? typical(ellipse, used.map((i) => pts[i])) : Infinity;
    let best: { e: Ellipse; err: number; out: number } | null = null;
    for (const out of used) {
      const rest = used.filter((i) => i !== out).map((i) => pts[i]), e = fitEllipse(rest);
      if (!e) continue;
      const err = typical(e, rest);
      if (!best || err < best.err) best = { e, err, out };
    }
    if (!best || best.err > 0.35 * now || offEllipse(best.e, pts[best.out]) < 0.015 * best.e.a) break;
    stray[best.out] = true;
    used = used.filter((i) => i !== best!.out);
    ellipse = best.e;
  }
  return { ellipse, stray, error: ellipse ? typical(ellipse, used.map((i) => pts[i])) : 0 };
}

/**
 * Many maps are drawn inside a circle. Photographed at an angle the circle
 * becomes an ellipse, and stretching the picture until it is a circle again
 * undoes the tilt. This fixes the squash, not the "far side looks smaller"
 * effect; for that, use the four corners.
 */
export function unsquash(src: Raster, e: Ellipse): Raster {
  const k = e.a / e.b, c = Math.cos(e.angle), s = Math.sin(e.angle);
  // Forward: stretch by k along the short axis, about the ellipse centre.
  const m = [c * c + k * s * s, (1 - k) * c * s, (1 - k) * c * s, s * s + k * c * c];
  const fwd = (p: Px) => ({ x: m[0] * (p.x - e.cx) + m[1] * (p.y - e.cy), y: m[2] * (p.x - e.cx) + m[3] * (p.y - e.cy) });
  const corners = [{ x: 0, y: 0 }, { x: src.w, y: 0 }, { x: src.w, y: src.h }, { x: 0, y: src.h }].map(fwd);
  const minX = Math.min(...corners.map((p) => p.x)), minY = Math.min(...corners.map((p) => p.y));
  const w = Math.round(Math.max(...corners.map((p) => p.x)) - minX), h = Math.round(Math.max(...corners.map((p) => p.y)) - minY);
  const det = m[0] * m[3] - m[1] * m[2];
  const i = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det];
  // Back: output pixel -> source pixel.
  return warp(src, [i[0], i[1], i[0] * minX + i[1] * minY + e.cx, i[2], i[3], i[2] * minX + i[3] * minY + e.cy, 0, 0, 1], w, h);
}
