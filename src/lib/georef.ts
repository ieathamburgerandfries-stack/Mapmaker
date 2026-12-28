import { fromLocal, haversine, offset, toLocal } from './geo';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Mapping between real-world positions and image pixels:
 *   x = a*e + b*s + tx
 *   y = c*e + d*s + ty
 * where (e, s) are metres east / south of `origin`.
 */
export type GeoRef = {
  origin: LatLng;
  a: number; b: number; c: number; d: number; tx: number; ty: number;
  /** 'similarity' = rotate + uniform scale + shift; 'affine' also allows stretch and shear. */
  model: 'similarity' | 'affine';
  /** Average real-world size of one image pixel. */
  metersPerPx: number;
  /** How far, on average, the control points land from where the fit puts them. */
  rmsMeters: number;
  /** Local correction: how far the picture is off, near each of many known spots. See withTies. */
  bend?: { at: Px[]; w: Px[]; reach: number };
};

/** Control points closer together than this (in metres) cannot give a usable fit. */
export const MIN_SPREAD_M = 5;

/**
 * Fits the image to the world from the control points (least squares).
 * Turn, scale and shift; from four pins on also stretch and skew, if the pins prove that they are there.
 * Returns null when there are fewer than 2 points or they are too close together.
 */
export type GeoHints = { north?: number; metersPerPx?: number };

export function fitGeoRef(points: ControlPoint[], hints: GeoHints = {}): GeoRef | null {
  const n = points.length;
  // One pin is enough when the map's own north arrow and scale bar have been read:
  // they give the rotation and the scale, the pin gives the position.
  if (n === 1 && hints.north !== undefined && hints.metersPerPx) {
    const k = 1 / hints.metersPerPx; // pixels per metre
    const nx = Math.cos(hints.north), ny = Math.sin(hints.north); // north on the picture
    // East is north turned a quarter-turn clockwise on screen; south is opposite north.
    const a = k * -ny, c = k * nx, b = k * -nx, d = k * -ny;
    return {
      origin: points[0].geo, a, b, c, d, tx: points[0].px.x, ty: points[0].px.y,
      model: 'similarity', metersPerPx: hints.metersPerPx, rmsMeters: 0,
    };
  }
  if (n < 2) return null;

  const origin: LatLng = {
    lat: points.reduce((t, p) => t + p.geo.lat, 0) / n,
    lng: points.reduce((t, p) => t + p.geo.lng, 0) / n,
  };
  const loc = points.map((p) => toLocal(origin, p.geo));
  const me = loc.reduce((t, p) => t + p.e, 0) / n;
  const ms = loc.reduce((t, p) => t + p.s, 0) / n;
  const mx = points.reduce((t, p) => t + p.px.x, 0) / n;
  const my = points.reduce((t, p) => t + p.px.y, 0) / n;

  let see = 0, sss = 0, ses = 0, sex = 0, ssx = 0, sey = 0, ssy = 0;
  for (let i = 0; i < n; i++) {
    const e = loc[i].e - me, s = loc[i].s - ms;
    const x = points[i].px.x - mx, y = points[i].px.y - my;
    see += e * e; sss += s * s; ses += e * s;
    sex += e * x; ssx += s * x; sey += e * y; ssy += s * y;
  }
  const spread2 = see + sss;
  if (spread2 < MIN_SPREAD_M * MIN_SPREAD_M) return null;

  // Turn, scale and shift only.
  const p0 = (sex + ssy) / spread2, q0 = (sey - ssx) / spread2;
  let a = p0, b = -q0, c = q0, d = p0;
  let model: GeoRef['model'] = 'similarity';
  // With stretch and skew as well. Any four pins can be made to look good that way: a few metres of error, or
  // pins near one line, shears the whole map while the pins themselves still seem perfect. So it must explain the pins
  // better than chance would (an F test at 1%): four pins need near-perfect agreement, many pins much less.
  const det = see * sss - ses * ses;
  if (n >= 4 && det / (spread2 * spread2) > 0.01) {
    const A = (sex * sss - ssx * ses) / det, B = (ssx * see - sex * ses) / det, C = (sey * sss - ssy * ses) / det, D = (ssy * see - sey * ses) / det;
    const miss = (a: number, b: number, c: number, d: number) => points.reduce((t, q, i) => {
      const e = loc[i].e - me, s = loc[i].s - ms;
      return t + (a * e + b * s - (q.px.x - mx)) ** 2 + (c * e + d * s - (q.px.y - my)) ** 2;
    }, 0);
    const plain = miss(a, b, c, d), bent = miss(A, B, C, D), free = 2 * n - 6;
    const needed = (free / 2) * (0.01 ** (-2 / free) - 1);
    const exact = points.every((q) => q.id.startsWith('auto')); // recorded by the app from a finished alignment
    if (A * D - B * C > 0 && (exact || (plain - bent) / 2 > needed * Math.max(bent / free, 1e-9))) { model = 'affine'; a = A; b = B; c = C; d = D; }
  }
  const scale = Math.sqrt(a * d - b * c); // pixels per metre
  if (!(scale > 0) || !isFinite(scale)) return null;

  const ref: GeoRef = {
    origin, a, b, c, d,
    tx: mx - a * me - b * ms,
    ty: my - c * me - d * ms,
    model,
    metersPerPx: 1 / scale,
    rmsMeters: 0,
  };
  let sq = 0;
  for (const p of points) sq += haversine(p.geo, pxToGeo(ref, p.px)) ** 2;
  ref.rmsMeters = Math.sqrt(sq / n);
  return ref;
}

const straightToPx = (ref: GeoRef, p: LatLng): Px => {
  const { e, s } = toLocal(ref.origin, p);
  return { x: ref.a * e + ref.b * s + ref.tx, y: ref.c * e + ref.d * s + ref.ty };
};

/** The local correction at a spot (given where the straight fit puts it). */
function bendAt(ref: GeoRef, p: Px): Px {
  const { at, w, reach } = ref.bend!, k = 1 / (2 * reach * reach);
  let x = 0, y = 0;
  for (let i = 0; i < at.length; i++) {
    const q = ((p.x - at[i].x) ** 2 + (p.y - at[i].y) ** 2) * k;
    if (q < 12) { const g = Math.exp(-q); x += g * w[i].x; y += g * w[i].y; }
  }
  return { x, y };
}

export function geoToPx(ref: GeoRef, p: LatLng): Px {
  const q = straightToPx(ref, p);
  if (!ref.bend) return q;
  const b = bendAt(ref, q);
  return { x: q.x + b.x, y: q.y + b.y };
}

export function pxToGeo(ref: GeoRef, p: Px): LatLng {
  // With a local correction there is no formula back: undo it by a few rounds of guess and check.
  let q = p;
  if (ref.bend) for (let i = 0; i < 6; i++) { const b = bendAt(ref, q); q = { x: p.x - b.x, y: p.y - b.y }; }
  const det = ref.a * ref.d - ref.b * ref.c;
  const x = q.x - ref.tx, y = q.y - ref.ty;
  return fromLocal(ref.origin, (ref.d * x - ref.b * y) / det, (ref.a * y - ref.c * x) / det);
}

/**
 * Bends the map to pass (nearly) through many known spots. One stretch-and-turn for the whole picture leaves the
 * drawing's own errors in; here what is left over at each spot is spread smoothly to its surroundings, fading out
 * away from any. `noise`: how far off a spot itself may be, in pixels, so that no one of them is followed blindly.
 */
export function withTies(ties: ControlPoint[], reach: number, noise: number): GeoRef | null {
  const ref = fitGeoRef(ties);
  if (!ref || ties.length < 6) return ref;
  const at = ties.map((t) => straightToPx(ref, t.geo)), n = at.length;
  const left = ties.map((t, i) => ({ x: t.px.x - at[i].x, y: t.px.y - at[i].y }));
  const power = Math.max(1, left.reduce((t, r) => t + r.x * r.x + r.y * r.y, 0) / (2 * n));
  // Solve (K + noise) w = left, by elimination: symmetric and well behaved.
  const M = at.map((p, i) => at.map((q, j) => Math.exp(-((p.x - q.x) ** 2 + (p.y - q.y) ** 2) / (2 * reach * reach)) + (i === j ? (noise * noise) / power : 0)));
  const X = left.map((r) => r.x), Y = left.map((r) => r.y);
  for (let c = 0; c < n; c++) for (let r = c + 1; r < n; r++) {
    const f = M[r][c] / M[c][c];
    if (!f) continue;
    for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
    X[r] -= f * X[c]; Y[r] -= f * Y[c];
  }
  for (let c = n - 1; c >= 0; c--) { for (let k = c + 1; k < n; k++) { X[c] -= M[c][k] * X[k]; Y[c] -= M[c][k] * Y[k]; } X[c] /= M[c][c]; Y[c] /= M[c][c]; }
  return { ...ref, bend: { at, w: X.map((x, i) => ({ x, y: Y[i] })), reach } };
}

/** Largest real-world distance between any two control points. */
export function controlSpread(points: ControlPoint[]): number {
  let m = 0;
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++)
      m = Math.max(m, haversine(points[i].geo, points[j].geo));
  return m;
}

/**
 * A compass bearing as a direction on the picture (radians, 0 = right, clockwise). Both points are
 * worked out from the same place: measuring from the dot as drawn would turn the arrow whenever
 * the dot had been moved onto a path.
 */
export function bearingOnPicture(ref: GeoRef, here: LatLng, bearing: number): number {
  const a = geoToPx(ref, here), b = geoToPx(ref, offset(here, bearing, 10));
  return Math.atan2(b.y - a.y, b.x - a.x);
}
