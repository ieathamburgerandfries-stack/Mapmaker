import { fitGeoRef, geoToPx, GeoRef, pxToGeo } from './georef';
import type { LatLng, MapDoc } from './types';

/**
 * Maps of the same place at different levels of detail. A district's overview sign and a
 * single park's sign need no linking by hand: once both are placed on the world, it is plain
 * from where they lie which one is inside the other.
 */
export type Neighbour = {
  map: MapDoc;
  ref: GeoRef;
  /** Corner to corner on the ground, in metres. */
  size: number;
  /** The picture's four corners in the world. */
  ring: LatLng[];
};

export const refOf = (m: MapDoc) => fitGeoRef(m.controlPoints, { north: m.north, metersPerPx: m.metersPerPx });

export function placed(m: MapDoc): Neighbour | null {
  const ref = refOf(m);
  if (!ref) return null;
  const ring = [{ x: 0, y: 0 }, { x: m.width, y: 0 }, { x: m.width, y: m.height }, { x: 0, y: m.height }].map((p) => pxToGeo(ref, p));
  return { map: m, ref, size: ref.metersPerPx * Math.hypot(m.width, m.height), ring };
}

/** Is this place on the map's picture? */
export function covers(n: Neighbour, g: LatLng): boolean {
  const p = geoToPx(n.ref, g);
  return p.x >= 0 && p.y >= 0 && p.x <= n.map.width && p.y <= n.map.height;
}

const middle = (n: Neighbour) => pxToGeo(n.ref, { x: n.map.width / 2, y: n.map.height / 2 });

/** Less than this fraction of the other's size counts as a closer look, rather than the same map again. */
const CLOSER = 0.7;

/**
 * The maps that show part of this one more closely (smallest first), and those that show it in
 * its wider surroundings (the next step out first).
 */
export function levels(map: MapDoc, all: MapDoc[]): { closer: Neighbour[]; wider: Neighbour[] } {
  const me = placed(map);
  if (!me) return { closer: [], wider: [] };
  const others = all.filter((m) => m.id !== map.id).map(placed).filter((n): n is Neighbour => !!n).sort((a, b) => a.size - b.size);
  return {
    closer: others.filter((n) => n.size < CLOSER * me.size && covers(me, middle(n))),
    wider: others.filter((n) => me.size < CLOSER * n.size && covers(n, middle(me))),
  };
}
