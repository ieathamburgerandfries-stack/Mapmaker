import { fromLocal } from '../geo';
import { geoToPx } from '../georef';
import { overlap, Park, parseParks, placeByParks, surePark, withRoads } from '../parks';
import { pathColour, Raster } from '../raster';
import type { Px } from '../types';

const at = { lat: 1.36, lng: 103.85 };
/** Metres east and north of `at`: one long bent park, a triangle beside it. */
const LONG: Px[] = [[-600, -100], [-350, 60], [-100, 40], [150, 160], [520, 190], [540, 60], [260, -20], [60, -150], [-250, -130], [-420, -240]].map(([x, y]) => ({ x, y }));
const SIDE: Px[] = [[-100, 300], [240, 330], [120, 520]].map(([x, y]) => ({ x, y }));
const down = (x: number, y: number) => fromLocal(at, x, -y); // local metres run south
const geo = (l: Px[], dx = 0, dy = 0) => { const g = l.map((p) => down(p.x + dx, p.y + dy)); return [...g, g[0]]; };
/** `lat`/`lng` ring made into what the map server answers. */
const park = (name: string, l: Px[], dx = 0, dy = 0): Park => parseParks({ elements: [{ type: 'way', tags: { name, leisure: 'park' }, geometry: geo(l, dx, dy).map((g) => ({ lat: g.lat, lon: g.lng })) }] })[0];

/** Metres to picture: 1.6 m a pixel, turned by 0.4. */
const toPx = (p: Px): Px => { const c = Math.cos(0.4) / 1.6, s = Math.sin(0.4) / 1.6; return { x: 450 + c * p.x + s * -p.y, y: 420 - s * p.x + c * -p.y }; };
const inside = (l: Px[], x: number, y: number) => { let z = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i].y > y !== l[j].y > y && x < ((l[j].x - l[i].x) * (y - l[i].y)) / (l[j].y - l[i].y) + l[i].x) z = !z; return z; };
function sign(areas: Px[][], w = 900, h = 800): Raster {
  const drawn = areas.map((l) => l.map(toPx)), data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(drawn.some((l) => inside(l, x, y)) ? [124, 150, 52, 255] : [246, 246, 242, 255], (y * w + x) * 4);
  return { w, h, data };
}

test('a park sign without any roads is placed by the outline of its green areas', async () => {
  const fits = await placeByParks(sign([LONG, SIDE]), 2, [park('Long Park', LONG), park('Side Green', SIDE), park('Other Park', SIDE.map((p) => ({ x: p.x * 2, y: p.y })), 900, 700)], at);
  expect(surePark(fits)).toBe(true);
  expect(fits[0].areas).toBe(2);
  for (const p of [...LONG, ...SIDE, { x: 0, y: 0 }]) { const q = geoToPx(fits[0].ref, down(p.x, p.y)), t = toPx(p); expect(Math.hypot(q.x - 2 * t.x, q.y - 2 * t.y)).toBeLessThan(24); } // 24 px of the full picture: under 20 m
  // No roads to ask: the same answer, not called certain by them.
  expect(await withRoads(sign([LONG, SIDE]), 2, fits, [], at)).toEqual({ fits, sure: false });
});

test('where another park stands, nothing is called certain', async () => {
  const other: Px[] = [[-300, -300], [300, -280], [320, 260], [-280, 300]].map(([x, y]) => ({ x, y }));
  expect(surePark(await placeByParks(sign([LONG, SIDE]), 2, [park('Square Park', other)], at))).toBe(false);
});

test('overlap is shared area over total area', () => {
  const box = (x: number): Px[] => [{ x, y: 0 }, { x: x + 100, y: 0 }, { x: x + 100, y: 100 }, { x, y: 100 }];
  expect(overlap(box(0), box(0))).toBeGreaterThan(0.95);
  expect(overlap(box(0), box(50))).toBeCloseTo(1 / 3, 1);
  expect(overlap(box(0), box(200))).toBe(0);
});

test('the eyedropper takes the path, not the name printed on it or the lawn beside it', () => {
  const w = 600, h = 400, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const letter = Math.abs(y - 200) < 5 && x > 280 && x < 320 && x % 8 < 4;
    data.set(letter ? [0, 0, 0, 255] : Math.abs(y - 200) < 8 ? [178, 178, 178, 255] : y > 215 ? [124, 150, 52, 255] : [255, 255, 255, 255], (y * w + x) * 4);
  }
  for (const [x, y] of [[300, 200], [297, 203], [150, 210]]) expect(pathColour({ w, h, data }, x, y, 8)).toEqual([178, 178, 178]);
});
