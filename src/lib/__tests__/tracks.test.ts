import { fromLocal } from '../geo';
import { fitGeoRef, geoToPx } from '../georef';
import type { Raster } from '../raster';
import { findTracks, link, replaceRoute } from '../tracks';
import type { LatLng } from '../types';

test('paths of a placed map are found without being shown one, and a title in the same colour is not', () => {
  const at = { lat: 1.36, lng: 103.85 }, w = 800, h = 700, geo = (x: number, y: number): LatLng => fromLocal(at, x - 400, y - 350);
  const ref = fitGeoRef([[0, 0], [800, 0], [0, 700], [800, 700]].map(([x, y], i) => ({ id: `${i}`, px: { x, y }, geo: geo(x, y) })))!;
  const streets = [[[60, 200], [740, 200]], [[60, 420], [740, 420]], [[200, 150], [200, 500]], [[560, 150], [560, 500]]], data = new Uint8ClampedArray(w * h * 4).fill(255);
  const box = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([170, 170, 172, 255], (y * w + x) * 4); };
  for (const [[a, b], [c, d]] of streets) box(a - 5, b - 5, c + 5, d + 5);
  box(60, 600, 420, 612); box(60, 640, 420, 652); // the title
  const t = findTracks({ w, h, data } as Raster, 1, ref, [streets.map((l) => l.map(([x, y]) => geo(x, y)))])!;
  expect(t.colours).toHaveLength(1);
  expect(Math.abs(t.colours[0][0] - 170)).toBeLessThan(12);
  expect(t.nodes.length).toBeGreaterThan(6);
  expect(t.nodes.every((n) => n.y < 540)).toBe(true);
  expect(geoToPx(ref, geo(200, 200)).x).toBeCloseTo(200, 0);
});

test('networks are joined where they meet, and one colour can be taken out again', () => {
  const n = link({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 50, y: 0 }, { id: 'c', x: 53, y: 2 }, { id: 'd', x: 90, y: 40 }], edges: [{ a: 'a', b: 'b', route: 0 }, { a: 'c', b: 'd', route: 1 }] }, 10);
  expect(n.edges).toHaveLength(3);
  const left = replaceRoute(n, 0, null, 10);
  expect(left.edges).toEqual([{ a: 'c', b: 'd', route: 0 }]);
  expect(left.nodes).toHaveLength(2);
});
