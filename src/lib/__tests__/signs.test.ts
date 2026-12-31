import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { alignToOsm, crossCheck, enoughToAlign } from '../align';
import { fitOutline, nominatimQuery, overpassBuildings, parseBuildings, parseNamed, pickBuilding, plainName } from '../footprint';
import { covers, levels, placed, twinsOf } from '../levels';
import { filterMaps, nextName } from '../library';
import { compassPoint, haversine, offset } from '../geo';
import { bearingOnPicture, fitGeoRef, geoToPx, pxToGeo } from '../georef';
import { boardShape, crop, fitEllipse, fitRim, unsquash } from '../homography';
import { exifLens, exifLocation, inSingapore, overpassQuery, parseGeoJsonLines } from '../osm';
import { buildingOutline, detectWalkways, evenLighting, evenLightingAuto, findYouAreHere, invert, isDark, keepInside, lightLines, palette, Raster, sampleColour } from '../raster';

const load = (name: string): Raster => {
  const j = jpeg.decode(fs.readFileSync(path.join(__dirname, 'fixtures', name)), { useTArray: true });
  return { w: j.width, h: j.height, data: j.data };
};
const sign = { lat: 1.3832, lng: 103.8581 };

describe('circle correction', () => {
  test('fits an ellipse through points on its outline', () => {
    const truth = { cx: 320, cy: 240, a: 200, b: 120, angle: 0.4 };
    const pts = [0.2, 1.1, 2.0, 2.9, 3.8, 4.7, 5.6].map((t) => ({
      x: truth.cx + truth.a * Math.cos(t) * Math.cos(truth.angle) - truth.b * Math.sin(t) * Math.sin(truth.angle),
      y: truth.cy + truth.a * Math.cos(t) * Math.sin(truth.angle) + truth.b * Math.sin(t) * Math.cos(truth.angle),
    }));
    const e = fitEllipse(pts)!;
    expect(e.cx).toBeCloseTo(320, 3); expect(e.cy).toBeCloseTo(240, 3);
    expect(e.a).toBeCloseTo(200, 3); expect(e.b).toBeCloseTo(120, 3);
    expect(Math.abs(Math.sin(e.angle - 0.4))).toBeLessThan(1e-6); // same axis (direction sign is arbitrary)
    expect(fitEllipse(pts.slice(0, 4))).toBeNull();
    expect(fitEllipse([0, 1, 2, 3, 4, 5].map((i) => ({ x: i, y: 2 * i })))).toBeNull(); // a straight line
  });

  test('a squashed picture comes back to its true proportions', () => {
    // Squash the sample map to 60% height: a circle of radius 200 about its centre becomes a 200 x 120 ellipse.
    const src = load('sample.jpg');
    const sq: Raster = { w: 600, h: 270, data: new Uint8ClampedArray(600 * 270 * 4) };
    for (let y = 0; y < 270; y++) for (let x = 0; x < 600; x++) for (let c = 0; c < 4; c++)
      sq.data[(y * 600 + x) * 4 + c] = src.data[(Math.min(449, Math.round(y / 0.6)) * 600 + x) * 4 + c];
    const rim = [0.3, 1.5, 2.6, 3.9, 5.2].map((t) => ({ x: 300 + 200 * Math.cos(t), y: 135 + 120 * Math.sin(t) }));
    const out = unsquash(sq, fitEllipse(rim)!);
    expect(out.w).toBe(600);
    expect(Math.abs(out.h - 450)).toBeLessThanOrEqual(1);
    let diff = 0;
    for (let i = 0; i < 600 * 449 * 4; i += 4) diff += Math.abs(out.data[i] - src.data[i]) + Math.abs(out.data[i + 1] - src.data[i + 1]);
    expect(diff / (600 * 449 * 2)).toBeLessThan(6);
  });
});

describe('north arrow + scale bar + one pin', () => {
  test('north up, 0.5 m per pixel: one "You are here" pin calibrates the map', () => {
    const ref = fitGeoRef([{ id: 'here', px: { x: 400, y: 300 }, geo: sign }], { north: -Math.PI / 2, metersPerPx: 0.5 })!;
    const north = geoToPx(ref, offset(sign, 0, 100)), east = geoToPx(ref, offset(sign, 90, 100));
    expect(north.x).toBeCloseTo(400, 3); expect(north.y).toBeCloseTo(100, 1);
    expect(east.x).toBeCloseTo(600, 1); expect(east.y).toBeCloseTo(300, 3);
    expect(haversine(pxToGeo(ref, { x: 600, y: 100 }), offset(offset(sign, 0, 100), 90, 100))).toBeLessThan(0.1);
  });
  test('north pointing right on the picture (as on the Ang Mo Kio sign)', () => {
    const ref = fitGeoRef([{ id: 'here', px: { x: 400, y: 300 }, geo: sign }], { north: 0, metersPerPx: 2 })!;
    const north = geoToPx(ref, offset(sign, 0, 100)), east = geoToPx(ref, offset(sign, 90, 100));
    expect(north.x).toBeCloseTo(450, 2); expect(north.y).toBeCloseTo(300, 2);
    expect(east.x).toBeCloseTo(400, 2); expect(east.y).toBeCloseTo(350, 2); // east is down
  });
  test('needs both readings, and real pins take over once there are two', () => {
    expect(fitGeoRef([{ id: 'a', px: { x: 0, y: 0 }, geo: sign }], { north: 0 })).toBeNull();
    const two = fitGeoRef(
      [{ id: 'a', px: { x: 0, y: 0 }, geo: sign }, { id: 'b', px: { x: 0, y: -100 }, geo: offset(sign, 0, 300) }],
      { north: 0, metersPerPx: 99 },
    )!;
    expect(two.metersPerPx).toBeCloseTo(3, 2);
  });
  test('alignment accepts the readings as its starting point', () => {
    const nodes = [{ id: 'a', x: 100, y: 500 }, { id: 'b', x: 500, y: 500 }, { id: 'c', x: 500, y: 100 }, { id: 'd', x: 900, y: 100 }];
    const edges = [{ a: 'a', b: 'b' }, { a: 'b', b: 'c' }, { a: 'c', b: 'd' }];
    const toGeo = (x: number, y: number) => offset(offset(sign, 90, (x - 500) * 0.5), 180, (y - 500) * 0.5);
    const osm = edges.map((e) => {
      const a = nodes.find((n) => n.id === e.a)!, b = nodes.find((n) => n.id === e.b)!;
      return Array.from({ length: 11 }, (_, i) => toGeo(a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10));
    });
    const pin = { id: 'p', px: { x: 500, y: 500 }, geo: offset(sign, 40, 8) };
    const al = alignToOsm({ network: { nodes, edges }, width: 1000, height: 600, osm, pins: [pin], hints: { north: -Math.PI / 2 + 0.1, metersPerPx: 0.55 } })!;
    expect(al.match).toBeGreaterThan(0.9);
    expect(haversine(pxToGeo(al.ref, { x: 900, y: 100 }), toGeo(900, 100))).toBeLessThan(4);
  });
});

describe('cross-check against real paths', () => {
  test('a detected stretch with no real path under it is flagged; real ones are not', () => {
    const ref = fitGeoRef([{ id: 'p', px: { x: 500, y: 500 }, geo: sign }], { north: -Math.PI / 2, metersPerPx: 0.5 })!;
    const toGeo = (x: number, y: number) => offset(offset(sign, 90, (x - 500) * 0.5), 180, (y - 500) * 0.5);
    const nodes = [{ id: 'a', x: 100, y: 500 }, { id: 'b', x: 900, y: 500 }, { id: 'c', x: 300, y: 200 }, { id: 'd', x: 420, y: 200 }];
    const edges = [{ a: 'a', b: 'b' }, { a: 'c', b: 'd' }]; // the second is a stray (say, a line of lettering)
    const road = [toGeo(50, 506), toGeo(950, 496)]; // the real road, a few metres off the drawn one
    expect(crossCheck({ nodes, edges }, ref, [road])).toEqual([1]);
    expect(crossCheck({ nodes, edges }, ref, [])).toEqual([]);
  });
});

describe('lighting, palette and route colours', () => {
  test('uneven lighting is flattened', () => {
    const src = load('sample.jpg');
    const dim: Raster = { w: src.w, h: src.h, data: new Uint8ClampedArray(src.data) };
    for (let y = 0; y < dim.h; y++) for (let x = 0; x < dim.w; x++) {
      const k = 0.35 + 0.65 * (x / dim.w); // left side in deep shade
      for (let c = 0; c < 3; c++) dim.data[(y * dim.w + x) * 4 + c] *= k;
    }
    const lum = (r: Raster, x: number, y: number) => r.data[(y * r.w + x) * 4 + 1];
    expect(lum(dim, 560, 225) - lum(dim, 40, 225)).toBeGreaterThan(90); // same walkway, very different brightness
    const flat = evenLighting(dim);
    expect(Math.abs(lum(flat, 560, 225) - lum(flat, 40, 225))).toBeLessThan(30);
    // Detection now finds the walkways in the shaded half too.
    const net = detectWalkways(flat, [sampleColour(flat, 300, 390)]);
    expect(Math.min(...net.nodes.map((n) => n.x))).toBeLessThan(60);
  });
  test('palette offers the picture\'s main colours, and stretches are tagged by colour', () => {
    const r = load('sample.jpg');
    const cols = palette(r);
    expect(cols.length).toBeGreaterThanOrEqual(3);
    const cream = cols.find((c) => c[0] > 235 && c[1] > 235 && c[2] > 215)!; // the walkways
    const blue = cols.find((c) => c[2] > c[0] + 40)!; // the lake
    expect(cream).toBeDefined(); expect(blue).toBeDefined();
    const net = detectWalkways(r, [cream, blue], { bridge: 0 });
    expect(new Set(net.edges.map((e) => e.route))).toEqual(new Set([0, 1]));
  });
});

describe('floor plans: wall lines', () => {
  test('finds thin light lines through a glare patch, and the building outline from them', () => {
    const w = 300, h = 240, r: Raster = { w, h, data: new Uint8ClampedArray(w * h * 4) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const glare = Math.max(0, 1 - Math.hypot(x - 110, y - 90) / 70) * 150; // bright patch on a dark board
      const wall = (x >= 50 && x <= 250 && (y === 40 || y === 41 || y === 200 || y === 201)) || (y >= 40 && y <= 201 && (x === 50 || x === 51 || x === 250 || x === 251 || x === 150));
      const v = 25 + glare + (wall ? 90 : 0);
      r.data.set([v, v, v, 255], (y * w + x) * 4);
    }
    const m = lightLines(r);
    expect(m.data[40 * w + 100]).toBe(1); // a wall inside the glare
    expect(m.data[200 * w + 200]).toBe(1); // a wall in the dark
    expect(m.data[90 * w + 110]).toBe(0); // the middle of the glare is not a wall
    const outline = buildingOutline(m)!;
    const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map((v) => Math.round(v / 5) * 5)).toEqual([50, 250, 40, 200]);
    expect(keepInside(outline, { x: 120, y: 100 })).toEqual({ x: 120, y: 100 });
    const pulled = keepInside(outline, { x: 290, y: 100 });
    expect(pulled.x).toBeLessThan(253); expect(pulled.y).toBeCloseTo(100, 0);
  });
});

describe('floor plan to building', () => {
  // An irregular four-sided building; the plan shows it at 0.2 m per pixel, turned 37 degrees.
  const cornersM = [[0, 0], [60, 5], [52, 40], [-8, 30]]; // metres east, south of `sign`
  const ring = [...cornersM, cornersM[0]].map(([e, s]) => offset(offset(sign, 90, e), 180, s));
  const turn = (37 * Math.PI) / 180;
  const toPx = ([e, s]: number[]) => ({ x: 300 + 5 * (Math.cos(turn) * e + Math.sin(turn) * s), y: 200 + 5 * (-Math.sin(turn) * e + Math.cos(turn) * s) });
  test('lays the plan outline on the footprint: right scale, right way round, right place', () => {
    const fits = fitOutline(cornersM.map(toPx), ring, 800, 600);
    expect(fits[0].match).toBeGreaterThan(0.95);
    expect(fits[0].ref.metersPerPx).toBeCloseTo(0.2, 2);
    cornersM.forEach((c, i) => expect(haversine(pxToGeo(fits[0].ref, toPx(c)), ring[i])).toBeLessThan(1));
  });
  test('picks the building the photo was taken in', () => {
    expect(overpassBuildings(sign)).toContain('[building]');
    const other = ring.map((p) => offset(p, 90, 200));
    const list = parseBuildings({ elements: [
      { type: 'way', tags: { name: 'Far Hall' }, geometry: other.map((p) => ({ lat: p.lat, lon: p.lng })) },
      { type: 'way', tags: { name: 'Here Mall' }, geometry: ring.map((p) => ({ lat: p.lat, lon: p.lng })) },
    ] });
    expect(pickBuilding(list, offset(offset(sign, 90, 25), 180, 20))!.name).toBe('Here Mall');
    expect(pickBuilding(list, offset(sign, 90, 190))!.name).toBe('Far Hall'); // outside both: nearest
  });
  test('a white-on-black board is recognised and corrected through its negative', () => {
    const w = 120, h = 90, r: Raster = { w, h, data: new Uint8ClampedArray(w * h * 4) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = 20 + (x / w) * 70 + (x % 15 === 0 ? 150 : 0); // board brighter to the right, light lines
      r.data.set([v, v, v, 255], (y * w + x) * 4);
    }
    expect(isDark(r)).toBe(true);
    expect(isDark(invert(r))).toBe(false);
    const g = (q: Raster, x: number) => q.data[(45 * w + x) * 4];
    const fixed = evenLightingAuto(r);
    expect(Math.abs(g(fixed, 112) - g(fixed, 7))).toBeLessThan(Math.abs(g(r, 112) - g(r, 7)) / 2); // board evened out
    expect(g(fixed, 60)).toBeGreaterThan(g(fixed, 67) + 60); // lines still stand out
  });
});

describe('reference data and photo location', () => {
  test('Overpass query can include roads', () => {
    expect(overpassQuery(sign, 500)).not.toContain('residential');
    expect(overpassQuery(sign, 500, true)).toContain('residential');
  });
  test('GeoJSON lines near a point (data.gov.sg format)', () => {
    const near = [[103.8581, 1.3832], [103.8585, 1.3836]], far = [[103.7, 1.3], [103.701, 1.301]];
    const json = { features: [
      { geometry: { type: 'LineString', coordinates: near } },
      { geometry: { type: 'MultiLineString', coordinates: [far, near] } },
      { geometry: { type: 'Point', coordinates: [103.8581, 1.3832] } },
    ] };
    const lines = parseGeoJsonLines(json, sign, 500);
    expect(lines).toHaveLength(2);
    expect(lines[0][0]).toEqual({ lat: 1.3832, lng: 103.8581 });
    expect(inSingapore(sign)).toBe(true);
    expect(inSingapore({ lat: 51.5, lng: -0.1 })).toBe(false);
  });
  test('photo location from EXIF in the shapes phones report', () => {
    expect(exifLocation({ GPSLatitude: 1.3832, GPSLongitude: 103.8581, GPSLatitudeRef: 'N', GPSLongitudeRef: 'E' })).toEqual(sign);
    expect(exifLocation({ '{GPS}': { Latitude: 33.86, LatitudeRef: 'S', Longitude: 151.21, LongitudeRef: 'E' } })).toEqual({ lat: -33.86, lng: 151.21 });
    expect(exifLocation({ GPSLatitude: '1/1,22/1,5952/100', GPSLongitude: [103, 51, 29.16] })!.lat).toBeCloseTo(1.3832, 4);
    expect(exifLocation({ GPSLatitude: 0, GPSLongitude: 0 })).toBeNull();
    expect(exifLocation(null)).toBeNull();
  });
});

describe('library', () => {
  const m = (name: string, createdAt: number, folder?: string) => ({ id: name, name, folder, createdAt, kind: 'outdoor' as const, image: '', width: 1, height: 1, controlPoints: [], nodes: [], edges: [] });
  const folders = [{ id: 'f1', name: 'Nature parks' }, { id: 'f2', name: 'Malls' }];
  const maps = [m('MacRitchie Reservoir', 1, 'f1'), m('Café level 2', 3, 'f2'), m('Lower Seletar Reservoir', 2, 'f1'), m('Office', 4)];
  const names = (q: string, f: string | null = null) => filterMaps(maps, folders, q, f).map((x) => x.name);
  test('newest first; search by part of a name, any word order, any case, accents optional', () => {
    expect(names('', 'f1')).toEqual(['Lower Seletar Reservoir', 'MacRitchie Reservoir']);
    expect(names('')).toEqual(['Office']); // at the top: only what is in no folder
    expect(names('reservoir')).toEqual(['Lower Seletar Reservoir', 'MacRitchie Reservoir']);
    expect(names('RESERVOIR seletar')).toEqual(['Lower Seletar Reservoir']);
    expect(names('cafe')).toEqual(['Café level 2']);
    expect(names('zoo')).toEqual([]);
  });
  test('folders narrow the list, and a folder name finds its maps', () => {
    expect(names('', 'f2')).toEqual(['Café level 2']);
    expect(names('reservoir', 'f2')).toEqual([]);
    expect(names('nature')).toHaveLength(2);
  });
  test('default names never clash', () => {
    expect(nextName(maps, 'Park map')).toBe('Park map 1');
    expect(nextName([m('Park map 1', 1), m('Park map 3', 2)], 'Park map')).toBe('Park map 2');
  });
});

describe('building search by name', () => {
  test('keeps only results with an outline, and copes with multi-part buildings', () => {
    const sq = (o: number) => [[103 + o, 1], [103.1 + o, 1], [103.1 + o, 1.1], [103 + o, 1]];
    const r = parseNamed([
      { name: 'Big Mall', display_name: 'Big Mall, 1, Main Road, Town, City', category: 'shop', geojson: { type: 'Polygon', coordinates: [sq(0)] } },
      { name: 'Bus stop', category: 'highway', geojson: { type: 'Point', coordinates: [103, 1] } },
      { name: 'Twin Hall', display_name: 'Twin Hall', category: 'building', geojson: { type: 'MultiPolygon', coordinates: [[sq(1)], [[...sq(2), [102, 1]]]] } },
      { name: 'Some District', category: 'boundary', geojson: { type: 'Polygon', coordinates: [sq(0)] } },
    ]);
    expect(r.map((x) => x.name)).toEqual(['Big Mall', 'Twin Hall']);
    expect(r[0].where).toBe('1, Main Road, Town');
    expect(r[0].ring[0]).toEqual({ lat: 1, lng: 103 });
    expect(r[1].ring).toHaveLength(5);
    expect(parseNamed({ error: 'x' })).toEqual([]);
    expect(nominatimQuery('A & B', sign)).toContain('q=A%20%26%20B');
  });
});

describe('sign and plan features', () => {
  const blank = (w: number, h: number, v: number): Raster => ({ w, h, data: new Uint8ClampedArray(w * h * 4).fill(v) });
  const box = (r: Raster, x0: number, y0: number, x1: number, y1: number, c: number[]) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) r.data.set([...c, 255], (y * r.w + x) * 4);
  };
  test('"You are here": finds the label among other red things and follows its pointer', () => {
    const r = blank(600, 500, 235), red = [180, 30, 40];
    box(r, 300, 200, 360, 236, red);
    for (const y of [208, 222]) for (let x = 308; x < 352; x += 6) box(r, x, y, x + 2, y + 6, [245, 245, 245]); // lettering
    for (let i = 0; i <= 40; i++) box(r, 300 - i, 236 + i, 302 - i, 237 + i, red); // pointer to (260, 276)
    for (let x = 20; x < 580; x++) box(r, x, 400, x, 402, red); // a long red trail
    box(r, 60, 60, 90, 90, red); // a plain red square, no lettering
    const hit = findYouAreHere(r)!;
    expect(Math.hypot(hit.tip.x - 260, hit.tip.y - 276)).toBeLessThan(6);
    expect(findYouAreHere(blank(200, 200, 235))).toBeNull();
  });
  test('building outline keeps the notch of an L-shaped plan, and closes a doorway', () => {
    const r = blank(400, 400, 20), w = [230, 230, 230];
    // L: (50,50)-(350,50)-(350,200)-(200,200)-(200,350)-(50,350), with a 16 px door in the top wall
    box(r, 50, 50, 190, 52, w); box(r, 206, 50, 350, 52, w); box(r, 348, 50, 350, 200, w); box(r, 200, 198, 350, 200, w);
    box(r, 198, 200, 200, 350, w); box(r, 50, 348, 200, 350, w); box(r, 50, 50, 52, 350, w);
    const o = buildingOutline(lightLines(r))!;
    const area = Math.abs(o.reduce((t, p, i) => { const q = o[(i + 1) % o.length]; return t + p.x * q.y - q.x * p.y; }, 0)) / 2;
    expect(area / (300 * 300 - 150 * 150)).toBeCloseTo(1, 1); // the L, not the square round it
    const out = keepInside(o, { x: 300, y: 260 }); // in the notch: outside the building
    expect(out.y).toBeLessThan(206);
    expect(keepInside(o, { x: 100, y: 300 })).toEqual({ x: 100, y: 300 });
  });
});

describe('thin coloured trails, as photographed', () => {
  // A 3 px trail that drifts from orange to brown to pink across green forest, with black lettering near it.
  const w = 500, h = 400, data = new Uint8ClampedArray(w * h * 4);
  const put = (x: number, y: number, c: number[]) => { if (x >= 0 && y >= 0 && x < w && y < h) data.set([...c, 255], (y * w + x) * 4); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, x < 120 ? [240, 240, 240] : [120, 200, 80]);
  for (let x = 30; x < 470; x++) {
    const y = Math.round(200 + 60 * Math.sin(x / 60)), t = x / 500;
    const c = t < 0.4 ? [205, 90, 60] : t < 0.7 ? [150, 90, 70] : [225, 120, 140];
    for (let d = -1; d <= 1; d++) put(x, y + d, c);
  }
  for (let k = 0; k < 12; k++) for (let y = 60; y < 74; y++) for (let d = 0; d < 3; d++) put(200 + k * 9 + d, y, [15, 15, 15]);
  const r = { w, h, data } as unknown as Raster;
  const lineY = (x: number) => 200 + 60 * Math.sin(x / 60);

  it('is found whole from one tap that misses it by a finger\'s width', () => {
    const tap = { x: 250, y: lineY(250) + 9 };
    const net = detectWalkways(r, [sampleColour(r, tap.x, tap.y, 16)], { seeds: [tap] });
    const pos = new Map(net.nodes.map((n) => [n.id, n]));
    let length = 0;
    for (const e of net.edges) { const a = pos.get(e.a)!, b = pos.get(e.b)!; length += Math.hypot(a.x - b.x, a.y - b.y); }
    for (const n of net.nodes) expect(Math.abs(n.y - lineY(n.x))).toBeLessThan(6); // on the trail, not the lettering or the forest edge
    expect(length).toBeGreaterThan(440);
  });

  it('is not thrown off by a second, unrelated tap', () => {
    const tap = { x: 250, y: lineY(250) };
    const one = detectWalkways(r, [sampleColour(r, tap.x, tap.y, 8)], { seeds: [tap] });
    const two = detectWalkways(r, [sampleColour(r, tap.x, tap.y, 8), [120, 200, 80]], { seeds: [tap, null] });
    expect(two.edges.length).toBeGreaterThanOrEqual(one.edges.length);
  });
});

describe('when to believe a match', () => {
  it('wants a fair length of path before lining a map up', () => {
    const net = (len: number) => ({ nodes: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: len, y: 0 }], edges: [{ a: 'a', b: 'b' }] });
    expect(enoughToAlign(net(900), 1000, 1000)).toBe(true);
    expect(enoughToAlign(net(300), 1000, 1000)).toBe(false);
  });
});

describe('facing direction on the picture', () => {
  it('follows the compass bearing, whichever way the picture is turned', () => {
    const o = { lat: 1.35, lng: 103.83 };
    const pin = (x: number, y: number, bearing: number, d: number) => ({ id: `${x}`, px: { x, y }, geo: offset(o, bearing, d) });
    const upright = fitGeoRef([pin(0, 0, 0, 0), pin(100, 0, 90, 200)])!; // north is up
    expect(bearingOnPicture(upright, o, 270)).toBeCloseTo(Math.PI, 1); // west = left
    expect(bearingOnPicture(upright, o, 0)).toBeCloseTo(-Math.PI / 2, 2); // north = up
    const turned = fitGeoRef([pin(0, 0, 0, 0), pin(100, 0, 180, 200)])!; // south is right
    expect(bearingOnPicture(turned, o, 180)).toBeCloseTo(0, 2);
  });
});

describe('circle from tapped points', () => {
  const e = { cx: 400, cy: 300, a: 250, b: 170, angle: 0.4 };
  const on = (t: number, off = 0) => {
    const u = (e.a + off) * Math.cos(t), v = (e.b + off) * Math.sin(t), c = Math.cos(e.angle), s = Math.sin(e.angle);
    return { x: e.cx + c * u - s * v, y: e.cy + s * u + c * v };
  };
  const wobble = [1.5, -2, 0.5, 2, -1, -1.5, 1, 0, -0.5, 1.2];
  it('averages out small tapping errors', () => {
    const { ellipse, stray, error } = fitRim(wobble.map((w, i) => on((i * 2 * Math.PI) / 10, w)));
    expect(ellipse!.a / ellipse!.b).toBeCloseTo(e.a / e.b, 1);
    expect(Math.hypot(ellipse!.cx - e.cx, ellipse!.cy - e.cy)).toBeLessThan(2);
    expect(stray.some(Boolean)).toBe(false);
    expect(error).toBeLessThan(2.5);
  });
  it('leaves out a slip of the finger', () => {
    const pts = wobble.map((w, i) => on((i * 2 * Math.PI) / 10, i === 3 ? 60 : w));
    const { ellipse, stray } = fitRim(pts);
    expect(stray.map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([3]);
    expect(Math.abs(ellipse!.a - e.a)).toBeLessThan(4);
  });
  it('waits for five points', () => expect(fitRim([on(0), on(1), on(2), on(3)]).ellipse).toBeNull());
});

describe('building names as people say them', () => {
  it('drops the everyday ending', () => {
    expect(plainName('Funan Mall')).toBe('Funan');
    expect(plainName('Tampines Shopping Centre')).toBe('Tampines');
    expect(plainName('VivoCity')).toBeNull();
  });
});

describe('a board with its bottom cut off', () => {
  // A 1.2 x 1.6 m board seen from below and to one side by a 26 mm-equivalent phone camera.
  const w = 900, h = 1200, f = (26 / 43.27) * Math.hypot(w, h), yaw = 0.35, pitch = -0.4;
  const shoot = (x: number, y: number) => {
    const X = x * Math.cos(yaw), Z0 = 1.6 + x * Math.sin(yaw), Y = y * Math.cos(pitch) - Z0 * Math.sin(pitch) - 0.6, Z = y * Math.sin(pitch) + Z0 * Math.cos(pitch);
    return { x: w / 2 + (f * X) / Z, y: h / 2 + (f * Y) / Z };
  };
  const tl = shoot(-0.6, -0.8), tr = shoot(0.6, -0.8), br = shoot(0.6, 0.8), bl = shoot(-0.6, 0.8);
  it('is recovered from the top and two sides', () => {
    const got = boardShape([tl, tr, shoot(0.6, -0.3), bl], w, h, 26, true)!; // right side seen only near the top
    expect(got.aspect).toBeCloseTo(0.75, 2);
    expect(Math.hypot(got.quad[2].x - br.x, got.quad[2].y - br.y)).toBeLessThan(2);
  });
  it('gets the proportions right from all four corners too', () => expect(boardShape([tl, tr, br, bl], w, h, 26)!.aspect).toBeCloseTo(0.75, 2));
});

describe('cropping', () => {
  it('keeps just the part between two corners', () => {
    const r = { w: 4, h: 3, data: new Uint8ClampedArray(48).map((_, i) => (i % 4 ? 0 : i / 4)) } as unknown as Raster;
    const c = crop(r, 3, 3, 1, 1);
    expect([c.w, c.h]).toEqual([2, 2]);
    expect([0, 1, 2, 3].map((i) => c.data[i * 4])).toEqual([5, 6, 9, 10]);
  });
});

describe('maps of one place at different levels of detail', () => {
  const o = { lat: 1.35, lng: 103.85 };
  /** A square map `size` metres across, centred `east` metres from o. */
  const make = (id: string, size: number, east: number) => {
    const c = offset(o, 90, east), at = (x: number, y: number) => offset(offset(c, 90, (x / 1000 - 0.5) * size), 180, (y / 1000 - 0.5) * size);
    return { id, name: id, kind: 'outdoor' as const, image: '', width: 1000, height: 1000, nodes: [], edges: [], createdAt: 0,
      controlPoints: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]].map(([x, y], i) => ({ id: `${i}`, px: { x, y }, geo: at(x, y) })) };
  };
  const town = make('town', 9000, 0), park = make('park', 2000, 2500), pond = make('pond', 400, 2600), away = make('away', 1000, 20000);
  const loose = { ...make('loose', 500, 0), controlPoints: [] };
  const all = [town, park, pond, away, loose];
  it('knows which is inside which, without being told', () => {
    const ids = (m: typeof town) => { const l = levels(m, all); return [l.closer.map((n) => n.map.id), l.wider.map((n) => n.map.id)]; };
    expect(ids(town)).toEqual([['pond', 'park'], []]);
    expect(ids(park)).toEqual([['pond'], ['town']]);
    expect(ids(pond)).toEqual([[], ['park', 'town']]);
    expect(ids(away)).toEqual([[], []]);
    expect(ids(loose)).toEqual([[], []]);
  });
  it('tells the same map again from one beside it, and from one inside it', () => {
    const again = make('again', 1900, 2450), next = make('next', 2000, 3700), ids = (l: { map: { id: string } }[]) => l.map((n) => n.map.id);
    expect(ids(twinsOf(park, [...all, again, next]))).toEqual(['again']);
    expect(ids(levels(park, [...all, again, next]).beside).sort()).toEqual(['again', 'next']);
    expect(twinsOf(loose, all)).toEqual([]);
  });
  it('knows when you walk into the detailed one', () => {
    expect(covers(placed(park)!, offset(o, 90, 2000))).toBe(true);
    expect(covers(placed(park)!, offset(o, 90, 1000))).toBe(false);
  });
});

describe('lens from a photo', () => {
  it('reads either platform\'s spelling', () => {
    expect(exifLens({ FocalLengthIn35mmFilm: 26 })).toBe(26);
    expect(exifLens({ '{Exif}': { FocalLenIn35mmFilm: 13 } })).toBe(13);
    expect(exifLens({})).toBeUndefined();
  });
});

describe('being off the map', () => {
  it('says which way', () => {
    const o = { lat: 1.35, lng: 103.85 };
    expect([0, 45, 135, 225, 270].map((b) => compassPoint(o, offset(o, b, 900)))).toEqual(['north', 'north-east', 'south-east', 'south-west', 'west']);
  });
});
