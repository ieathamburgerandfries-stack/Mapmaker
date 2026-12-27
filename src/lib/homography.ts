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

/**
 * Perspective correction. `quad` is the map's four corners in the photo, in
 * the order top-left, top-right, bottom-right, bottom-left. The result is the
 * map as if photographed square-on (bilinear sampling).
 */
export function straighten(src: Raster, quad: Px[], size = rectifiedSize(quad)): Raster | null {
  const { w, h } = size;
  const back = homography(
    [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    quad,
  );
  return back ? warp(src, back, w, h) : null;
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

/**
 * Finds the map's circular border automatically. `on(x, y)` says whether a
 * pixel belongs to the border (for example: matches the colour the user tapped
 * on the rim). Random sets of five border pixels each propose an ellipse; the
 * proposal that the most border pixels lie on, all the way round, wins (RANSAC).
 */
export function findEllipse(w: number, h: number, on: (x: number, y: number) => boolean): Ellipse | null {
  const pts: Px[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) pts.push({ x, y });
  if (pts.length < 40) return null;
  let seed = 4242;
  const rnd = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000) * n);
  const some = pts.length > 2500 ? Array.from({ length: 2500 }, () => pts[rnd(pts.length)]) : pts;
  const score = (e: Ellipse, list: Px[]) => {
    const c = Math.cos(e.angle), s = Math.sin(e.angle), tol = Math.max(1.5, e.b * 0.012);
    const sectors = new Uint8Array(36);
    const hits: Px[] = [];
    for (const p of list) {
      const u = (c * (p.x - e.cx) + s * (p.y - e.cy)) / e.a, v = (-s * (p.x - e.cx) + c * (p.y - e.cy)) / e.b;
      if (Math.abs(Math.hypot(u, v) - 1) * e.b < tol) { hits.push(p); sectors[Math.floor(((Math.atan2(v, u) + Math.PI) / (2 * Math.PI)) * 35.999)] = 1; }
    }
    const round = sectors.reduce((t, v) => t + v, 0) / 36; // how much of the way round is covered
    return { value: hits.length * round * round, hits, round };
  };
  let best: { e: Ellipse; value: number; hits: Px[]; round: number } | null = null;
  for (let it = 0; it < 1200; it++) {
    const five = Array.from({ length: 5 }, () => some[rnd(some.length)]);
    const e = fitEllipse(five);
    if (!e || e.a / e.b > 3 || e.b < Math.min(w, h) * 0.12 || e.a > Math.max(w, h)) continue;
    const sc = score(e, some);
    if (!best || sc.value > best.value) best = { e, ...sc };
  }
  if (!best || best.round < 0.5) return null;
  const refit = fitEllipse(best.hits);
  return refit && score(refit, some).value >= best.value * 0.9 ? refit : best.e;
}
