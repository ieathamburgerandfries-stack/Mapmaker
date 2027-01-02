import { exposure } from '../clean';
import { fitGeoRef, geoToPx, pxToGeo } from '../georef';
import { applyH, fitEllipse, H } from '../homography';
import { over, squareByGround } from '../level';
import { parseWorld } from '../osm';
import { GREEN, judge, Stroke, WATER, World } from '../roadslide';
import { squareByCircle } from '../round';
import type { LatLng, Px } from '../types';

const at: LatLng = { lat: 1.4, lng: 103.9 }, geo = (e: number, s: number): LatLng => ({ lat: at.lat - s / 111195, lng: at.lng + e / (111195 * Math.cos((at.lat * Math.PI) / 180)) });

test('two photos are made equally bright by what is bright in both, not by the sea', () => {
  // Most of it is sea, with hardly any red: 22 on one photo and 60 on the other. The paper is the same on both.
  const pairs = (sea: [number, number], paper: [number, number]): [number, number][] => [...Array(400).fill(sea), ...Array(60).fill(paper)];
  const g = exposure([pairs([22, 60], [200, 200]), pairs([140, 141], [205, 205]), pairs([200, 200], [200, 200])]);
  for (const v of g) expect(v).toBeCloseTo(1, 1);
});

describe('straightening by a circle', () => {
  // A board two metres away, seen by a 24 mm lens on a 4000 x 3000 photo, turned to the side and up.
  const f = (24 / 43.27) * 5000, view = (yaw: number, pitch: number) => (x: number, y: number): Px => {
    const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), X = c * x, Z = s * x, Y = cp * y - sp * Z, z = sp * y + cp * Z + 2;
    return { x: 2000 + (f * X) / z, y: 1500 + (f * Y) / z };
  };
  test.each([[0.45, 0], [-0.4, 0.2], [0.1, 0.35]])('turned by %f and %f', (yaw, pitch) => {
    const see = view(yaw, pitch), e = fitEllipse(Array.from({ length: 90 }, (_, i) => see(0.5 * Math.cos(i / 14.3), 0.5 * Math.sin(i / 14.3))))!;
    const line = (a: [number, number], b: [number, number]) => { const p = see(...a), q = see(...b); return { a: p, b: q, len: Math.hypot(p.x - q.x, p.y - q.y) }; };
    const { h, tilt } = squareByCircle(e, 4000, 3000, 24, [line([-0.6, -0.65], [0.6, -0.65]), line([-0.6, -0.65], [-0.6, 0.65]), line([0.6, -0.65], [0.6, 0.65])]);
    const at = (x: number, y: number) => applyH(h as H, see(x, y)), o = at(0, 0), r = [[0.5, 0], [0, 0.5], [-0.5, 0], [0, -0.5]].map(([x, y]) => at(x, y)), R = r.map((p) => Math.hypot(p.x - o.x, p.y - o.y));
    expect(Math.max(...R) / Math.min(...R)).toBeLessThan(1.01);
    expect(Math.abs(r[0].y - o.y) / R[0]).toBeLessThan(0.02); // and level
    expect(Math.abs(tilt - (Math.acos(Math.cos(yaw) * Math.cos(pitch)) * 180) / Math.PI)).toBeLessThan(1.5);
  });
});

test('a picture is made square by where its pins lie, and left alone if it is', () => {
  const pins = (h: (x: number, y: number) => LatLng) => Array.from({ length: 16 }, (_, i) => { const x = 100 + (i % 4) * 250, y = 80 + Math.floor(i / 4) * 200; return { id: `${i}`, px: { x, y }, geo: h(x, y) }; });
  expect(squareByGround(pins((x, y) => geo(2 * x, 2 * y)), 1000, 800)).toBeNull();
  const q = squareByGround(pins((x, y) => { const d = 1 + 0.0003 * x; return geo((2 * x) / d, (2 * y) / d); }), 1000, 800)!;
  const now = pins((x, y) => { const d = 1 + 0.0003 * x; return geo((2 * x) / d, (2 * y) / d); }).map((p) => ({ ...p, px: applyH(q.h, p.px) })), ref = fitGeoRef([now[0], now[15]])!;
  for (const p of now) { const t = geoToPx(ref, p.geo); expect(Math.hypot(t.x - p.px.x, t.y - p.px.y)).toBeLessThan(3); }
});

describe('can a placement be believed', () => {
  const ref = fitGeoRef([{ id: 'a', px: { x: 0, y: 0 }, geo: geo(0, 0) }, { id: 'b', px: { x: 1000, y: 1000 }, geo: geo(3000, 3000) }])!, line = (x0: number, y0: number, x1: number, y1: number) => [pxToGeo(ref, { x: x0, y: y0 }), pxToGeo(ref, { x: x1, y: y1 })];
  const drawn = (x0: number, y0: number, x1: number, y1: number, k?: number): Stroke[] => Array.from({ length: 80 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / 80, y: y0 + ((y1 - y0) * i) / 80, a: Math.atan2(y1 - y0, x1 - x0), ...(k ? { k } : {}) }));
  const street = drawn(100, 300, 900, 300), river = drawn(200, 100, 700, 900, WATER), path = drawn(500, 100, 500, 900, GREEN);
  const world: World = { roads: [line(100, 300, 900, 300)], big: [line(100, 300, 900, 300)], water: [line(200, 100, 700, 900)], wide: [line(200, 100, 700, 900)], green: [line(500, 100, 500, 900)] };
  test('everything drawn is there, and everything there is drawn', () => {
    const v = judge({ w: 1000, h: 1000 }, [...street, ...river, ...path], 1, ref, world);
    expect(v.on).toBeGreaterThan(0.95);
    expect(v.seen).toBeGreaterThan(0.9);
  });
  test('an expressway and a river across it that are not on the sign', () => {
    const v = judge({ w: 1000, h: 1000 }, street, 1, ref, { ...world, big: [...world.big!, line(50, 900, 950, 500)] });
    expect(v.on).toBeGreaterThan(0.95);
    expect(v.seen).toBeLessThan(0.4);
  });
  test('only what crosses the picture is kept for showing', () => {
    expect(over([line(-900, 500, 2000, 500), line(-900, -500, 2000, -500)], ref, 1000, 1000)).toHaveLength(1);
  });
});

test('the real map: main roads, and water that no sign leaves out', () => {
  const g = (...l: LatLng[]) => l.map((p) => ({ lat: p.lat, lon: p.lng })), w = parseWorld({ elements: [
    { type: 'way', tags: { highway: 'residential' }, geometry: g(geo(0, 0), geo(100, 0)) }, { type: 'way', tags: { highway: 'motorway' }, geometry: g(geo(0, 50), geo(900, 50)) },
    { type: 'way', tags: { natural: 'water' }, geometry: g(geo(0, 0), geo(40, 0), geo(0, 40), geo(0, 0)) }, { type: 'relation', tags: { natural: 'water' }, members: [{ geometry: g(geo(0, 0), geo(800, 0), geo(800, 800)) }] },
  ] }, at, 4500);
  expect([w.roads, w.big, w.water, w.wide].map((l) => l!.length)).toEqual([2, 1, 2, 1]);
});
