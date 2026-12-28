import type { H } from './homography';
import type { Raster } from './raster';
import type { Px } from './types';

/**
 * Straightening without marking corners. Walls, frames and lines of text run in two directions at right angles. Seen at a
 * slant they no longer do, and there is only one way of holding the camera that explains all of them at once. So: find
 * the straight lines in the photo, then the camera's tilt for which most of them, by length, are level or upright.
 */
export type Line = { a: Px; b: Px; len: number };

/** Straight edges in a photo, longest first. `scale` turns their coordinates into the photo's. */
export function straightLines(r: Raster, edge = 1000): Line[] {
  const k = Math.max(1, Math.max(r.w, r.h) / edge), w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, g = new Float32Array(n), st = Math.max(1, Math.round(k));
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    const X = Math.min(r.w - st, Math.floor(x * k)), Y = Math.min(r.h - st, Math.floor(y * k));
    let t = 0;
    for (let j = 0; j < st; j++) for (let i = 0, o = ((Y + j) * r.w + X) * 4; i < st; i++, o += 4) t += 0.299 * r.data[o] + 0.587 * r.data[o + 1] + 0.114 * r.data[o + 2];
    g[p] = t / (st * st);
  }
  const mag = new Float32Array(n), ang = new Float32Array(n), order: number[] = [];
  for (let y = 1; y < h - 1; y++) for (let p = y * w + 1, e = p + w - 2; p < e; p++) {
    const gx = g[p + 1] - g[p - 1] + 0.5 * (g[p + 1 - w] - g[p - 1 - w] + g[p + 1 + w] - g[p - 1 + w]), gy = g[p + w] - g[p - w] + 0.5 * (g[p + w - 1] - g[p - w - 1] + g[p + w + 1] - g[p - w + 1]);
    const m = Math.sqrt(gx * gx + gy * gy);
    if (m < 14) continue;
    mag[p] = m; ang[p] = Math.atan2(gy, gx); order.push(p);
  }
  // Grow groups of touching pixels whose edges run the same way, from the clearest edges on.
  const bins: number[][] = Array.from({ length: 12 }, () => []);
  for (const p of order) bins[Math.min(11, Math.floor(mag[p] / 20))].push(p);
  const used = new Uint8Array(n), out: Line[] = [], least = 0.022 * Math.max(w, h), group: number[] = [];
  for (let b = 11; b >= 0; b--) for (const s of bins[b]) {
    if (used[s]) continue;
    group.length = 0; group.push(s); used[s] = 1;
    let cx = Math.cos(ang[s]), cy = Math.sin(ang[s]);
    for (let i = 0; i < group.length; i++) {
      const p = group[i], l = Math.sqrt(cx * cx + cy * cy) || 1;
      for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy + dx;
        if (used[q] || !mag[q]) continue;
        const ux = Math.cos(ang[q]), uy = Math.sin(ang[q]);
        if ((ux * cx + uy * cy) / l < 0.94) continue; // within 20 degrees
        used[q] = 1; group.push(q); cx += ux; cy += uy;
      }
    }
    if (group.length < least) continue;
    let sw = 0, mx = 0, my = 0;
    for (const p of group) { const m = mag[p], x = p % w; sw += m; mx += m * x; my += (m * (p - x)) / w; }
    mx /= sw; my /= sw;
    let xx = 0, yy = 0, xy = 0;
    for (const p of group) { const m = mag[p], x = (p % w) - mx, y = Math.floor(p / w) - my; xx += m * x * x; yy += m * y * y; xy += m * x * y; }
    const t = 0.5 * Math.atan2(2 * xy, xx - yy), dx = Math.cos(t), dy = Math.sin(t);
    let lo = Infinity, hi = -Infinity, off = 0;
    for (const p of group) { const x = (p % w) - mx, y = Math.floor(p / w) - my, u = x * dx + y * dy; if (u < lo) lo = u; if (u > hi) hi = u; off += Math.abs(y * dx - x * dy); }
    if (hi - lo < least || off / group.length > 1.4) continue; // short, or not straight
    out.push({ a: { x: (mx + lo * dx + 0.5) * k, y: (my + lo * dy + 0.5) * k }, b: { x: (mx + hi * dx + 0.5) * k, y: (my + hi * dy + 0.5) * k }, len: (hi - lo) * k });
  }
  return out.sort((p, q) => q.len - p.len);
}

export type Upright = {
  /** From the photo to the board seen squarely on (in units of its own; see `frameOf`). */
  h: H;
  /** How far the camera was from square-on, degrees: sideways, up or down, and turned. */
  yaw: number; pitch: number; roll: number;
  /** Share of all line length that came out level or upright, 0..1. */
  square: number;
  /** Is there enough to go on? */
  sure: boolean;
};

/** Focal length in pixels, from what the photo says of its lens (35 mm equivalent). Phones' main cameras are about 26. */
export const focal = (w: number, h: number, lens = 26) => (lens * Math.hypot(w, h)) / 43.27;

type V3 = [number, number, number];
/** The board's own directions, seen from the camera, when it is turned like this. */
function axes(yaw: number, pitch: number, roll: number): { X: V3; Y: V3; Z: V3 } {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  const x: V3 = [ca, 0, -sa], y: V3 = [sa * sb, cb, ca * sb], z: V3 = [sa * cb, -sb, ca * cb];
  const mix = (p: number, q: number): V3 => [x[0] * p + y[0] * q, x[1] * p + y[1] * q, x[2] * p + y[2] * q];
  return { X: mix(cc, sc), Y: mix(-sc, cc), Z: z };
}

/** The camera's tilt that makes the photo's lines level and upright. Null when there are too few lines. */
export function findUpright(lines: Line[], w: number, h: number, lens?: number): Upright | null {
  const f = focal(w, h, lens), use = lines.slice(0, 500), n = use.length;
  if (n < 8) return null;
  // Each line and the camera's eye span a plane; the line's true direction lies in it. `N` holds the planes' normals.
  const N = new Float64Array(n * 3), W = new Float64Array(n), S = new Float64Array(n), side = Math.max(w, h);
  let total = 0;
  use.forEach(({ a, b, len }, i) => {
    const p = [a.x - w / 2, a.y - h / 2, f], q = [b.x - w / 2, b.y - h / 2, f], c = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = Math.hypot(...c) || 1;
    N[i * 3] = c[0] / l; N[i * 3 + 1] = c[1] / l; N[i * 3 + 2] = c[2] / l;
    W[i] = Math.min(len, 0.35 * side); S[i] = (0.0011 * side) / len; total += W[i]; // how well its direction is known: a pixel over its length
  });
  const score = (yaw: number, pitch: number, roll: number, slack: number, few = n) => {
    const { X, Y } = axes(yaw, pitch, roll);
    let t = 0;
    for (let i = 0, j = 0; i < few; i++, j += 3) {
      const u = Math.abs(N[j] * X[0] + N[j + 1] * X[1] + N[j + 2] * X[2]), v = Math.abs(N[j] * Y[0] + N[j + 1] * Y[1] + N[j + 2] * Y[2]), e = (u < v ? u : v) / (S[i] + slack);
      if (e < 3) t += W[i] * Math.exp(-0.5 * e * e);
    }
    return t;
  };
  // Boards are photographed roughly upright: a steep tilt must earn its place.
  const cost = (y: number, p: number, r: number) => 1 - 0.05 * (y * y + p * p) - 0.1 * r * r;
  const D = Math.PI / 180, few = Math.min(n, 160), found: { v: number; at: [number, number, number] }[] = [];
  for (let y = -48; y <= 48; y += 6) for (let p = -48; p <= 48; p += 6) for (let r = -30; r <= 30; r += 3) found.push({ v: score(y * D, p * D, r * D, 0.03, few) * cost(y * D, p * D, r * D), at: [y * D, p * D, r * D] });
  found.sort((a, b) => b.v - a.v);
  const starts: typeof found = [];
  for (const c of found) { if (starts.length >= 6) break; if (!starts.some((s) => Math.max(...s.at.map((v, i) => Math.abs(v - c.at[i]))) < 8 * D)) starts.push(c); }
  const settled = starts.map((s) => {
    const at = [...s.at] as [number, number, number];
    for (const slack of [0.02, 0.008, 0.003, 0.0012]) {
      let v = score(...at, slack) * cost(...at), step = slack * 2;
      for (let round = 0; round < 40 && step > slack * 0.02; round++) {
        let better = false;
        for (const [i, d] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) { const t = [...at] as typeof at; t[i] += d * step; const c = score(...t, slack) * cost(...t); if (c > v) { v = c; at[i] = t[i]; better = true; } }
        if (!better) step /= 2;
      }
    }
    return { at, v: score(...at, 0.0012) * cost(...at) };
  }).sort((a, b) => b.v - a.v)[0];
  const [yaw, pitch, roll] = settled.at, { X, Y, Z } = axes(yaw, pitch, roll);
  // Both directions are needed: level lines alone leave the sideways tilt open.
  let level = 0, up = 0;
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    const u = Math.abs(N[j] * X[0] + N[j + 1] * X[1] + N[j + 2] * X[2]), v = Math.abs(N[j] * Y[0] + N[j + 1] * Y[1] + N[j + 2] * Y[2]), far = 2.5 * (S[i] + 0.0012);
    if (u < v ? u < far : v < far) { if (u < v) level += W[i]; else up += W[i]; }
  }
  const row = (v: V3) => [v[0], v[1], v[2] * f - (v[0] * w) / 2 - (v[1] * h) / 2], hm = [...row(X), ...row(Y), ...row(Z)], square = (level + up) / total;
  return { h: hm.map((v) => v / hm[8]), yaw: yaw / D, pitch: pitch / D, roll: roll / D, square, sure: square > 0.45 && Math.min(level, up) > 0.12 * (level + up) && level + up > 2.5 * side };
}

/** The upright view as a picture: the transform into pixels, and the size that keeps the photo's detail in the middle of `box`. */
export function frameOf(h: H, box: { x0: number; y0: number; x1: number; y1: number }, most: number, grow = 1): { h: H; w: number; h2: number } | null {
  const to = (x: number, y: number) => { const q = h[6] * x + h[7] * y + h[8]; return q > 1e-6 ? { x: (h[0] * x + h[1] * y + h[2]) / q, y: (h[3] * x + h[4] * y + h[5]) / q } : null; };
  const c = [to(box.x0, box.y0), to(box.x1, box.y0), to(box.x1, box.y1), to(box.x0, box.y1)];
  if (c.some((p) => !p)) return null;
  const P = c as Px[], x0 = Math.min(...P.map((p) => p.x)), x1 = Math.max(...P.map((p) => p.x)), y0 = Math.min(...P.map((p) => p.y)), y1 = Math.max(...P.map((p) => p.y));
  const mx = (box.x0 + box.x1) / 2, my = (box.y0 + box.y1) / 2, a = to(mx - 5, my)!, b = to(mx + 5, my)!, d = to(mx, my - 5)!, e = to(mx, my + 5)!;
  const per = Math.max(10 / Math.hypot(b.x - a.x, b.y - a.y), 10 / Math.hypot(e.x - d.x, e.y - d.y)) * grow; // pixels to a unit
  const s = Math.min(per, most / Math.max(x1 - x0, y1 - y0)), w = Math.max(2, Math.round((x1 - x0) * s)), h2 = Math.max(2, Math.round((y1 - y0) * s));
  const m = [s * h[0] - s * x0 * h[6], s * h[1] - s * x0 * h[7], s * h[2] - s * x0 * h[8], s * h[3] - s * y0 * h[6], s * h[4] - s * y0 * h[7], s * h[5] - s * y0 * h[8], h[6], h[7], h[8]];
  return { h: m.map((v) => v / m[8]), w, h2 };
}

/** Lines as they lie once straightened. */
export const moved = (lines: Line[], h: H): Line[] => {
  const to = (p: Px) => { const q = h[6] * p.x + h[7] * p.y + h[8]; return { x: (h[0] * p.x + h[1] * p.y + h[2]) / q, y: (h[3] * p.x + h[4] * p.y + h[5]) / q }; };
  return lines.map((l) => { const a = to(l.a), b = to(l.b); return { a, b, len: Math.hypot(a.x - b.x, a.y - b.y) }; });
};
