import { blur } from './clean';
import { applyH, H, invertH, solve } from './homography';
import { alike, Shade } from './match';

/**
 * Laying a photo of a small part of a board onto the whole by how it looks, rather than by distinctive points: a bend in a
 * road or a stretch of shore has none, yet is plain to see. First tried everywhere on a coarse copy, at many sizes, then
 * the best places are pulled into line on the pixels themselves.
 */
const shrink = (s: Shade, edge: number): Shade => {
  const k = Math.min(1, edge / Math.max(s.w, s.h)), w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k)), v = new Float32Array(w * h), n = new Uint16Array(w * h);
  for (let y = 0, i = 0; y < s.h; y++) { const r = Math.min(h - 1, (y * k) | 0) * w; for (let x = 0; x < s.w; x++, i++) { const p = r + Math.min(w - 1, (x * k) | 0); v[p] += s.v[i]; n[p]++; } }
  for (let p = 0; p < v.length; p++) v[p] /= n[p] || 1;
  return { v, w, h, k: s.k * k };
};

/** Pulls `h` (b's own pixels -> a's own pixels) into line, by the differences in brightness that are left. */
export function pull(a: Shade, b: Shade, h: H, rounds = 25): H {
  // Work in units of the copies, centred, for a well-behaved solve.
  const S = Math.max(b.w, b.h) / 2, cx = b.w / 2, cy = b.h / 2, Ka: H = [a.k, 0, 0, 0, a.k, 0, 0, 0, 1], Kb: H = [S / b.k, 0, cx / b.k, 0, S / b.k, cy / b.k, 0, 0, 1];
  const mul = (p: H, q: H): H => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => p[r * 3] * q[c] + p[r * 3 + 1] * q[3 + c] + p[r * 3 + 2] * q[6 + c]));
  let m = mul(mul(Ka, h), Kb); m = m.map((v) => v / m[8]);
  const step = Math.max(1, Math.sqrt((b.w * b.h) / 9000)), pts: number[] = [];
  for (let y = 1.5; y < b.h - 1; y += step) for (let x = 1.5; x < b.w - 1; x += step) pts.push((x - cx) / S, (y - cy) / S, b.v[(y | 0) * b.w + (x | 0)]);
  for (let t = 0; t < rounds; t++) {
    // Unknowns: the eight of the transform, and brightness and contrast between the photos.
    const N = 10, A = Array.from({ length: N }, () => new Array<number>(N).fill(0)), g = new Array<number>(N).fill(0), row = new Float64Array(N), res: number[] = [];
    let sa = 0, sb = 0, saa = 0, sab = 0, n = 0;
    const got: number[] = [];
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], q = m[6] * x + m[7] * y + 1, X = (m[0] * x + m[1] * y + m[2]) / q - 0.5, Y = (m[3] * x + m[4] * y + m[5]) / q - 0.5;
      if (!(X >= 1 && Y >= 1 && X < a.w - 2 && Y < a.h - 2)) continue;
      const ix = X | 0, iy = Y | 0, u = X - ix, v = Y - iy, p = iy * a.w + ix, V = a.v, p00 = V[p], p10 = V[p + 1], p01 = V[p + a.w], p11 = V[p + a.w + 1];
      const val = (p00 * (1 - u) + p10 * u) * (1 - v) + (p01 * (1 - u) + p11 * u) * v, gx = (p10 - p00) * (1 - v) + (p11 - p01) * v, gy = (p01 - p00) * (1 - u) + (p11 - p10) * u;
      got.push(x, y, q, X + 0.5, Y + 0.5, val, gx, gy, pts[i + 2]); n++; sa += val; sb += pts[i + 2]; saa += val * val; sab += val * pts[i + 2];
    }
    if (n < 200) return h;
    const c = (n * sab - sa * sb) / Math.max(1e-6, n * saa - sa * sa), d = (sb - c * sa) / n;
    for (let i = 0; i < got.length; i += 9) res.push(got[i + 8] - c * got[i + 5] - d);
    const typical = Math.max(1.5, 1.5 * res.map(Math.abs).sort((p, q) => p - q)[res.length >> 1]);
    for (let i = 0, j = 0; i < got.length; i += 9, j++) {
      const x = got[i], y = got[i + 1], q = got[i + 2], X = got[i + 3], Y = got[i + 4], gx = (c * got[i + 6]) / q, gy = (c * got[i + 7]) / q, f = gx * X + gy * Y, w = 1 / (1 + (res[j] / typical) ** 2);
      row[0] = gx * x; row[1] = gx * y; row[2] = gx; row[3] = gy * x; row[4] = gy * y; row[5] = gy; row[6] = -f * x; row[7] = -f * y; row[8] = got[i + 5] / 50; row[9] = 1;
      for (let r = 0; r < N; r++) { const wr = w * row[r]; g[r] += wr * res[j]; for (let s = r; s < N; s++) A[r][s] += wr * row[s]; }
    }
    for (let r = 0; r < N; r++) { for (let s = 0; s < r; s++) A[r][s] = A[s][r]; A[r][r] *= 1.001; A[r][r] += 1e-6; }
    // Keystone is only weakly held on a small part of the board: a little stiffness keeps it from running off.
    for (const r of [6, 7]) A[r][r] += 0.02 * (A[0][0] + A[4][4]);
    const z = solve(A, g);
    if (!z || z.some((v) => !Number.isFinite(v))) return h;
    for (let r = 0; r < 8; r++) m[r] += z[r];
    if (Math.hypot(z[2], z[5]) < 0.01 && Math.hypot(z[0], z[1], z[3], z[4]) < 0.01) break;
  }
  const out = mul(mul(invertH(Ka), m), invertH(Kb));
  return out.map((v) => v / out[8]);
}

/** The same, coarse to fine. */
export function settleOn(a: Shade, b: Shade, h: H): H {
  let now = h, like = alike(a, b, h);
  for (const f of [0.35, 0.7, 1]) {
    // Both at about the same scale: that of the board's copy.
    const A = shrink(a, Math.max(a.w, a.h) * f), per = Math.hypot(now[0], now[3]) * A.k, B = shrink(b, Math.max(40, (Math.max(b.w, b.h) / b.k) * per));
    if (Math.min(B.w, B.h) < 24) continue;
    const next = pull(A, B, now), l = alike(a, b, next);
    if (l > like - 0.01) { now = next; like = l; }
  }
  return now;
}

/**
 * Is there enough on the photo to hold it in place both ways? Along a single straight road it could slide. 0 to 1: the
 * weakest direction's share of the edges, against the strongest.
 */
export function held(b: Shade): number {
  const s = shrink(b, 300), v = blur(s.v, s.w, s.h, 1); let xx = 0, yy = 0, xy = 0;
  for (let y = 3; y < s.h - 3; y++) for (let x = 3, p = y * s.w + 3; x < s.w - 3; x++, p++) { const gx = v[p + 1] - v[p - 1], gy = v[p + s.w] - v[p - s.w]; if (gx * gx + gy * gy < 25) continue; xx += gx * gx; yy += gy * gy; xy += gx * gy; }
  const t = xx + yy, d = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy);
  return t ? (t - d) / (t + d) : 0;
}

const COARSE = 420;
/** Where on the board could this be? Null if no place stands out. */
export function byShape(a: Shade, b: Shade): { h: H; like: number } | null {
  const A = shrink(a, COARSE), wide = Math.max(8, COARSE / 24), flat = blur(A.v, A.w, A.h, Math.round(wide)), D = A.v.map((v, p) => v - flat[p]);
  const tries: { s: number; x: number; y: number; z: number; w: number; h: number }[] = [];
  for (let size = 150; size > 27; size *= 0.87) {
    const B = shrink(b, size); if (Math.min(B.w, B.h) < 16) break;
    const fb = blur(B.v, B.w, B.h, Math.round(wide)), pts: number[] = [], every = Math.max(1, Math.sqrt((B.w * B.h) / 260));
    for (let y = every / 2; y < B.h; y += every) for (let x = every / 2; x < B.w; x += every) { const q = (y | 0) * B.w + (x | 0); pts.push(x | 0, y | 0, B.v[q] - fb[q]); }
    const m = pts.length / 3; let mean = 0, vb = 0; for (let i = 2; i < pts.length; i += 3) mean += pts[i] / m; for (let i = 2; i < pts.length; i += 3) { pts[i] -= mean; vb += pts[i] ** 2; }
    if (vb / m < 6) continue;
    const off = Int32Array.from({ length: m }, (_, i) => pts[i * 3 + 1] * A.w + pts[i * 3]), val = Float32Array.from({ length: m }, (_, i) => pts[i * 3 + 2]);
    const jump = Math.max(1, Math.round(size / 45)), found: typeof tries = [];
    for (let y = 0; y + B.h < A.h; y += jump) for (let x = 0, p = y * A.w; x + B.w < A.w; x += jump, p += jump) {
      let s = 0, ss = 0, sv = 0;
      for (let i = 0; i < m; i++) { const v = D[p + off[i]]; s += v; ss += v * v; sv += v * val[i]; }
      const va = ss - (s * s) / m; if (va < 0.15 * vb) continue;
      const z = sv / Math.sqrt(va * vb);
      if (z > 0.45) found.push({ s: size, x, y, z, w: B.w, h: B.h });
    }
    found.sort((p, q) => q.z - p.z);
    const kept: typeof tries = [];
    for (const f of found) { if (kept.length >= 6) break; if (kept.every((k) => Math.hypot(k.x - f.x, k.y - f.y) > size / 6)) kept.push(f); }
    tries.push(...kept);
  }
  tries.sort((p, q) => q.z - p.z);
  let best: { h: H; like: number } | null = null, second = 0;
  const middle = (h: H) => applyH(h, { x: b.w / b.k / 2, y: b.h / b.k / 2 }), half = shrink(a, Math.max(a.w, a.h) / 2);
  for (const t of tries.slice(0, 26)) {
    const k = (t.w / A.k) / (b.w / b.k), h0: H = [k, 0, t.x / A.k, 0, k, t.y / A.k, 0, 0, 1];
    const per = k * half.k, B = shrink(b, Math.max(40, (Math.max(b.w, b.h) / b.k) * per)), h = pull(half, B, h0, 18), like = alike(half, B, h);
    const same = best && Math.hypot(middle(h).x - middle(best.h).x, middle(h).y - middle(best.h).y) < 0.02 * Math.max(a.w, a.h) / a.k;
    if (!best || like > best.like) { if (best && !same) second = Math.max(second, best.like); best = { h, like }; } else if (!same) second = Math.max(second, like);
    if (best.like > 0.93) break;
  }
  if (!best) return null;
  const h = settleOn(a, b, best.h), like = alike(a, b, h);
  return like > 0.8 && like > second + 0.12 ? { h, like } : null;
}
