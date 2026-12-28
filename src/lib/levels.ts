import { fitGeoRef, geoToPx, GeoRef, pxToGeo, withTies } from './georef';
import type { LatLng, MapDoc, Px } from './types';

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

/** Where a map lies by its own pins or roads alone. */
const ownRef = (m: MapDoc) =>
  m.roads ? (m.roads.pins.length >= 6 ? withTies(m.roads.pins, m.roads.reach, m.roads.noise) : fitGeoRef(m.roads.pins)) : fitGeoRef(m.controlPoints, { north: m.north, metersPerPx: m.metersPerPx });

/** Picture point on floor `a` -> the spot straight above or below it on floor `b` of the same sheet. */
export function betweenFloors(a: MapDoc, b: MapDoc): ((p: Px) => Px) | null {
  const A = a.sheet?.spots, B = b.sheet?.spots;
  if (!A?.length || !B?.length || a.sheet!.id !== b.sheet!.id) return null;
  // One shared spot ties floors drawn to the same scale and the same way up; two also allow for a different scale or turn.
  let c = 1, s = 0;
  if (A.length > 1 && B.length > 1) {
    const ax = A[1].x - A[0].x, ay = A[1].y - A[0].y, bx = B[1].x - B[0].x, by = B[1].y - B[0].y, d = ax * ax + ay * ay;
    if (d > 0) { c = (ax * bx + ay * by) / d; s = (ax * by - ay * bx) / d; }
  }
  return (p) => ({ x: B[0].x + c * (p.x - A[0].x) - s * (p.y - A[0].y), y: B[0].y + s * (p.x - A[0].x) + c * (p.y - A[0].y) });
}

/** Where a map lies: by its own pins or roads, or failing those by another floor of the same sheet. */
export function refOf(m: MapDoc, all: MapDoc[] = []): GeoRef | null {
  const own = ownRef(m);
  if (own || !m.sheet) return own;
  for (const f of all) {
    if (f.id === m.id || f.sheet?.id !== m.sheet.id) continue;
    const ref = ownRef(f), to = betweenFloors(f, m);
    if (!ref || !to) continue;
    const corners = [{ x: 0, y: 0 }, { x: f.width, y: 0 }, { x: f.width, y: f.height }, { x: 0, y: f.height }];
    return fitGeoRef(corners.map((p, i) => ({ id: `auto${i}`, px: to(p), geo: pxToGeo(ref, p) })));
  }
  return null;
}

/** The floors of one sheet, top to bottom as they were marked. */
export const floorsOf = (m: MapDoc, all: MapDoc[]) => (m.sheet ? all.filter((f) => f.sheet?.id === m.sheet!.id).sort((a, b) => a.sheet!.order - b.sheet!.order) : []);

export function placed(m: MapDoc, all: MapDoc[] = []): Neighbour | null {
  const ref = refOf(m, all);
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
  const me = placed(map, all);
  if (!me) return { closer: [], wider: [] };
  const others = all.filter((m) => m.id !== map.id && !(m.sheet && m.sheet.id === map.sheet?.id)).map((m) => placed(m, all)).filter((n): n is Neighbour => !!n).sort((a, b) => a.size - b.size);
  return {
    closer: others.filter((n) => n.size < CLOSER * me.size && covers(me, middle(n))),
    wider: others.filter((n) => me.size < CLOSER * n.size && covers(n, middle(me))),
  };
}
