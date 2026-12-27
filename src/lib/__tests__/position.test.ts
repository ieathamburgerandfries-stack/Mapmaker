import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { alignToOsm } from '../align';
import { averageFixes, blendAngle, chooseHeading, PositionFilter } from '../filter';
import { fromLocal, haversine, offset } from '../geo';
import { pxToGeo } from '../georef';
import { overpassQuery, parseOverpass } from '../osm';
import { detectWalkways, Network, sampleColour } from '../raster';
import type { LatLng, Px } from '../types';

const gate: LatLng = { lat: 1.254, lng: 103.8238 };
const N: Px[] = [[600, 860], [600, 700], [300, 700], [200, 450], [300, 200], [600, 150], [900, 700], [1000, 450], [900, 200], [600, 60], [60, 450], [1140, 450]].map(([x, y]) => ({ x, y }));
const E = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [1, 6], [6, 7], [7, 8], [8, 5], [5, 9], [3, 10], [7, 11]];
const drawn: Network = { nodes: N.map((p, i) => ({ id: `n${i}`, ...p })), edges: E.map(([a, b]) => ({ a: `n${a}`, b: `n${b}` })) };

/** The real world for the sample park: 0.5 m per pixel, drawn with "up" `rot` degrees east of north. */
function world(rot: number) {
  const r = (rot * Math.PI) / 180;
  return (p: Px): LatLng => {
    const x = 0.5 * (p.x - 600), y = 0.5 * (p.y - 860); // metres right / down on the sheet
    return fromLocal(gate, x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r));
  };
}
/** What OpenStreetMap would hold: the same paths (one missing), wobbly, plus streets the map does not show. */
function osmFor(toGeo: (p: Px) => LatLng): LatLng[][] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const wobble = (g: LatLng) => offset(offset(g, 0, rnd() * 1.5), 90, rnd() * 1.5);
  const line = (a: Px, b: Px) => Array.from({ length: 9 }, (_, i) => wobble(toGeo({ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 })));
  return [
    ...E.filter((_, i) => i !== 10).map(([a, b]) => line(N[a], N[b])),
    line({ x: -400, y: 980 }, { x: 1700, y: 980 }), // road past the main gate
    line({ x: -300, y: -200 }, { x: -300, y: 1100 }),
    line({ x: 1500, y: -100 }, { x: 1500, y: 1000 }),
    line({ x: 600, y: 150 }, { x: 600, y: 330 }), // a real path the map leaves out
  ];
}
const worstError = (toGeo: (p: Px) => LatLng, ref: Parameters<typeof pxToGeo>[0]) =>
  Math.max(...[N[0], N[3], N[5], N[7], { x: 600, y: 450 }, { x: 100, y: 100 }, { x: 1100, y: 800 }].map((p) => haversine(toGeo(p), pxToGeo(ref, p))));

describe('automatic alignment with OpenStreetMap', () => {
  test.each([0, 35, 200])('one rough pin is enough (map turned %i degrees)', (rot) => {
    const toGeo = world(rot);
    const pin = { id: 'p', px: N[0], geo: offset(toGeo(N[0]), 70, 6) }; // GPS 6 m off
    const a = alignToOsm({ network: drawn, width: 1200, height: 900, osm: osmFor(toGeo), pins: [pin] })!;
    expect(a.match).toBeGreaterThan(0.9);
    expect(a.ref.metersPerPx).toBeCloseTo(0.5, 1);
    expect(worstError(toGeo, a.ref)).toBeLessThan(4);
  });

  test('works from walkways detected in the picture, and improves two sloppy pins', () => {
    const toGeo = world(20);
    const j = jpeg.decode(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.jpg')), { useTArray: true });
    const r = { w: j.width, h: j.height, data: j.data };
    const network = detectWalkways(r, [sampleColour(r, 225, 350)], { scale: 2 });
    const pins = [
      { id: 'a', px: N[0], geo: offset(toGeo(N[0]), 200, 9) },
      { id: 'b', px: N[4], geo: offset(toGeo(N[4]), 310, 9) },
    ];
    const a = alignToOsm({ network, width: 1200, height: 900, osm: osmFor(toGeo), pins })!;
    expect(a.match).toBeGreaterThan(0.85);
    expect(worstError(toGeo, a.ref)).toBeLessThan(5);
  });

  test('says so when the paths do not match anything nearby', () => {
    const toGeo = world(0);
    const elsewhere = osmFor(toGeo).slice(12); // only the unrelated streets
    const a = alignToOsm({ network: drawn, width: 1200, height: 900, osm: elsewhere, pins: [{ id: 'p', px: N[0], geo: toGeo(N[0]) }] });
    expect(a === null || a.match < 0.5).toBe(true);
  });
});

describe('OpenStreetMap query', () => {
  test('query and parsing', () => {
    expect(overpassQuery(gate, 800)).toContain('(around:800,1.254000,103.823800)');
    const lines = parseOverpass({ elements: [{ type: 'way', geometry: [{ lat: 1, lon: 2 }, { lat: 1.1, lon: 2.1 }] }, { type: 'node' }, { type: 'way', geometry: [{ lat: 1, lon: 2 }] }] });
    expect(lines).toEqual([[{ lat: 1, lng: 2 }, { lat: 1.1, lng: 2.1 }]]);
  });
});

describe('position and heading filters', () => {
  test('smoothing beats raw GPS for someone standing still', () => {
    const f = new PositionFilter();
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    let raw = 0, smooth = 0;
    for (let t = 0; t < 60; t++) {
      const fix = { ...offset(offset(gate, 0, rnd() * 8), 90, rnd() * 8), accuracy: 8, time: t * 1000 };
      const est = f.update(fix);
      if (t >= 10) { raw += haversine(gate, fix); smooth += haversine(gate, est); }
    }
    expect(smooth).toBeLessThan(raw * 0.6);
  });
  test('still follows someone walking, and distrusts a wild inaccurate fix', () => {
    const f = new PositionFilter();
    let est = f.update({ ...gate, accuracy: 5, time: 0 });
    for (let t = 1; t <= 40; t++) est = f.update({ ...offset(gate, 90, 1.4 * t), accuracy: 5, time: t * 1000, speed: 1.4 });
    expect(haversine(est, offset(gate, 90, 56))).toBeLessThan(5);
    const before = est;
    est = f.update({ ...offset(gate, 0, 300), accuracy: 150, time: 41000 });
    expect(haversine(before, est)).toBeLessThan(5);
  });
  test('heading: compass when good, direction of travel when walking with a poor compass', () => {
    expect(chooseHeading({ compass: 90, compassAccuracy: 3, course: 10, speed: 1.5 })).toEqual({ heading: 90, source: 'compass' });
    expect(chooseHeading({ compass: 90, compassAccuracy: 1, course: 10, speed: 1.5 })).toEqual({ heading: 10, source: 'course' });
    expect(chooseHeading({ compass: 90, compassAccuracy: 1, course: 10, speed: 0.2 })).toEqual({ heading: 90, source: 'compass' });
    expect(chooseHeading({ compass: null, compassAccuracy: null, course: -1, speed: 0 }).source).toBe('none');
    expect(blendAngle(350, 10, 0.5)).toBeCloseTo(0);
    expect(blendAngle(null, 42, 0.2)).toBe(42);
  });
  test('averaging fixes for a pin weights the accurate ones', () => {
    const a = averageFixes([
      { ...offset(gate, 90, 2), accuracy: 4, time: 0 },
      { ...offset(gate, 270, 2), accuracy: 4, time: 1 },
      { ...offset(gate, 0, 60), accuracy: 80, time: 2 },
    ])!;
    expect(haversine(a, gate)).toBeLessThan(1);
    expect(averageFixes([])).toBeNull();
  });
});
