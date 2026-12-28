import { applyH, H, homography, homographyLsq, invertH, isConvexQuad, warp } from './homography';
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
 * That transform is what both "remove glare with a second photo" and "join
 * several close-ups into one map" are built on.
 */

type Gray = { w: number; h: number; d: Float32Array };
type Feature = { x: number; y: number; desc: Uint32Array };

const MATCH_EDGE = 720;

function toGray(r: Raster, w: number, h: number): Gray {
  // Area-average downscale.
  const d = new Float32Array(w * h), n = new Uint16Array(w * h);
  for (let y = 0; y < r.h; y++) {
    const gy = Math.min(h - 1, Math.floor((y * h) / r.h));
    for (let x = 0; x < r.w; x++) {
      const i = (y * r.w + x) * 4, g = gy * w + Math.min(w - 1, Math.floor((x * w) / r.w));
      d[g] += 0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2];
      n[g]++;
    }
  }
  for (let i = 0; i < d.length; i++) d[i] /= Math.max(1, n[i]);
  return { w, h, d };
}

function boxBlur(g: Gray, rad: number): Gray {
  const { w, h } = g, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -rad; x <= rad; x++) acc += g.d[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / (2 * rad + 1);
      acc += g.d[y * w + Math.min(w - 1, x + rad + 1)] - g.d[y * w + Math.max(0, x - rad)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -rad; y <= rad; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * rad + 1);
      acc += tmp[Math.min(h - 1, y + rad + 1) * w + x] - tmp[Math.max(0, y - rad) * w + x];
    }
  }
  return { w, h, d: out };
}

// 256 fixed comparison pairs inside a 25 x 25 patch (the same every run, so fingerprints are comparable).
const PAIRS = (() => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 24 - 12;
  return Array.from({ length: 256 }, () => [rnd(), rnd(), rnd(), rnd()]);
})();
const BORDER = 20;

function features(g0: Gray, max: number): Feature[] {
  const out: Feature[] = [];
  // Three sizes of the picture, so a feature can be recognised when the other photo was taken nearer or further.
  for (const level of [1, 0.72, 0.52]) {
    const w = Math.round(g0.w * level), h = Math.round(g0.h * level);
    if (Math.min(w, h) < 3 * BORDER) continue;
    const g = level === 1 ? g0 : toGray({ w: g0.w, h: g0.h, data: grayToRgba(g0) }, w, h);
    const sm = boxBlur(g, 2);
    // Harris corner strength.
    const ixx = new Float32Array(w * h), iyy = new Float32Array(w * h), ixy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x, dx = sm.d[p + 1] - sm.d[p - 1], dy = sm.d[p + w] - sm.d[p - w];
      ixx[p] = dx * dx; iyy[p] = dy * dy; ixy[p] = dx * dy;
    }
    const A = boxBlur({ w, h, d: ixx }, 3).d, B = boxBlur({ w, h, d: iyy }, 3).d, C = boxBlur({ w, h, d: ixy }, 3).d;
    // Strongest corner in each 8 x 8 cell.
    const cand: { x: number; y: number; r: number }[] = [];
    for (let cy = BORDER; cy < h - BORDER; cy += 8) for (let cx = BORDER; cx < w - BORDER; cx += 8) {
      let best = 0, bx = 0, by = 0;
      for (let y = cy; y < Math.min(h - BORDER, cy + 8); y++) for (let x = cx; x < Math.min(w - BORDER, cx + 8); x++) {
        const p = y * w + x, det = A[p] * B[p] - C[p] * C[p], tr = A[p] + B[p];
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
        const [x1, y1, x2, y2] = PAIRS[i];
        const a = sm.d[Math.round(c.y + sn * x1 + cs * y1) * w + Math.round(c.x + cs * x1 - sn * y1)];
        const b = sm.d[Math.round(c.y + sn * x2 + cs * y2) * w + Math.round(c.x + cs * x2 - sn * y2)];
        if (a < b) desc[i >> 5] |= 1 << (i & 31);
      }
      out.push({ x: (c.x + 0.5) / level, y: (c.y + 0.5) / level, desc });
    }
  }
  return out;
}

function grayToRgba(g: Gray): Uint8ClampedArray {
  const o = new Uint8ClampedArray(g.w * g.h * 4);
  for (let i = 0; i < g.d.length; i++) { o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = g.d[i]; o[i * 4 + 3] = 255; }
  return o;
}

function bits(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
export type Registration = {
  /** Carries a pixel of the second photo onto the first. */
  h: H;
  /** How many feature pairs agree with it. Under about 15 is not to be trusted. */
  inliers: number;
  /** Share of photo `a` that the agreeing points are spread over, 0..1. */
  spread: number;
};

/**
 * Is this a real match? Signs in one series share their legend, icons and logo, so two different
 * maps can agree on a couple of dozen points; but those sit together in one corner, where a true
 * match agrees all over. So points count for more the wider they are spread. (Limit set from 41
 * web photos of NParks signs against the 38 official maps, December 2026.)
 */
export const trusted = (r: Registration | null): r is Registration => !!r && r.inliers >= 15 && r.inliers * r.spread >= 4;

/** A picture reduced to its distinctive points. Small, and quick to compare with many others. */
export type Fingerprint = { features: Feature[]; k: number; w: number; h: number };

export function fingerprint(r: Raster, max = 900, edge = MATCH_EDGE): Fingerprint {
  const k = Math.min(1, edge / Math.max(r.w, r.h));
  const w = Math.round(r.w * k), h = Math.round(r.h * k);
  return { features: features(toGray(r, w, h), max), k, w, h };
}

/** Finds how photo `b` sits on photo `a`. Null when they do not show enough of the same thing. */
export function register(a: Raster, b: Raster): Registration | null {
  const A = fingerprint(a), first = registerPrints(A, fingerprint(b));
  if (trusted(first)) return first;
  // Taken from further away, the board is small in `b`: look at that photo more closely. More points then come from
  // the wall around it too, so more are kept.
  const again = registerPrints(A, fingerprint(b, 2600, MATCH_EDGE * 2));
  return trusted(again) || !first ? again : first;
}

/** As `register`, from fingerprints taken earlier. */
export function registerPrints(A: Fingerprint, B: Fingerprint): Registration | null {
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
  for (let i = 0; i < nb; i++) {
    for (let k = 0; k < na; k++) {
      const p = i * 8, q = k * 8, need = Math.max(B1.d2[i], A1.d2[k]);
      let d = bits(db[p] ^ da[q]) + bits(db[p + 1] ^ da[q + 1]) + bits(db[p + 2] ^ da[q + 2]);
      if (d >= need) continue;
      d += bits(db[p + 3] ^ da[q + 3]) + bits(db[p + 4] ^ da[q + 4]) + bits(db[p + 5] ^ da[q + 5]) + bits(db[p + 6] ^ da[q + 6]) + bits(db[p + 7] ^ da[q + 7]);
      if (d < B1.d1[i]) { B1.d2[i] = B1.d1[i]; B1.d1[i] = d; B1.at[i] = k; } else if (d < B1.d2[i]) B1.d2[i] = d;
      if (d < A1.d1[k]) { A1.d2[k] = A1.d1[k]; A1.d1[k] = d; A1.at[k] = i; } else if (d < A1.d2[k]) A1.d2[k] = d;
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
  let agreed: { p: Px; q: Px }[] = [];
  for (let it = 0; it < 1500; it++) {
    const pick = new Set<number>();
    while (pick.size < 4) pick.add(rnd(pairs.length));
    const four = [...pick].map((i) => pairs[i]);
    const h = homography(four.map((k) => k.p), four.map((k) => k.q));
    if (!h) continue;
    const ok = agree(h);
    if (ok.length > agreed.length) agreed = ok;
  }
  if (agreed.length < 12) return null;
  // Refit on everything that agreed (in units of ~1 for a well-behaved solve), twice.
  const S = 360;
  let h: H | null = null;
  for (let round = 0; round < 2; round++) {
    const hn = homographyLsq(agreed.map((k) => ({ x: k.p.x / S, y: k.p.y / S })), agreed.map((k) => ({ x: k.q.x / S, y: k.q.y / S })));
    if (!hn) break;
    h = [hn[0], hn[1], hn[2] * S, hn[3], hn[4], hn[5] * S, hn[6] / S, hn[7] / S, 1];
    agreed = agree(h);
    if (agreed.length < 12) return null;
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
  return { h: full, inliers: agreed.length, spread: cells.size / 64 };
}

/**
 * Removes glare using a second photo taken from a different angle.
 *
 * Glass adds reflected light on top of the print, and the reflection sits
 * somewhere else in each photo. So wherever the two (lined-up, brightness-
 * matched) photos disagree, the darker one is nearer the truth.
 */
export function removeGlare(a: Raster, b: Raster, reg: Registration): Raster {
  const bw = warp(b, invertH(reg.h), a.w, a.h, false);
  // Match overall brightness per channel on the area both photos cover.
  const gain = [1, 1, 1];
  for (let c = 0; c < 3; c++) {
    let sa = 0, sb = 0;
    for (let i = 0; i < a.data.length; i += 16) if (bw.data[i + 3]) { sa += a.data[i + c]; sb += bw.data[i + c]; }
    gain[c] = sb > 0 ? sa / sb : 1;
  }
  const out = new Uint8ClampedArray(a.data);
  for (let i = 0; i < out.length; i += 4) {
    if (!bw.data[i + 3]) continue;
    const r = bw.data[i] * gain[0], g = bw.data[i + 1] * gain[1], bl = bw.data[i + 2] * gain[2];
    const ya = 0.299 * a.data[i] + 0.587 * a.data[i + 1] + 0.114 * a.data[i + 2], yb = 0.299 * r + 0.587 * g + 0.114 * bl;
    // Blend smoothly from "average" (they agree) to "darker one" (they clearly differ).
    const t = Math.min(1, Math.abs(ya - yb) / 30);
    const pickB = yb < ya ? 1 : 0;
    const wb = 0.5 * (1 - t) + pickB * t;
    out[i] = a.data[i] * (1 - wb) + r * wb;
    out[i + 1] = a.data[i + 1] * (1 - wb) + g * wb;
    out[i + 2] = a.data[i + 2] * (1 - wb) + bl * wb;
  }
  return { w: a.w, h: a.h, data: out };
}

/**
 * Joins photo `b` onto photo `a`, growing the picture to hold both. Where
 * they overlap `a` is kept. `maxEdge` caps the result's longer side.
 */
export function stitch(a: Raster, b: Raster, reg: Registration, maxEdge = 2400): Raster {
  const corners = [{ x: 0, y: 0 }, { x: b.w, y: 0 }, { x: b.w, y: b.h }, { x: 0, y: b.h }].map((p) => applyH(reg.h, p));
  const x0 = Math.floor(Math.min(0, ...corners.map((p) => p.x))), y0 = Math.floor(Math.min(0, ...corners.map((p) => p.y)));
  const x1 = Math.ceil(Math.max(a.w, ...corners.map((p) => p.x))), y1 = Math.ceil(Math.max(a.h, ...corners.map((p) => p.y)));
  const k = Math.min(1, maxEdge / Math.max(x1 - x0, y1 - y0));
  const w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k);
  // Output pixel -> a's frame: p / k + (x0, y0).
  const toA: H = [1 / k, 0, x0, 0, 1 / k, y0, 0, 0, 1];
  const inv = invertH(reg.h);
  const mul = (m: H, n: H): H => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => m[r * 3] * n[c] + m[r * 3 + 1] * n[3 + c] + m[r * 3 + 2] * n[6 + c]));
  const fromA = warp(a, toA, w, h, false), fromB = warp(b, mul(inv, toA), w, h, false);
  // Match b's brightness to a's where they overlap, so the join does not show as a step.
  const gain = [1, 1, 1];
  for (let c = 0; c < 3; c++) {
    let sa = 0, sb = 0;
    for (let i = 0; i < fromA.data.length; i += 16) if (fromA.data[i + 3] && fromB.data[i + 3]) { sa += fromA.data[i + c]; sb += fromB.data[i + c]; }
    gain[c] = sb > 0 ? Math.min(2, Math.max(0.5, sa / sb)) : 1;
  }
  const out = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let i = 0; i < out.length; i += 4) {
    if (fromA.data[i + 3]) { out[i] = fromA.data[i]; out[i + 1] = fromA.data[i + 1]; out[i + 2] = fromA.data[i + 2]; }
    else if (fromB.data[i + 3]) { out[i] = fromB.data[i] * gain[0]; out[i + 1] = fromB.data[i + 1] * gain[1]; out[i + 2] = fromB.data[i + 2] * gain[2]; }
  }
  return { w, h, data: out };
}
