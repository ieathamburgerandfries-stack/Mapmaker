import { parseExits } from '../footprint';
import { fitGeoRef, geoToPx, pxToGeo, withTies } from '../georef';
import { explained, placeByRoads, roadField } from '../junctions';
import { applyH, invertH, warp } from '../homography';
import { placeByStreets } from '../roadslide';
import { betweenFloors, floorsOf, refOf, toOtherFloor } from '../levels';
import { squareByRoads, untilt } from '../square';
import type { ControlPoint, LatLng, MapDoc, Px } from '../types';

const M = 111195, K = Math.cos((1.38 * Math.PI) / 180);
const geo = (e: number, n: number): LatLng => ({ lat: 1.38 + n / M, lng: 103.87 + e / (M * K) });
const pin = (id: string, px: Px, g: LatLng): ControlPoint => ({ id, px, geo: g });

/** Streets at uneven spacings, so only one placement is right; `seed` gives a different town. */
function town(seed: number): [number, number][][] {
  let v = seed;
  const rnd = () => (v = (v * 16807) % 2147483647) / 2147483647;
  const cuts = () => { const out: number[] = []; for (let x = -1500; x < 1500; x += 130 + rnd() * 330) out.push(x); return out; };
  const xs = cuts(), ys = cuts(), out: [number, number][][] = [];
  // Each street runs between two cross streets picked at random, bent a little by where it is.
  const bend = (x: number, y: number): [number, number] => [x + 90 * Math.sin(y / 500 + seed), y + 90 * Math.cos(x / 600 + seed)];
  const run = (n: number) => { const a = Math.floor(rnd() * n * 0.4), b = n - 1 - Math.floor(rnd() * n * 0.4); return [a, b]; };
  for (const x of xs) { const [a, b] = run(ys.length), l: [number, number][] = []; for (let i = a; i <= b; i++) l.push(bend(x, ys[i])); out.push(l); }
  for (const y of ys) { const [a, b] = run(xs.length), l: [number, number][] = []; for (let i = a; i <= b; i++) l.push(bend(xs[i], y)); out.push(l); }
  return out.filter((l) => l.length > 1);
}
const world = (t: [number, number][][]) => t.map((l) => l.map(([e, n]) => geo(e, n)));

const SIZE = 640, truth = fitGeoRef([pin('y', { x: 330, y: 300 }, geo(0, 0))], { north: 0.35, metersPerPx: 3.6 })!;
function draw(lines: LatLng[][]) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(238);
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = geoToPx(truth, l[i - 1]), b = geoToPx(truth, l[i]), n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2);
    for (let t = 0; t <= n; t++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = Math.round(a.x + ((b.x - a.x) * t) / n) + dx, y = Math.round(a.y + ((b.y - a.y) * t) / n) + dy;
      if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) data.fill(175, (y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3);
    }
  }
  return { w: SIZE, h: SIZE, data };
}
const here = world(town(7)), picture = draw(here);
const place = (lines: LatLng[][], p: ControlPoint) =>
  placeByRoads(picture, 1, lines, null, p, (q, north, metersPerPx) => fitGeoRef([q], { north, metersPerPx }), (q) => fitGeoRef(q), withTies);

describe('placing a map by its roads', () => {
  test('one rough pin is enough: direction and scale come from the roads', () => {
    const fit = place(here, pin('y', { x: 334, y: 296 }, geo(18, -14)))!;
    expect(fit).not.toBeNull();
    const off = [[80, 80], [560, 90], [330, 300], [90, 560], [550, 540]].map(([x, y]) => { const q = geoToPx(fit.ref, pxToGeo(truth, { x, y })); return Math.hypot(q.x - x, q.y - y); });
    expect(Math.max(...off)).toBeLessThan(6);
    expect(explained(roadField(picture), fit.ref, here, 1)).toBeGreaterThan(0.6);
  });
  test.each([21, 99, 1234])('says no rather than guess when the roads are another town (%i)', (seed) => {
    expect(place(world(town(seed)), pin('y', { x: 330, y: 300 }, geo(0, 0)))).toBeNull();
  });
});

test('a photo taken at an angle is straightened by its roads alone', async () => {
  // Seen from 13 degrees to the side with an ordinary phone camera: the inverse of straightening that same view.
  const flat = untilt(SIZE, SIZE, 0.22, 0, 26)!, back = invertH(flat), seen = warp(picture, flat, SIZE, SIZE, false);
  for (let i = 0; i < seen.data.length; i += 4) if (!seen.data[i + 3]) seen.data.fill(238, i, i + 3);
  const y = pin('y', applyH(back, { x: 330, y: 300 }), geo(0, 0)), r = (await squareByRoads(seen, 1, here, y))!;
  expect(r).not.toBeNull();
  const off = [[150, 150], [480, 150], [330, 300], [160, 480], [470, 470]].map(([X, Y]) => { const g = pxToGeo(truth, { x: X, y: Y }), p = applyH(back, { x: X, y: Y }), q = r.h ? applyH(r.h, p) : p, m = geoToPx(r.fit.ref, g); return Math.hypot(m.x - q.x, m.y - q.y); });
  expect(Math.max(...off)).toBeLessThan(9);
}, 60000);

describe('fitting pins', () => {
  const at: Px[] = [{ x: 60, y: 80 }, { x: 560, y: 110 }, { x: 540, y: 520 }, { x: 90, y: 560 }];
  test('four slightly misread pins do not skew the map', () => {
    const off = [[14, -9], [-11, 12], [13, 10], [-12, -14]];
    const ref = fitGeoRef(at.map((p, i) => pin(`p${i}`, { x: p.x + off[i][0], y: p.y + off[i][1] }, pxToGeo(truth, p))))!;
    // Turn and scale only: east and north stay square to each other on the picture.
    const o = geoToPx(ref, geo(0, 0)), e = geoToPx(ref, geo(500, 0)), n = geoToPx(ref, geo(0, 500));
    const cos = ((e.x - o.x) * (n.x - o.x) + (e.y - o.y) * (n.y - o.y)) / (Math.hypot(e.x - o.x, e.y - o.y) * Math.hypot(n.x - o.x, n.y - o.y));
    expect(Math.abs(cos)).toBeLessThan(0.002);
  });
  test('many junctions correct a locally distorted drawing, both ways round', () => {
    const warp = (p: Px) => ({ x: p.x + 12 * Math.sin(p.y / 110), y: p.y + 10 * Math.sin(p.x / 120) });
    const ties: ControlPoint[] = [];
    for (let x = 40; x < 640; x += 75) for (let y = 40; y < 640; y += 75) ties.push(pin(`t${x}-${y}`, warp({ x, y }), pxToGeo(truth, { x, y })));
    const flat = fitGeoRef(ties)!, bent = withTies(ties, 100, 1)!;
    const miss = (r: typeof flat) => { let t = 0, n = 0; for (let x = 90; x < 560; x += 52) for (let y = 90; y < 560; y += 52) { const q = geoToPx(r, pxToGeo(truth, { x, y })), w = warp({ x, y }); t += Math.hypot(q.x - w.x, q.y - w.y); n++; } return t / n; };
    expect(miss(flat)).toBeGreaterThan(4);
    expect(miss(bent)).toBeLessThan(1.5);
    const back = geoToPx(bent, pxToGeo(bent, { x: 250, y: 410 }));
    expect(Math.hypot(back.x - 250, back.y - 410)).toBeLessThan(0.5);
  });
});

describe('floors of one sheet', () => {
  const floor = (id: string, order: number, spots: Px[], controlPoints: ControlPoint[] = []) =>
    ({ id, name: id, uri: '', width: 400, height: 200, controlPoints, sheet: { id: 's', order, spots } }) as unknown as MapDoc;
  test('a platform takes its place from the concourse through a shared lift', () => {
    const ends: Px[] = [{ x: 50, y: 60 }, { x: 350, y: 150 }];
    const up = floor('concourse', 0, [{ x: 200, y: 100 }], ends.map((p, i) => pin(`p${i}`, p, pxToGeo(truth, p))));
    const down = floor('platform', 1, [{ x: 180, y: 30 }]);
    expect(refOf(down)).toBeNull();
    const q = geoToPx(refOf(down, [up, down])!, pxToGeo(truth, { x: 260, y: 120 }));
    expect(q.x).toBeCloseTo(240, 0);
    expect(q.y).toBeCloseTo(50, 0);
  });
  test('floors on separate pictures belong together by their building, lowest first', () => {
    const at = (id: string, floor: string, shift: number) => ({ ...floor_(id, shift), building: 'Funan', floor, createdAt: 1 }) as unknown as MapDoc;
    const floor_ = (id: string, shift: number) => ({ id, name: id, kind: 'floorplan', uri: '', image: '', width: 400, height: 200, nodes: [], edges: [], controlPoints: [{ x: 50, y: 60 }, { x: 350, y: 150 }].map((p, i) => pin(`p${i}`, { x: p.x + shift, y: p.y }, pxToGeo(truth, p))) });
    const all = [at('two', '2', 15), at('base', 'B1', 0)];
    expect(floorsOf(all[0], all).map((f) => f.id)).toEqual(['base', 'two']);
    expect(toOtherFloor(all[1], all[0], all)!({ x: 100, y: 100 }).x).toBeCloseTo(115, 0);
  });
  test('two shared spots allow for a different scale', () => {
    const to = betweenFloors(floor('a', 0, [{ x: 0, y: 0 }, { x: 100, y: 0 }]), floor('b', 1, [{ x: 10, y: 10 }, { x: 210, y: 10 }]))!;
    expect(to({ x: 50, y: 20 })).toEqual({ x: 110, y: 50 });
  });
});

test('station exits are read by letter, once each', () => {
  const row = (name: string, type = 'subway_entrance') => ({ name, type, lat: '1.35', lon: '103.84' });
  expect(parseExits([row('Bishan Exit B'), row('Bishan Exit A'), row('Bishan Exit A'), row('Bishan', 'station')]).map((e) => e.name)).toEqual(['Exit A', 'Exit B']);
  expect(parseExits(null)).toEqual([]);
});

describe('placing a sign by sliding its roads, with nothing pinned', () => {
  // The sign leaves out a third of the streets, as signs do; the map has them all.
  const sign = draw(here.filter((_, i) => i % 3 !== 1)), off = (ref: NonNullable<typeof truth>) => Math.max(...[[80, 90], [560, 100], [320, 330], [100, 540], [540, 560]].map(([x, y]) => { const p = geoToPx(ref, pxToGeo(truth, { x, y })); return Math.hypot(p.x - x, p.y - y); }));

  test('from a position that is 60 m off', async () => {
    const got = await placeByStreets(sign, 1, here, geo(45, -40), { range: [1500, 3400] });
    expect(got!.match).toBeGreaterThan(0.8);
    expect(off(got!.ref)).toBeLessThan(6);
  }, 120000);

  test('refused in another town', async () => {
    expect(await placeByStreets(sign, 1, world(town(23)), geo(0, 0), { range: [1500, 3400] })).toBeNull();
  }, 120000);
});
