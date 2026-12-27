import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { alignToOsm } from '../align';
import { haversine, offset } from '../geo';
import { fitGeoRef, geoToPx, pxToGeo } from '../georef';
import { findEllipse, fitEllipse, unsquash } from '../homography';
import { exifLocation, inSingapore, overpassQuery, parseGeoJsonLines } from '../osm';
import { detectWalkways, evenLighting, palette, Raster, sampleColour } from '../raster';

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

  test('finds a bold circular border on its own, ignoring other marks in the same colour', () => {
    const w = 400, h = 300, on = new Uint8Array(w * h);
    for (let t = 0; t < 2 * Math.PI; t += 0.004) { // a tilted ring, 2 px thick, with a gap
      if (t > 1 && t < 1.5) continue;
      for (const k of [0, 1]) {
        const x = 200 + (110 + k) * Math.cos(0.35) * Math.cos(t) - (70 + k) * Math.sin(0.35) * Math.sin(t);
        const y = 150 + (110 + k) * Math.sin(0.35) * Math.cos(t) + (70 + k) * Math.cos(0.35) * Math.sin(t);
        on[Math.round(y) * w + Math.round(x)] = 1;
      }
    }
    for (let x = 20; x < 380; x++) on[40 * w + x] = 1; // a line of the same colour
    for (let i = 0; i < 300; i++) on[((i * 7919) % (w * h))] = 1; // specks
    const e = findEllipse(w, h, (x, y) => on[y * w + x] === 1)!;
    expect(e.cx).toBeCloseTo(200, -1); expect(e.cy).toBeCloseTo(150, -1);
    expect(Math.abs(e.a - 110)).toBeLessThan(4); expect(Math.abs(e.b - 70)).toBeLessThan(4);
    expect(findEllipse(w, h, (x, y) => y === 40 && x > 20)).toBeNull();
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
