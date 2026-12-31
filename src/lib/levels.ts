import { fitGeoRef, geoToPx, GeoRef, pxToGeo, withTies } from './georef';
import { floorOrder, sameBuilding } from './library';
import { inRing } from './ring';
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
  /** The map's border in the world: the circle it is drawn in, or the picture's four corners. */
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

/** Is this another floor of the same building: cut from the same sheet, or a plan of its own under the same building's name? */
export const sameHouse = (a: MapDoc, b: MapDoc) => (!!a.sheet && a.sheet.id === b.sheet?.id) || (a.kind === 'floorplan' && b.kind === 'floorplan' && sameBuilding(a.building, b.building));

/** All floors of this map's building, lowest first; floors known only by name in the order they were marked. */
export function floorsOf(m: MapDoc, all: MapDoc[]): MapDoc[] {
  const l = all.filter((f) => f.id === m.id || sameHouse(m, f));
  return l.length < 2 ? [] : l.sort((a, b) => floorOrder(a.floor) - floorOrder(b.floor) || (a.sheet?.order ?? 0) - (b.sheet?.order ?? 0));
}

/** The same spot on another floor: by their shared lifts, or, where both are placed, by where it is in the world. */
export function toOtherFloor(a: MapDoc, b: MapDoc, all: MapDoc[]): ((p: Px) => Px) | null {
  const lifts = betweenFloors(a, b);
  if (lifts) return lifts;
  const A = refOf(a, all), B = refOf(b, all);
  return A && B ? (p) => geoToPx(B, pxToGeo(A, p)) : null;
}

export function placed(m: MapDoc, all: MapDoc[] = []): Neighbour | null {
  const ref = refOf(m, all);
  if (!ref) return null;
  const edge = m.ring ? m.ring.filter((_, i) => i % Math.ceil(m.ring!.length / 60) === 0) : [{ x: 0, y: 0 }, { x: m.width, y: 0 }, { x: m.width, y: m.height }, { x: 0, y: m.height }], ring = edge.map((p) => pxToGeo(ref, p));
  return { map: m, ref, size: ref.metersPerPx * Math.hypot(m.width, m.height), ring };
}

/** Is this place on the map, within its border? */
export function covers(n: Neighbour, g: LatLng): boolean {
  const p = geoToPx(n.ref, g);
  return n.map.ring ? inRing(n.map.ring, p) : p.x >= 0 && p.y >= 0 && p.x <= n.map.width && p.y <= n.map.height;
}

/** How much of map `a` lies on that of `b`. */
export function shareOn(a: Neighbour, b: Neighbour): number {
  let n = 0, all = 0;
  for (let y = 1; y < 20; y += 2) for (let x = 1; x < 20; x += 2) { const p = { x: (x / 20) * a.map.width, y: (y / 20) * a.map.height }; if (a.map.ring && !inRing(a.map.ring, p)) continue; all++; if (covers(b, pxToGeo(a.ref, p))) n++; }
  return all ? n / all : 0;
}
/** Less than this fraction of the other's size counts as a closer look, rather than the same map again. */
const CLOSER = 0.7, INSIDE = 0.8;

/**
 * The maps that show part of this one more closely (smallest first), those that show it in its wider surroundings (the next
 * step out first), and those that lie beside it and share some ground.
 */
export function levels(map: MapDoc, all: MapDoc[]): { closer: Neighbour[]; wider: Neighbour[]; beside: Neighbour[] } {
  const me = placed(map, all);
  if (!me) return { closer: [], wider: [], beside: [] };
  const others = all.filter((m) => m.id !== map.id && !sameHouse(map, m)).map((m) => placed(m, all)).filter((n): n is Neighbour => !!n).sort((a, b) => a.size - b.size);
  const closer = others.filter((n) => n.size < CLOSER * me.size && shareOn(n, me) >= INSIDE), wider = others.filter((n) => me.size < CLOSER * n.size && shareOn(me, n) >= INSIDE);
  return { closer, wider, beside: others.filter((n) => !closer.includes(n) && !wider.includes(n) && Math.max(shareOn(n, me), shareOn(me, n)) > 0.15) };
}

/** Maps of the very same ground at about the same scale: most likely the same sign once more. */
export function twinsOf(map: MapDoc, all: MapDoc[]): Neighbour[] {
  const me = placed(map, all);
  if (!me || map.kind === 'floorplan') return [];
  return all.filter((m) => m.id !== map.id && m.kind === map.kind).map((m) => placed(m, all)).filter((n): n is Neighbour => !!n && Math.min(n.size, me.size) > 0.6 * Math.max(n.size, me.size) && Math.min(shareOn(n, me), shareOn(me, n)) > 0.5);
}
