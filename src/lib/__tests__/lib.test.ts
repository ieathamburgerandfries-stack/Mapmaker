import { formatDistance, haversine, offset, parseLatLng } from '../geo';
import { fitGeoRef, geoToPx, pxToGeo } from '../georef';
import { polylineLength, progressAlong } from '../polyline';
import { findRoute } from '../routing';
import type { ControlPoint, LatLng, PathEdge, PathNode } from '../types';

const origin: LatLng = { lat: 1.254, lng: 103.8238 }; // Sentosa, Singapore

/** A made-up map: 2 px per metre, drawn with "up" pointing `rot` degrees east of north. */
function truth(rot: number, sx = 2, sy = 2) {
  return (g: LatLng) => {
    const north = haversine(origin, { lat: g.lat, lng: origin.lng }) * Math.sign(g.lat - origin.lat);
    const east = haversine(origin, { lat: origin.lat, lng: g.lng }) * Math.sign(g.lng - origin.lng);
    const r = (rot * Math.PI) / 180;
    const u = east * Math.cos(r) - north * Math.sin(r);
    const v = east * Math.sin(r) + north * Math.cos(r);
    return { x: 500 + sx * u, y: 400 - sy * v };
  };
}
const cp = (f: ReturnType<typeof truth>, bearing: number, m: number, i: number): ControlPoint => {
  const geo = offset(origin, bearing, m);
  return { id: String(i), geo, px: f(geo) };
};

describe('geo', () => {
  test('haversine and offset agree', () => {
    expect(haversine(origin, offset(origin, 37, 250))).toBeCloseTo(250, 1);
    expect(haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111195, -1);
  });
  test('parseLatLng', () => {
    expect(parseLatLng('1.2540, 103.8238')).toEqual({ lat: 1.254, lng: 103.8238 });
    expect(parseLatLng('(-33.86 151.21)')).toEqual({ lat: -33.86, lng: 151.21 });
    expect(parseLatLng('91, 10')).toBeNull();
    expect(parseLatLng('hello')).toBeNull();
  });
  test('formatDistance', () => {
    expect(formatDistance(42.4)).toBe('42 m');
    expect(formatDistance(487)).toBe('485 m');
    expect(formatDistance(1234)).toBe('1.2 km');
  });
});

describe('georeferencing', () => {
  test('two points recover a rotated map exactly', () => {
    const f = truth(30);
    const ref = fitGeoRef([cp(f, 10, 200, 0), cp(f, 200, 150, 1)])!;
    expect(ref.model).toBe('similarity');
    expect(ref.metersPerPx).toBeCloseTo(0.5, 3);
    const probe = offset(origin, 300, 120);
    const got = geoToPx(ref, probe), want = f(probe);
    expect(got.x).toBeCloseTo(want.x, 1);
    expect(got.y).toBeCloseTo(want.y, 1);
    expect(haversine(pxToGeo(ref, got), probe)).toBeLessThan(0.01);
  });
  test('north-up map: walking north moves up the image, east moves right', () => {
    const f = truth(0);
    const ref = fitGeoRef([cp(f, 45, 100, 0), cp(f, 225, 100, 1)])!;
    const here = geoToPx(ref, origin);
    expect(geoToPx(ref, offset(origin, 0, 50)).y).toBeLessThan(here.y);
    expect(geoToPx(ref, offset(origin, 90, 50)).x).toBeGreaterThan(here.x);
  });
  test('four points switch to affine and absorb uneven scaling', () => {
    const f = truth(15, 2, 3);
    const pts = [cp(f, 0, 200, 0), cp(f, 90, 200, 1), cp(f, 180, 200, 2), cp(f, 270, 200, 3)];
    const ref = fitGeoRef(pts)!;
    expect(ref.model).toBe('affine');
    expect(ref.rmsMeters).toBeLessThan(0.01);
    const probe = offset(origin, 130, 90);
    expect(geoToPx(ref, probe).x).toBeCloseTo(f(probe).x, 1);
    expect(geoToPx(ref, probe).y).toBeCloseTo(f(probe).y, 1);
  });
  test('noisy points give a small, reported error rather than a wild fit', () => {
    const f = truth(0);
    const pts = [cp(f, 0, 200, 0), cp(f, 120, 200, 1), cp(f, 240, 200, 2)];
    pts[0].px.x += 10; // 5 m of error on one pin
    const ref = fitGeoRef(pts)!;
    expect(ref.rmsMeters).toBeGreaterThan(0.5);
    expect(ref.rmsMeters).toBeLessThan(5);
    expect(ref.metersPerPx).toBeCloseTo(0.5, 1);
  });
  test('rejects too few, coincident, and collinear-affine cases', () => {
    const f = truth(0);
    expect(fitGeoRef([cp(f, 0, 100, 0)])).toBeNull();
    expect(fitGeoRef([cp(f, 0, 1, 0), cp(f, 90, 1, 1)])).toBeNull();
    const line = [0, 1, 2, 3].map((i) => cp(f, 90, 50 + i * 60, i));
    expect(fitGeoRef(line)!.model).toBe('similarity');
  });
});

describe('routing', () => {
  //  A(0,0) ---- B(100,0) ---- C(200,0)
  //               |              |
  //              D(100,100) --- E(200,100)       F(400,400)--G(500,400)  (separate island)
  const nodes: PathNode[] = [
    { id: 'A', x: 0, y: 0 }, { id: 'B', x: 100, y: 0 }, { id: 'C', x: 200, y: 0 },
    { id: 'D', x: 100, y: 100 }, { id: 'E', x: 200, y: 100 },
    { id: 'F', x: 400, y: 400 }, { id: 'G', x: 500, y: 400 },
  ];
  const edges: PathEdge[] = [
    { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'B', b: 'D' }, { a: 'D', b: 'E' }, { a: 'C', b: 'E' }, { a: 'F', b: 'G' },
  ];

  test('no network: straight line', () => {
    const r = findRoute([], [], { x: 0, y: 0 }, { x: 30, y: 40 });
    expect(r.viaNetwork).toBe(false);
    expect(polylineLength(r.points)).toBe(50);
  });
  test('follows paths and joins them mid-edge', () => {
    const r = findRoute(nodes, edges, { x: 50, y: -10 }, { x: 150, y: 110 });
    expect(r.viaNetwork).toBe(true);
    expect(r.points).toEqual([
      { x: 50, y: -10 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 150, y: 100 }, { x: 150, y: 110 },
    ]);
  });
  test('picks the shorter of two ways round', () => {
    const r = findRoute(nodes, edges, { x: 190, y: 0 }, { x: 190, y: 100 });
    expect(polylineLength(r.points)).toBeCloseTo(120);
    expect(r.points.some((p) => p.x === 200 && p.y === 0)).toBe(true);
  });
  test('both ends on the same path', () => {
    const r = findRoute(nodes, edges, { x: 20, y: 5 }, { x: 80, y: 5 });
    expect(r.points).toEqual([{ x: 20, y: 5 }, { x: 20, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 5 }]);
  });
  test('unconnected pieces fall back to a straight line', () => {
    const r = findRoute(nodes, edges, { x: 0, y: 0 }, { x: 450, y: 400 });
    expect(r.viaNetwork).toBe(false);
    expect(r.points).toHaveLength(2);
  });
});

describe('progress', () => {
  const route = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
  test('distance covered, distance off route, and the split for drawing', () => {
    const p = progressAlong(route, { x: 100, y: 40 + 0 })!;
    expect(p.along).toBeCloseTo(140);
    expect(p.total).toBe(200);
    const q = progressAlong(route, { x: 60, y: 8 })!;
    expect(q.along).toBeCloseTo(60);
    expect(q.off).toBeCloseTo(8);
    expect(q.done).toEqual([{ x: 0, y: 0 }, { x: 60, y: 0 }]);
    expect(q.remaining).toEqual([{ x: 60, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  });
  test('the hint keeps progress on the current leg where the route doubles back', () => {
    const hairpin = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 10 }, { x: 0, y: 10 }];
    const p = { x: 30, y: 6 }; // slightly nearer the return leg
    expect(progressAlong(hairpin, p)!.along).toBeGreaterThan(150);
    expect(progressAlong(hairpin, p, 25)!.along).toBeCloseTo(30);
  });
});
