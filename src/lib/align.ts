import { fromLocal, toLocal } from './geo';
import { fitGeoRef, GeoHints, geoToPx, GeoRef } from './georef';
import type { Network } from './raster';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Automatic calibration: slide, turn and scale the picture's walkway network
 * over the real footpaths from OpenStreetMap until they line up.
 *
 * One pin is needed to say roughly where on Earth the map is. The search then
 * tries every rotation and a wide range of scales about that pin, keeps the
 * best few, fine-tunes each (letting the pin itself move, since GPS is a few
 * metres off), and finally allows a little stretch and skew.
 */
export type Alignment = {
  /** Four corner pins that reproduce the alignment through the normal calibration fit. */
  controlPoints: ControlPoint[];
  ref: GeoRef;
  /** Share of the picture's walkways lying on a real path, beyond what chance would give, 0..1. */
  match: number;
  /** Typical distance between the picture's walkways and the nearest real footpath, metres. */
  meanError: number;
};

type P2 = { x: number; y: number };
/** px -> metres (east, south): [m00, m01, m10, m11, tx, ty]. */
type Aff = [number, number, number, number, number, number];

/** Points spaced `step` apart along a set of polylines. */
function sample(lines: P2[][], step: number, max: number): P2[] {
  const out: P2[] = [];
  for (const l of lines)
    for (let i = 1; i < l.length; i++) {
      const a = l[i - 1], b = l[i];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  if (out.length <= max) return out;
  const every = out.length / max;
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * every)]);
}

/** Grid that answers "how far is the nearest sample point, and which one is it?" in constant time. */
class DistanceGrid {
  private w: number; private h: number; private d: Float32Array; private who: Int32Array;
  constructor(private pts: P2[], private x0: number, private y0: number, x1: number, y1: number, private cell: number) {
    const w = (this.w = Math.max(2, Math.ceil((x1 - x0) / cell) + 1));
    const h = (this.h = Math.max(2, Math.ceil((y1 - y0) / cell) + 1));
    const d = (this.d = new Float32Array(w * h).fill(1e9));
    const who = (this.who = new Int32Array(w * h).fill(-1));
    pts.forEach((p, i) => {
      const gx = Math.round((p.x - x0) / cell), gy = Math.round((p.y - y0) / cell);
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return;
      d[gy * w + gx] = 0; who[gy * w + gx] = i;
    });
    // Two sweeps spread each point's distance outwards (chamfer distance transform).
    const relax = (p: number, q: number, cost: number) => { if (d[q] + cost < d[p]) { d[p] = d[q] + cost; who[p] = who[q]; } };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (x > 0) relax(p, p - 1, 1);
      if (y > 0) { relax(p, p - w, 1); if (x > 0) relax(p, p - w - 1, 1.414); if (x < w - 1) relax(p, p - w + 1, 1.414); }
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x;
      if (x < w - 1) relax(p, p + 1, 1);
      if (y < h - 1) { relax(p, p + w, 1); if (x < w - 1) relax(p, p + w + 1, 1.414); if (x > 0) relax(p, p + w - 1, 1.414); }
    }
  }
  private at(x: number, y: number) {
    const gx = Math.round((x - this.x0) / this.cell), gy = Math.round((y - this.y0) / this.cell);
    return gx < 0 || gy < 0 || gx >= this.w || gy >= this.h ? -1 : gy * this.w + gx;
  }
  dist(x: number, y: number) { const i = this.at(x, y); return i < 0 ? 1e9 : this.d[i] * this.cell; }
  nearest(x: number, y: number): P2 | null { const i = this.at(x, y); return i < 0 || this.who[i] < 0 ? null : this.pts[this.who[i]]; }
}

export function alignToOsm(input: {
  network: Network;
  width: number;
  height: number;
  osm: LatLng[][];
  /** At least one. With two or more, the search starts from their fit and stays near it. */
  pins: ControlPoint[];
  /** North arrow and scale bar readings, if any: with one pin they also give a starting fit. */
  hints?: GeoHints;
}): Alignment | null {
  const { network, width, height, osm, pins } = input;
  if (!pins.length || !network.edges.length || !osm.length) return null;
  const diag = Math.hypot(width, height);
  const origin: LatLng = {
    lat: pins.reduce((t, p) => t + p.geo.lat, 0) / pins.length,
    lng: pins.reduce((t, p) => t + p.geo.lng, 0) / pins.length,
  };

  const pos = new Map(network.nodes.map((n) => [n.id, n]));
  const I = sample(network.edges.map((e) => [pos.get(e.a)!, pos.get(e.b)!]), diag / 300, 700);
  const start = fitGeoRef(pins, input.hints);
  // Real paths that could possibly fall inside the picture; the rest only blur the search.
  const reach = start ? diag * start.metersPerPx * 1.4 : Infinity;
  const near = osm.map((l) => l.map((g) => { const { e, s } = toLocal(origin, g); return { x: e, y: s }; }))
    .filter((l) => l.some((p) => Math.hypot(p.x, p.y) < reach));
  const O = sample(near, 4, 20000);
  if (I.length < 10 || O.length < 10) return null;

  const xs = O.map((p) => p.x), ys = O.map((p) => p.y);
  const reduce = (a: number[], f: (x: number, y: number) => number) => a.reduce((t, v) => f(t, v));
  const x0 = reduce(xs, Math.min) - 50, y0 = reduce(ys, Math.min) - 50, x1 = reduce(xs, Math.max) + 50, y1 = reduce(ys, Math.max) + 50;
  const gO = new DistanceGrid(O, x0, y0, x1, y1, Math.max(2, Math.max(x1 - x0, y1 - y0) / 1500));
  const gI = new DistanceGrid(I, 0, 0, width, height, diag / 300);
  const toM = (A: Aff, p: P2) => ({ x: A[0] * p.x + A[1] * p.y + A[4], y: A[2] * p.x + A[3] * p.y + A[5] });

  /**
   * Lower is better (0..1.5): picture paths should sit on real paths, and real paths inside the
   * picture on picture paths. Distances are measured on the picture, as a share of its size, not
   * in metres: what is being compared is shape. (In metres, shrinking the picture to a dot on top
   * of any path would score perfectly.)
   */
  const cap = diag * 0.03;
  const cost = (A: Aff, stride = 1): number => {
    const det = A[0] * A[3] - A[1] * A[2];
    if (!(det > 0)) return 1e9;
    const mPerPx = Math.sqrt(det);
    let fwd = 0, nf = 0;
    for (let i = 0; i < I.length; i += stride, nf++) { const q = toM(A, I[i]); fwd += Math.min(cap, gO.dist(q.x, q.y) / mPerPx); }
    let rev = 0, inside = 0;
    for (let i = 0; i < O.length; i += 3 * stride) {
      const u = O[i].x - A[4], v = O[i].y - A[5];
      const x = (A[3] * u - A[1] * v) / det, y = (A[0] * v - A[2] * u) / det;
      if (x < 0 || y < 0 || x > width || y > height) continue;
      inside++;
      rev += Math.min(cap, gI.dist(x, y));
    }
    return (fwd / nf + 0.5 * (inside < 10 / stride ? cap : rev / inside)) / cap;
  };

  /** Similarity about an anchor: scale m (metres per pixel), rotation r, anchor px -> anchor metres + shift. */
  const anchorPx = pins.length === 1 ? pins[0].px : { x: pins.reduce((t, p) => t + p.px.x, 0) / pins.length, y: pins.reduce((t, p) => t + p.px.y, 0) / pins.length };
  const sim = (m: number, r: number, sx: number, sy: number): Aff => {
    const c = m * Math.cos(r), s = m * Math.sin(r);
    return [c, -s, s, c, sx - (c * anchorPx.x - s * anchorPx.y), sy - (s * anchorPx.x + c * anchorPx.y)];
  };
  const anchorM = (() => {
    const l = pins.map((p) => toLocal(origin, p.geo));
    return { x: l.reduce((t, p) => t + p.e, 0) / l.length, y: l.reduce((t, p) => t + p.s, 0) / l.length };
  })();

  // Coarse search.
  type Cand = { m: number; r: number; sx: number; sy: number; c: number };
  const cands: Cand[] = [];
  if (start) {
    const m0 = start.metersPerPx;
    const r0 = Math.atan2(-start.b, start.a) * -1; // world->px rotation, inverted
    // A north arrow is read to within a few degrees; rough pins close together can be further out.
    const swing = pins.length === 1 ? 8 : 20;
    for (let dr = -swing; dr <= swing; dr += 2)
      for (let k = -6; k <= 6; k++) {
        const m = m0 * 1.05 ** k, r = r0 + (dr * Math.PI) / 180;
        cands.push({ m, r, sx: anchorM.x, sy: anchorM.y, c: cost(sim(m, r, anchorM.x, anchorM.y), 4) });
      }
  } else {
    for (let deg = 0; deg < 360; deg += 3)
      for (let m = 120 / diag; m <= 10000 / diag; m *= 1.07) {
        const r = (deg * Math.PI) / 180;
        cands.push({ m, r, sx: anchorM.x, sy: anchorM.y, c: cost(sim(m, r, anchorM.x, anchorM.y), 4) });
      }
  }
  cands.sort((a, b) => a.c - b.c);

  // Fine-tune the best few, well apart from each other, by shrinking steps on each knob in turn.
  const picked: Cand[] = [];
  for (const c of cands) {
    if (picked.length >= 6) break;
    if (picked.every((p) => Math.abs(Math.log(p.m / c.m)) > 0.15 || Math.abs(((p.r - c.r + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) > 0.2)) picked.push({ ...c });
  }
  let best: Cand | null = null;
  for (const c of picked) {
    c.c = cost(sim(c.m, c.r, c.sx, c.sy)); // the coarse pass looked at every fourth point only
    let step = { m: 0.04, r: 0.03, t: diag * 0.015 * c.m };
    for (let round = 0; round < 40 && step.r > 0.0008; round++) {
      let improved = false;
      const tries: Cand[] = [
        { ...c, m: c.m * (1 + step.m) }, { ...c, m: c.m / (1 + step.m) },
        { ...c, r: c.r + step.r }, { ...c, r: c.r - step.r },
        { ...c, sx: c.sx + step.t }, { ...c, sx: c.sx - step.t },
        { ...c, sy: c.sy + step.t }, { ...c, sy: c.sy - step.t },
      ];
      for (const t of tries) {
        t.c = cost(sim(t.m, t.r, t.sx, t.sy));
        if (t.c < c.c - 1e-6) { Object.assign(c, t); improved = true; }
      }
      if (!improved) step = { m: step.m / 2, r: step.r / 2, t: step.t / 2 };
    }
    if (!best || c.c < best.c) best = c;
  }
  if (!best) return null;
  let A = sim(best.m, best.r, best.sx, best.sy);
  let bestCost = best.c;

  // Allow some stretch and skew: pair each picture point with its nearest real point and refit.
  for (let it = 0; it < 6; it++) {
    const pairs: { p: P2; q: P2 }[] = [], lim = 0.02 * diag * Math.sqrt(A[0] * A[3] - A[1] * A[2]);
    for (const p of I) {
      const x = A[0] * p.x + A[1] * p.y + A[4], y = A[2] * p.x + A[3] * p.y + A[5];
      const q = gO.nearest(x, y);
      if (q && Math.hypot(q.x - x, q.y - y) < lim) pairs.push({ p, q });
    }
    if (pairs.length < I.length * 0.5) break;
    const n = pairs.length;
    const mx = pairs.reduce((t, k) => t + k.p.x, 0) / n, my = pairs.reduce((t, k) => t + k.p.y, 0) / n;
    const qx = pairs.reduce((t, k) => t + k.q.x, 0) / n, qy = pairs.reduce((t, k) => t + k.q.y, 0) / n;
    let sxx = 0, syy = 0, sxy = 0, xu = 0, yu = 0, xv = 0, yv = 0;
    for (const { p, q } of pairs) {
      const x = p.x - mx, y = p.y - my, u = q.x - qx, v = q.y - qy;
      sxx += x * x; syy += y * y; sxy += x * y; xu += x * u; yu += y * u; xv += x * v; yv += y * v;
    }
    const det = sxx * syy - sxy * sxy;
    if (Math.abs(det) < 1e-9) break;
    const m00 = (xu * syy - yu * sxy) / det, m01 = (yu * sxx - xu * sxy) / det;
    const m10 = (xv * syy - yv * sxy) / det, m11 = (yv * sxx - xv * sxy) / det;
    const next: Aff = [m00, m01, m10, m11, qx - m00 * mx - m01 * my, qy - m10 * mx - m11 * my];
    // Refuse a fit that squashes the picture badly: that is the fit chasing the wrong paths.
    const sA = Math.hypot(m00, m10), sB = Math.hypot(m01, m11);
    const c = cost(next);
    if (Math.max(sA, sB) / Math.min(sA, sB) > 1.5 || c >= bestCost) break;
    A = next; bestCost = c;
  }

  // How good is it? Count picture points within 1% of the picture's size (or 6 m, GPS being no
  // better than that) of a real path; then take off what the same drawing would score laid down
  // turned or shifted, which in an area dense with paths can be a lot.
  const mpp = Math.sqrt(A[0] * A[3] - A[1] * A[2]), tol = Math.max(6, 0.01 * diag * mpp);
  const hits = (B: Aff) => I.reduce((t, p) => { const q = toM(B, p); return t + (gO.dist(q.x, q.y) <= tol ? 1 : 0); }, 0) / I.length;
  const mid = { x: width / 2, y: height / 2 };
  let chance = 0;
  const TURNS = 23;
  for (let k = 1; k <= TURNS; k++) {
    const c = Math.cos((k * 2 * Math.PI) / (TURNS + 1)), s = Math.sin((k * 2 * Math.PI) / (TURNS + 1)), at = toM(A, mid);
    chance += hits([c * A[0] - s * A[2], c * A[1] - s * A[3], s * A[0] + c * A[2], s * A[1] + c * A[3],
      at.x - ((c * A[0] - s * A[2]) * mid.x + (c * A[1] - s * A[3]) * mid.y), at.y - ((s * A[0] + c * A[2]) * mid.x + (s * A[1] + c * A[3]) * mid.y)]) / TURNS;
  }
  const match = Math.max(0, (hits(A) - chance) / (1 - chance));
  const far = 5 * tol;
  const meanError = I.reduce((t, p) => { const q = toM(A, p); return t + Math.min(far, gO.dist(q.x, q.y)); }, 0) / I.length;
  const corner = (px: Px, i: number): ControlPoint => ({
    id: `auto${i}`,
    px,
    geo: fromLocal(origin, A[0] * px.x + A[1] * px.y + A[4], A[2] * px.x + A[3] * px.y + A[5]),
  });
  const controlPoints = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }].map(corner);
  const ref = fitGeoRef(controlPoints);
  return ref ? { controlPoints, ref, match, meanError } : null;
}

/**
 * Cross-checks detected paths against real ones. Once the map is calibrated,
 * every detected stretch should have a real path or road under it; those that
 * do not are probably lettering, reflections or borders that happened to share
 * the colour. Returns the indices of the edges with no real path within
 * `tolMeters` along most of their length.
 */
export function crossCheck(network: Network, ref: GeoRef, lines: LatLng[][], tolMeters = 12): number[] {
  const tol = tolMeters / ref.metersPerPx;
  const real = sample(lines.map((l) => l.map((g) => geoToPx(ref, g))), Math.max(1, tol / 3), 40000);
  if (!real.length) return [];
  const xs = real.map((p) => p.x), ys = real.map((p) => p.y);
  const lo = (a: number[]) => a.reduce((t, v) => Math.min(t, v)), hi = (a: number[]) => a.reduce((t, v) => Math.max(t, v));
  const cell = Math.max(1, tol / 3);
  // Keep the grid a sensible size even when the reference data covers far more than the picture.
  const span = Math.max(hi(xs) - lo(xs), hi(ys) - lo(ys));
  const grid = new DistanceGrid(real, lo(xs) - tol, lo(ys) - tol, hi(xs) + tol, hi(ys) + tol, Math.max(cell, span / 1500));
  const pos = new Map(network.nodes.map((n) => [n.id, n]));
  const out: number[] = [];
  network.edges.forEach((e, i) => {
    const a = pos.get(e.a), b = pos.get(e.b);
    if (!a || !b) return;
    const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / tol));
    let ok = 0;
    for (let k = 0; k <= n; k++) if (grid.dist(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n) <= tol) ok++;
    if (ok / (n + 1) < 0.5) out.push(i);
  });
  return out;
}

/**
 * Is there enough detected network to align by? Below about half the picture's diagonal in total
 * length, a short stretch of path will fit in many places, and often slightly turned.
 */
export function enoughToAlign(network: Network, width: number, height: number): boolean {
  const pos = new Map(network.nodes.map((n) => [n.id, n]));
  const total = network.edges.reduce((t, e) => { const a = pos.get(e.a), b = pos.get(e.b); return a && b ? t + Math.hypot(a.x - b.x, a.y - b.y) : t; }, 0);
  return total >= 0.5 * Math.hypot(width, height);
}
