import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { applyH, homography, isConvexQuad, straighten } from '../homography';
import { projectOnSegment } from '../polyline';
import { detectWalkways, enhance, Network, Raster, sampleColour } from '../raster';
import { findRoute } from '../routing';
import type { Px } from '../types';

const load = (name: string): Raster => {
  const j = jpeg.decode(fs.readFileSync(path.join(__dirname, 'fixtures', name)), { useTArray: true });
  return { w: j.width, h: j.height, data: j.data };
};

// The walkways of docs/sample-map.png, at the fixtures' 600x450 size.
const N: Px[] = [[600, 860], [600, 700], [300, 700], [200, 450], [300, 200], [600, 150], [900, 700], [1000, 450], [900, 200], [600, 60], [60, 450], [1140, 450]].map(([x, y]) => ({ x: x / 2, y: y / 2 }));
const E = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [1, 6], [6, 7], [7, 8], [8, 5], [5, 9], [3, 10], [7, 11]];
const truthPoints: Px[] = E.flatMap(([a, b]) => {
  const n = Math.ceil(Math.hypot(N[a].x - N[b].x, N[a].y - N[b].y) / 4);
  return Array.from({ length: n + 1 }, (_, i) => ({ x: N[a].x + ((N[b].x - N[a].x) * i) / n, y: N[a].y + ((N[b].y - N[a].y) * i) / n }));
});
const truthLength = E.reduce((t, [a, b]) => t + Math.hypot(N[a].x - N[b].x, N[a].y - N[b].y), 0);

function distToNet(net: Network, p: Px) {
  const pos = new Map(net.nodes.map((n) => [n.id, n]));
  return Math.min(...net.edges.map((e) => projectOnSegment(p, pos.get(e.a)!, pos.get(e.b)!).d));
}
const coverage = (net: Network, tol = 5) => truthPoints.filter((p) => distToNet(net, p) <= tol).length / truthPoints.length;
const netLength = (net: Network) => {
  const pos = new Map(net.nodes.map((n) => [n.id, n]));
  return net.edges.reduce((t, e) => t + Math.hypot(pos.get(e.a)!.x - pos.get(e.b)!.x, pos.get(e.a)!.y - pos.get(e.b)!.y), 0);
};

describe('walkway detection', () => {
  test('finds the whole network on a clean map from one colour sample', () => {
    const r = load('sample.jpg');
    const net = detectWalkways(r, [sampleColour(r, 225, 350)]);
    expect(coverage(net)).toBeGreaterThan(0.97);
    expect(netLength(net) / truthLength).toBeGreaterThan(0.9);
    expect(netLength(net) / truthLength).toBeLessThan(1.15);
    expect(net.edges.some((e) => e.inferred)).toBe(false);
    // Usable for routing straight away: gate to gate follows the paths.
    expect(findRoute(net.nodes, net.edges, N[0], N[9]).viaNetwork).toBe(true);
  });

  test('scale option returns full-size image coordinates', () => {
    const r = load('sample.jpg');
    const net = detectWalkways(r, [sampleColour(r, 225, 350)], { scale: 2 });
    expect(Math.max(...net.nodes.map((n) => n.x))).toBeGreaterThan(1000);
  });

  test('faded map with moss over three paths: restore colours, then bridge the gaps', () => {
    const raw = load('sample-moss-faded.jpg');
    const r = enhance(raw);
    const colour = sampleColour(r, 300, 390);
    const broken = detectWalkways(r, [colour], { bridge: 0 });
    const net = detectWalkways(r, [colour]);
    expect(coverage(broken)).toBeLessThan(0.97);
    expect(net.edges.filter((e) => e.inferred).length).toBeGreaterThanOrEqual(3);
    expect(coverage(net, 6)).toBeGreaterThan(0.96);
    // Every moss patch sat on a path; with the gaps bridged the loop is whole again.
    const lawnToWheel = findRoute(net.nodes, net.edges, N[10], N[8]);
    expect(lawnToWheel.viaNetwork).toBe(true);
  });
});

describe('perspective correction', () => {
  test('homography maps the four corners exactly and rejects bad outlines', () => {
    const from = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const to = [{ x: 3, y: 2 }, { x: 40, y: 8 }, { x: 35, y: 50 }, { x: 1, y: 30 }];
    const h = homography(from, to)!;
    from.forEach((p, i) => {
      expect(applyH(h, p).x).toBeCloseTo(to[i].x, 6);
      expect(applyH(h, p).y).toBeCloseTo(to[i].y, 6);
    });
    expect(isConvexQuad(to)).toBe(true);
    expect(isConvexQuad([to[0], to[2], to[1], to[3]])).toBe(false); // crossed over
  });

  test('an angled photo straightens back to the original map', () => {
    const { quad } = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'angled.json'), 'utf8'));
    const photo = load('sample-angled.jpg');
    const flat = straighten(photo, quad.map(([x, y]: number[]) => ({ x, y })), { w: 600, h: 450 })!;
    const want = load('sample.jpg');
    let diff = 0;
    for (let i = 0; i < want.data.length; i += 4) diff += Math.abs(flat.data[i] - want.data[i]) + Math.abs(flat.data[i + 1] - want.data[i + 1]) + Math.abs(flat.data[i + 2] - want.data[i + 2]);
    expect(diff / (want.w * want.h * 3)).toBeLessThan(6); // mean error per channel, out of 255
    // And walkways are found on the straightened picture just as on the original.
    expect(coverage(detectWalkways(flat, [sampleColour(flat, 225, 350)]))).toBeGreaterThan(0.97);
  });
});
