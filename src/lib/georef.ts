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
};

/** Control points closer together than this (in metres) cannot give a usable fit. */
export const MIN_SPREAD_M = 5;

/**
 * Fits the image to the world from the control points (least squares).
 * - 2 or 3 points: similarity (4 unknowns). Stable under GPS noise.
 * - 4 or more: affine (6 unknowns), which also absorbs the uneven scaling
 *   common in illustrated park maps. Falls back to similarity when the points
 *   are nearly on one line.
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

  let a: number, b: number, c: number, d: number;
  let model: GeoRef['model'] = 'similarity';
  const det = see * sss - ses * ses;
  // det / spread2^2 is 0 for collinear points and 0.25 for an evenly spread set.
  if (n >= 4 && det / (spread2 * spread2) > 0.01) {
    model = 'affine';
    a = (sex * sss - ssx * ses) / det;
    b = (ssx * see - sex * ses) / det;
    c = (sey * sss - ssy * ses) / det;
    d = (ssy * see - sey * ses) / det;
    if (a * d - b * c <= 0) model = 'similarity'; // mirrored fit: bad points, don't trust it
  }
  if (model === 'similarity') {
    const p = (sex + ssy) / spread2;
    const q = (sey - ssx) / spread2;
    a = p; b = -q; c = q; d = p;
  }
  a = a!; b = b!; c = c!; d = d!;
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

export function geoToPx(ref: GeoRef, p: LatLng): Px {
  const { e, s } = toLocal(ref.origin, p);
  return { x: ref.a * e + ref.b * s + ref.tx, y: ref.c * e + ref.d * s + ref.ty };
}

export function pxToGeo(ref: GeoRef, p: Px): LatLng {
  const det = ref.a * ref.d - ref.b * ref.c;
  const x = p.x - ref.tx, y = p.y - ref.ty;
  return fromLocal(ref.origin, (ref.d * x - ref.b * y) / det, (ref.a * y - ref.c * x) / det);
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
