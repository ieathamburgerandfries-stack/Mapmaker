import { blur } from './clean';
import { applyH, H, homographyLsq, invertH, isConvexQuad } from './homography';
import type { Raster } from './raster';
import type { Px } from './types';

/**
 * Lining up two photos of the same map, automatically.
 *
 * Distinctive corners are found in each photo, each is described by a compact
 * fingerprint of its surroundings that survives rotation and moderate changes
 * of scale and lighting (the ORB recipe: oriented corners + binary
 * brightness comparisons), fingerprints are paired up, and the projective
 * transform that most pairs agree on is kept (RANSAC).
 *
 * That transform is what taking out reflections with more photos and joining
 * close-ups are built on (see join.ts).
 */

type Gray = { w: number; h: number; d: Float32Array };
export type Feature = { x: number; y: number; desc: Uint32Array };

const MATCH_EDGE = 720;

/** Which cell of a smaller row each position falls in. */
const cellsOf = (from: number, to: number) => Int32Array.from({ length: from }, (_, i) => Math.min(to - 1, Math.floor((i * to) / from)));

function toGray(r: Raster, w: number, h: number): Gray {
  // Area-average downscale.
  const d = new Float32Array(w * h), n = new Uint16Array(w * h), s = r.data, rw = r.w, rh = r.h, X = cellsOf(rw, w), Y = cellsOf(rh, h);
  for (let y = 0, i = 0; y < rh; y++) {
    const row = Y[y] * w;
    for (let x = 0; x < rw; x++, i += 4) { const g = row + X[x]; d[g] += 0.299 * s[i] + 0.587 * s[i + 1] + 0.114 * s[i + 2]; n[g]++; }
  }
  for (let i = 0; i < d.length; i++) d[i] /= n[i] || 1;
  return { w, h, d };
}
function smaller(g: Gray, w: number, h: number): Gray {
  const d = new Float32Array(w * h), n = new Uint16Array(w * h), X = cellsOf(g.w, w), Y = cellsOf(g.h, h);
  for (let y = 0, i = 0; y < g.h; y++) { const row = Y[y] * w; for (let x = 0; x < g.w; x++, i++) { const k = row + X[x]; d[k] += g.d[i]; n[k]++; } }
  for (let i = 0; i < d.length; i++) d[i] /= n[i] || 1;
  return { w, h, d };
}

/** Mean over a square, the edge pixels standing in for those beyond the edge. Written row by row and without calls in the loops: this runs on every pixel many times. */
function boxBlur(g: Gray, rad: number): Gray {
  const { w, h, d } = g, tmp = new Float32Array(w * h), out = new Float32Array(w * h), inv = 1 / (2 * rad + 1);
  for (let y = 0, row = 0; y < h; y++, row += w) {
    const a = d[row], z = d[row + w - 1], end = row + w;
    let acc = a * (rad + 1);
    for (let x = 0; x < rad; x++) acc += x < w ? d[row + x] : z;
    for (let p = row, lead = row + rad, trail = row - rad - 1; p < end; p++, lead++, trail++) { acc += (lead < end ? d[lead] : z) - (trail >= row ? d[trail] : a); tmp[p] = acc * inv; }
  }
  const sum = new Float64Array(w), last = (h - 1) * w;
  for (let x = 0; x < w; x++) sum[x] = tmp[x] * (rad + 1);
  for (let y = 0; y < rad; y++) { const r = y < h ? y * w : last; for (let x = 0; x < w; x++) sum[x] += tmp[r + x]; }
  for (let y = 0, p = 0; y < h; y++) {
    const lead = y + rad < h ? (y + rad) * w : last, trail = y - rad - 1 >= 0 ? (y - rad - 1) * w : 0;
    for (let x = 0; x < w; x++, p++) { const v = sum[x] + tmp[lead + x] - tmp[trail + x]; sum[x] = v; out[p] = v * inv; }
  }
  return { w, h, d: out };
}

// 256 fixed comparison pairs inside a 25 x 25 patch (the same every run, so fingerprints are comparable).
const PAIRS = (() => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 24 - 12;
  return Float64Array.from({ length: 1024 }, rnd);
})();
const BORDER = 20;

function features(g0: Gray, max: number): Feature[] {
  const out: Feature[] = [];
  // Three sizes of the picture, so a feature can be recognised when the other photo was taken nearer or further.
  for (const level of [1, 0.72, 0.52]) {
    const w = Math.round(g0.w * level), h = Math.round(g0.h * level);
    if (Math.min(w, h) < 3 * BORDER) continue;
    const g = level === 1 ? g0 : smaller(g0, w, h);
    const sm = boxBlur(g, 2);
    // Harris corner strength.
    const ixx = new Float32Array(w * h), iyy = new Float32Array(w * h), ixy = new Float32Array(w * h);
    const S = sm.d;
    for (let y = 1; y < h - 1; y++) for (let p = y * w + 1, end = p + w - 2; p < end; p++) {
      const dx = S[p + 1] - S[p - 1], dy = S[p + w] - S[p - w];
      ixx[p] = dx * dx; iyy[p] = dy * dy; ixy[p] = dx * dy;
    }
    const A = boxBlur({ w, h, d: ixx }, 3).d, B = boxBlur({ w, h, d: iyy }, 3).d, C = boxBlur({ w, h, d: ixy }, 3).d;
    // Strongest corner in each 8 x 8 cell.
    const cand: { x: number; y: number; r: number }[] = [];
    for (let cy = BORDER; cy < h - BORDER; cy += 8) for (let cx = BORDER; cx < w - BORDER; cx += 8) {
      let best = 0, bx = 0, by = 0;
      const y1 = Math.min(h - BORDER, cy + 8), x1 = Math.min(w - BORDER, cx + 8);
      for (let y = cy; y < y1; y++) for (let x = cx, p = y * w + cx; x < x1; x++, p++) {
        const det = A[p] * B[p] - C[p] * C[p], tr = A[p] + B[p];
        const r = det - 0.05 * tr * tr;
        if (r > best) { best = r; bx = x; by = y; }
      }
      if (best > 0) cand.push({ x: bx, y: by, r: best });
    }
    cand.sort((p, q) => q.r - p.r);
    const floor = (cand[0]?.r ?? 0) * 0.002;
    for (const c of cand.slice(0, Math.round(max * level)).filter((k) => k.r > floor)) {
      // Orientation: which way the patch's brightness leans.
      let m10 = 0, m01 = 0;
      for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
        if (dx * dx + dy * dy > 81) continue;
        const v = sm.d[(c.y + dy) * w + c.x + dx];
        m10 += dx * v; m01 += dy * v;
      }
      const ang = Math.atan2(m01, m10), cs = Math.cos(ang), sn = Math.sin(ang);
      const desc = new Uint32Array(8);
      for (let i = 0; i < 256; i++) {
        const x1 = PAIRS[i * 4], y1 = PAIRS[i * 4 + 1], x2 = PAIRS[i * 4 + 2], y2 = PAIRS[i * 4 + 3];
        const a = sm.d[Math.round(c.y + sn * x1 + cs * y1) * w + Math.round(c.x + cs * x1 - sn * y1)];
        const b = sm.d[Math.round(c.y + sn * x2 + cs * y2) * w + Math.round(c.x + cs * x2 - sn * y2)];
        if (a < b) desc[i >> 5] |= 1 << (i & 31);
      }
      out.push({ x: (c.x + 0.5) / level, y: (c.y + 0.5) / level, desc });
    }
  }
  return out;
}

/** How many bits are set, for every 16-bit number. Looked up, since the phone's JavaScript has no quicker way to count them. */
const SET = (() => { const t = new Uint8Array(65536); for (let i = 1; i < 65536; i++) t[i] = t[i >> 1] + (i & 1); return t; })();
export type Registration = {
  /** Carries a pixel of the second photo onto the first. */
  h: H;
  /** How many feature pairs agree with it. See `sureness`. */
  inliers: number;
  /** How many pairs there were in all. */
  pairs: number;
  /** Share of photo `a` that the agreeing points are spread over, 0..1. */
  spread: number;
  /** The same for photo `b`. */
  across: number;
};

/** A picture reduced to its distinctive points. Small, and quick to compare with many others. */
export type Fingerprint = { features: Feature[]; k: number; w: number; h: number };

export function fingerprint(r: Raster, max = 900, edge = MATCH_EDGE): Fingerprint {
  const k = Math.min(1, edge / Math.max(r.w, r.h));
  const w = Math.round(r.w * k), h = Math.round(r.h * k);
  return { features: features(toGray(r, w, h), max), k, w, h };
}

/**
 * How photo `b` sits on photo `a`, both known to be of the same board, however much nearer or further one was taken.
 *
 * A close-up shows the print several times larger, and fingerprints only bear a factor of two. So both are compared at
 * several sizes, and the pairing that is least likely to be chance wins.
 */
export function registerAny(A: Fingerprint[], B: Fingerprint[]): Registration | null {
  let best: Registration | null = null;
  for (const b of B) for (const a of A) {
    const r = registerPrints(a, b);
    if (r && (!best || sureness(r) > sureness(best))) best = r;
    if (best && sureness(best) > 1.5 && best.inliers >= 60 && Math.max(best.spread, best.across) > 0.4) return best; // beyond doubt, and held in place all over: no need to look closer
  }
  return best;
}
/** Fingerprints of one photo at several sizes, coarse first. */
export function prints(r: Raster, edges = [720, 1440, 2880]): Fingerprint[] {
  const own = Math.max(r.w, r.h);
  return edges.filter((e, i) => !i || edges[i - 1] < own).map((e) => fingerprint(r, Math.round(900 * (e / 720) ** 1.2), e));
}
/** A photo's brightness on a copy, for `alike`. */
export type Shade = { v: Float32Array; w: number; h: number; k: number };
export function shadeOf(r: Raster, edge: number): Shade {
  const k = Math.min(1, edge / Math.max(r.w, r.h)), w = Math.round(r.w * k), h = Math.round(r.h * k);
  return { v: toGray(r, w, h).d, w, h, k };
}
/** How alike two photos are where `h` lays b on a (both in their own full-size pixels): 1 the same print, about 0 unrelated. Light and shade do not count, only detail. */
export function alike(a: Shade, b: Shade, h: H): number {
  const q = [[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]].map(([x, y]) => applyH(h, { x: x / b.k, y: y / b.k })), xs = q.map((p) => p.x * a.k), ys = q.map((p) => p.y * a.k);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), w = Math.min(a.w, Math.ceil(Math.max(...xs))) - x0, t = Math.min(a.h, Math.ceil(Math.max(...ys))) - y0;
  if (w < 24 || t < 24 || w * t > 3e6) return 0;
  const inv = invertH(h), A = new Float32Array(w * t), B = new Float32Array(w * t), has = new Float32Array(w * t), n = Math.max(1, Math.round(Math.sqrt((b.w * b.h) / Math.max(1, w * t)))); let seen = 0;
  for (let y = 0, p = 0; y < t; y++) for (let x = 0; x < w; x++, p++) {
    const s = applyH(inv, { x: (x + x0 + 0.5) / a.k, y: (y + y0 + 0.5) / a.k }), X = Math.floor(s.x * b.k - n / 2), Y = Math.floor(s.y * b.k - n / 2);
    if (X < 0 || Y < 0 || X + n > b.w || Y + n > b.h) continue;
    let m = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) m += b.v[(Y + j) * b.w + X + i];
    A[p] = a.v[(y + y0) * a.w + x + x0]; B[p] = m / (n * n); has[p] = 1; seen++;
  }
  if (seen < 400) return 0;
  // Detail: the difference between a light and a heavy smoothing.
  const detail = (v: Float32Array) => { const f = blur(v, w, t, 1), g = blur(v, w, t, Math.max(4, Math.round(Math.min(w, t) / 14))), hf = blur(has, w, t, 1), hg = blur(has, w, t, Math.max(4, Math.round(Math.min(w, t) / 14))); return f.map((x, p) => (has[p] && hf[p] > 0.99 ? x / hf[p] - g[p] / hg[p] : 0)); };
  const P = detail(A), Q = detail(B); let pq = 0, pp = 0, qq = 0;
  for (let p = 0; p < P.length; p++) { pq += P[p] * Q[p]; pp += P[p] * P[p]; qq += Q[p] * Q[p]; }
  return pp && qq ? pq / Math.sqrt(pp * qq) : 0;
}

/**
 * Looks for a photo that shows only a small part of the board, many times larger. It is shrunk to sizes at which its print
 * comes near the board's, and held against the board piece by piece: a few dozen features then compete with their
 * neighbours only, not with the whole map's. What comes out is checked on the pictures themselves.
 */
export function registerPart(board: Fingerprint, A: Shade, small: Fingerprint[], B: Shade): Registration | null {
  let best: (Registration & { like: number }) | null = null;
  const side = Math.max(board.w, board.h);
  for (const b of small) for (const share of [0.42, 0.24]) {
    const size = share * side, step = size / 2;
    for (let y = 0; y + step * 0.6 < board.h; y += step) for (let x = 0; x + step * 0.6 < board.w; x += step) {
      const features = board.features.filter((f) => f.x >= x && f.x < x + size && f.y >= y && f.y < y + size);
      if (features.length < 12) continue;
      const r = registerPrints({ ...board, features }, b, 7);
      if (!r || (best && r.inliers <= best.inliers * 0.8)) continue;
      const like = alike(A, B, r.h);
      if (like > 0.5 && (!best || like * Math.sqrt(r.inliers) > best.like * Math.sqrt(best.inliers))) best = { ...r, like };
      if (best && best.like > 0.7 && best.inliers > 30) return best;
    }
  }
  return best;
}
/** Over 1: more pairs agree than chance would have it. (The rule of Brown and Lowe, 2007, with a margin.) */
export const sureness = (r: Registration): number => r.inliers / (10 + 0.3 * r.pairs);

/** The transform through four pairs (x, y, u, v in a row in `P`). Same as `homography`, but without making an object per number: it runs thousands of times. */
function fromFour(P: Float64Array, four: number[], M: Float64Array): H | null {
  // Eight equations in eight unknowns, nine numbers a row.
  for (let i = 0; i < 4; i++) {
    const k = four[i] * 4, x = P[k], y = P[k + 1], u = P[k + 2], v = P[k + 3], a = i * 18, b = a + 9;
    M[a] = x; M[a + 1] = y; M[a + 2] = 1; M[a + 3] = M[a + 4] = M[a + 5] = 0; M[a + 6] = -u * x; M[a + 7] = -u * y; M[a + 8] = u;
    M[b] = M[b + 1] = M[b + 2] = 0; M[b + 3] = x; M[b + 4] = y; M[b + 5] = 1; M[b + 6] = -v * x; M[b + 7] = -v * y; M[b + 8] = v;
  }
  for (let c = 0; c < 8; c++) {
    let top = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(M[r * 9 + c]) > Math.abs(M[top * 9 + c])) top = r;
    const lead = M[top * 9 + c];
    if (Math.abs(lead) < 1e-9) return null;
    if (top !== c) for (let j = c; j < 9; j++) { const t = M[c * 9 + j]; M[c * 9 + j] = M[top * 9 + j]; M[top * 9 + j] = t; }
    for (let r = c + 1; r < 8; r++) {
      const f = M[r * 9 + c] / lead;
      if (f) for (let j = c; j < 9; j++) M[r * 9 + j] -= f * M[c * 9 + j];
    }
  }
  const h = new Array(9).fill(1);
  for (let r = 7; r >= 0; r--) { let t = M[r * 9 + 8]; for (let j = r + 1; j < 8; j++) t -= M[r * 9 + j] * h[j]; h[r] = t / M[r * 9 + r]; }
  return h;
}

/** As `register`, from fingerprints taken earlier. */
/** `least`: how many pairs must agree. Fewer than 12 only if the answer is checked some other way. */
export function registerPrints(A: Fingerprint, B: Fingerprint, least = 12): Registration | null {
  const fa = A.features, fb = B.features, ka = A.k, kb = B.k, wa = A.w, ha = A.h;
  if (fa.length < 8 || fb.length < 8) return null;

  // Each feature of b -> its closest in a, kept only if clearly better than the runner-up and
  // mutual. Both directions come out of one pass over the distances. A distance is only counted
  // in full when it could still matter, which skips most of the work.
  const na = fa.length, nb = fb.length;
  const best = (n: number) => ({ d1: new Uint16Array(n).fill(999), d2: new Uint16Array(n).fill(999), at: new Int32Array(n).fill(-1) });
  const A1 = best(na), B1 = best(nb);
  const flat = (f: Feature[]) => { const o = new Int32Array(f.length * 8); f.forEach((x, i) => o.set(x.desc, i * 8)); return o; };
  const da = flat(fa), db = flat(fb);
  const T = SET, bd1 = B1.d1, bd2 = B1.d2, bat = B1.at, ad1 = A1.d1, ad2 = A1.d2, aat = A1.at;
  for (let i = 0; i < nb; i++) {
    const p = i * 8, b0 = db[p], b1 = db[p + 1], b2 = db[p + 2];
    for (let k = 0, q = 0; k < na; k++, q += 8) {
      let v = b0 ^ da[q], d = T[v & 65535] + T[v >>> 16];
      v = b1 ^ da[q + 1]; d += T[v & 65535] + T[v >>> 16];
      // Two unrelated fingerprints differ in about half their bits, and only distances under 80 are ever used, so most stop here.
      if (d > 40) continue;
      v = b2 ^ da[q + 2]; d += T[v & 65535] + T[v >>> 16];
      if (d >= bd2[i] && d >= ad2[k]) continue;
      for (let z = 3; z < 8; z++) { v = db[p + z] ^ da[q + z]; d += T[v & 65535] + T[v >>> 16]; }
      if (d < bd1[i]) { bd2[i] = bd1[i]; bd1[i] = d; bat[i] = k; } else if (d < bd2[i]) bd2[i] = d;
      if (d < ad1[k]) { ad2[k] = ad1[k]; ad1[k] = d; aat[k] = i; } else if (d < ad2[k]) ad2[k] = d;
    }
  }
  const good = (m: typeof A1, i: number) => (m.d1[i] < 80 && m.d1[i] < 0.85 * m.d2[i] ? m.at[i] : -1);
  const ba = fb.map((_f, i) => good(B1, i)), ab = fa.map((_f, i) => good(A1, i));
  const pairs: { p: Px; q: Px }[] = [];
  ba.forEach((j, i) => { if (j >= 0 && ab[j] === i) pairs.push({ p: fb[i], q: fa[j] }); });
  if (pairs.length < 8) return null;

  // RANSAC: the transform most pairs agree on.
  let seed = 99;
  const rnd = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000) * n);
  const tol = 3.5;
  const agree = (h: H) => pairs.filter(({ p, q }) => { const m = applyH(h, p); return Math.hypot(m.x - q.x, m.y - q.y) < tol; });
  const P = Float64Array.from(pairs.flatMap(({ p, q }) => [p.x, p.y, q.x, q.y]));
  /** How many agree; gives up once it cannot beat `least`. */
  const count = (h: H, beat: number) => {
    const [a, b, c, d, e, f, g, i] = h;
    let n = 0, left = P.length >> 2;
    for (let k = 0; k < P.length; k += 4, left--) {
      if (n + left <= beat) return 0;
      const x = P[k], y = P[k + 1], w = g * x + i * y + 1, dx = (a * x + b * y + c) / w - P[k + 2], dy = (d * x + e * y + f) / w - P[k + 3];
      if (dx * dx + dy * dy < tol * tol) n++;
    }
    return n;
  };
  let agreed: { p: Px; q: Px }[] = [];
  // Four pairs that all agree settle it. The larger the share that agrees, the sooner four such have been drawn: stop once missing
  // them so far would be a one in a million chance.
  let tries = 1500;
  const M = new Float64Array(72);
  for (let it = 0; it < tries; it++) {
    const pick = new Set<number>();
    while (pick.size < 4) pick.add(rnd(pairs.length));
    const h = fromFour(P, [...pick], M);
    if (!h || count(h, agreed.length) <= agreed.length) continue;
    agreed = agree(h);
    tries = Math.min(tries, Math.max(150, Math.ceil(Math.log(1e-6) / Math.log(1 - (agreed.length / pairs.length) ** 4 + 1e-12))));
  }
  if (agreed.length < least) return null;
  // Refit on everything that agreed (in units of ~1 for a well-behaved solve), twice.
  const S = 360;
  let h: H | null = null;
  for (let round = 0; round < 2; round++) {
    const hn = homographyLsq(agreed.map((k) => ({ x: k.p.x / S, y: k.p.y / S })), agreed.map((k) => ({ x: k.q.x / S, y: k.q.y / S })));
    if (!hn) break;
    h = [hn[0], hn[1], hn[2] * S, hn[3], hn[4], hn[5] * S, hn[6] / S, hn[7] / S, 1];
    agreed = agree(h);
    if (agreed.length < least) return null;
  }
  if (!h) return null;
  // From matching size back to full-size pixels of each photo: a_full = Ka^-1 * h * Kb * b_full.
  const full: H = [
    (h[0] * kb) / ka, (h[1] * kb) / ka, h[2] / ka,
    (h[3] * kb) / ka, (h[4] * kb) / ka, h[5] / ka,
    h[6] * kb, h[7] * kb, 1,
  ];
  // A camera cannot turn a rectangle inside out or squeeze it to a sliver: reject such answers.
  const box = [{ x: 0, y: 0 }, { x: B.w, y: 0 }, { x: B.w, y: B.h }, { x: 0, y: B.h }].map((p) => applyH(h!, p));
  if (!isConvexQuad(box)) return null;
  // Area the agreeing points cover: count the cells of an 8 x 8 grid that hold at least one.
  const cells = new Set(agreed.map((k) => Math.floor((k.q.x / wa) * 8) + 8 * Math.floor((k.q.y / ha) * 8)));
  const there = new Set(agreed.map((k) => Math.floor((k.p.x / B.w) * 8) + 8 * Math.floor((k.p.y / B.h) * 8)));
  return { h: full, inliers: agreed.length, pairs: pairs.length, spread: cells.size / 64, across: there.size / 64 };
}
