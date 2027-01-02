import { haversine } from '../geo';
import { fitGeoRef, geoToPx, pxToGeo, withTies } from '../georef';
import { slidePath } from '../pathmatch';
import { linesOn, placeByPath } from '../pathplace';
import { longRoutes, stretchAt, stretches } from '../pcn';
import { judge, layDown, mix } from '../roadslide';
import type { LatLng } from '../types';

/** A sign with nothing on it but these lines in one colour. */
function sign(lines: LatLng[][], at: LatLng, north: number, metersPerPx: number, ground: number[], ink: number[], size = 700) {
  const ref = fitGeoRef([{ id: 'a', px: { x: size / 2, y: size / 2 }, geo: at }], { north, metersPerPx })!, data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let i = 0; i < data.length; i += 4) data.set(ground, i);
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = geoToPx(ref, l[i - 1]), b = geoToPx(ref, l[i]), n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let t = 0; t <= n; t++) for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const x = Math.round(a.x + ((b.x - a.x) * t) / n) + u, y = Math.round(a.y + ((b.y - a.y) * t) / n) + v; if (x >= 0 && y >= 0 && x < size && y < size) data.set(ink, (y * size + x) * 4); }
  }
  return { ref, r: { w: size, h: size, data }, size };
}
const off = (s: ReturnType<typeof sign>, got: Awaited<ReturnType<typeof placeByPath>>) => Math.max(...[[0.3, 0.3], [0.7, 0.4], [0.5, 0.7]].map(([x, y]) => { const p = { x: x * s.size, y: y * s.size }; return haversine(pxToGeo(got!.ref, p), pxToGeo(s.ref, p)); }));
const WATERWAY = { lat: 1.4058, lng: 103.9104 };

test('a position is given the name of its stretch and loop', () => {
  expect(stretchAt({ lat: 1.3566616666666667, lng: 103.85063 })).toMatchObject({ name: 'Kallang PC', loop: 'Central Urban Loop' });
  expect(stretchAt({ lat: 1.27, lng: 103.99 })).toBeNull();
});

test('a sign of green paths alone is placed from where it stands', async () => {
  const s = sign(stretches().filter((p) => p.loop).flatMap((p) => p.lines), WATERWAY, 0.6, 5, [255, 255, 255], [60, 120, 80]), got = await placeByPath(s.r, 1, { at: WATERWAY, mark: { x: 350, y: 350 } });
  expect(got?.sure).toBe(true);
  expect(off(s, got)).toBeLessThan(60);
}, 60000);

test('a trail’s white line is found on a board, and where it lies, with no position', async () => {
  const c2c = longRoutes().find((r) => r.name.startsWith('Coast'))!, world = { roads: c2c.lines, big: c2c.lines }, s = sign(c2c.lines, { lat: 1.36, lng: 103.82 }, 0.1, 42, [150, 95, 40], [250, 250, 250]), l = linesOn(s.r)[0];
  const [g] = await slidePath(s.r, mix(l), c2c.lines, [20000, 40000], { best: 1 }), d = await layDown(s.r, mix(l), g.at, world, g.guess, 1), ref = withTies(d.pins, 105, 2.1)!;
  expect(judge(s.r, l, 1, ref, world).on).toBeGreaterThan(0.9);
  expect(off(s, { ref } as NonNullable<Awaited<ReturnType<typeof placeByPath>>>)).toBeLessThan(700);
}, 60000);

test('a picture with no paths is not placed', async () => {
  const s = sign([], WATERWAY, 0, 5, [255, 255, 255], [0, 0, 0], 300);
  expect(await placeByPath(s.r, 1, { at: WATERWAY, routes: { r: s.r, scale: 1 } })).toBeNull();
}, 60000);
