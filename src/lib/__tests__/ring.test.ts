import { fitGeoRef } from '../georef';
import { covers, levels, placed } from '../levels';
import { realNet } from '../net';
import { keptBox, ringParts, shows } from '../plan';
import type { Raster } from '../raster';
import { findRing, inRing, ringOf } from '../ring';
import { findRoute } from '../routing';
import type { LatLng, MapDoc } from '../types';

const W = 600, H = 800;
/** A board: a circle with roads in it that stop at its edge, a title above and a list below. `on`: roads and a lake go on past it. */
function board(on = false): Raster {
  const data = new Uint8ClampedArray(W * H * 4).fill(225), set = (x: number, y: number, v: number) => { const i = (Math.round(y) * W + Math.round(x)) * 4; if (x >= 0 && y >= 0 && x < W && y < H) data[i] = data[i + 1] = data[i + 2] = v; };
  for (let i = 0; i < 6000; i++) { const t = (i / 6000) * 2 * Math.PI; for (let k = 0; k < 2; k++) set(300 + (220 + k) * Math.cos(t), 380 + (216 + k) * Math.sin(t), 110); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((on || Math.hypot(x - 300, y - 380) < 214) && y > 120 && y < 640 && [0, 70, 150, 230, 330, 410, 490].some((q) => Math.abs(x + 0.3 * y - q - 120) < 5 || Math.abs(y - 0.2 * x - q - 80) < 5)) set(x, y, 175);
  if (on) for (let y = 100; y < 640; y++) for (let x = 280; x < W; x++) if (data[(y * W + x) * 4] > 200) set(x, y, 165); // a lake, across it
  for (let r = 0; r < 6; r++) for (let c = 0; c < 16; c++) for (let y = 0; y < 12; y++) for (let x = 0; x < 6; x++) if (x < 2 || y < 2) set(200 + c * 14 + x, 650 + r * 22 + y, 40);
  for (let y = 40; y < 80; y++) for (let x = 100; x < 400; x++) if (x % 30 < 18) set(x, y, 40);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { w: W, h: H, data };
}

test('finds the circle a map is drawn in, and not one drawn on a larger map', () => {
  const e = findRing(board())!;
  expect(Math.hypot(e.cx - 300, e.cy - 380)).toBeLessThan(4);
  expect(Math.abs(e.a - 220) + Math.abs(e.b - 216)).toBeLessThan(6);
  expect(findRing(board(true))).toBeNull();
});

test('only what is inside it is map; the list under it is the legend', () => {
  const r = board(), p = ringParts(r, ringOf(findRing(r)!)), b = keptBox(p, W, H)!;
  expect([b.x0, b.y0, b.x1, b.y1].map((v, i) => Math.abs(v - [80, 164, 520, 596][i])).every((d) => d < 9)).toBe(true);
  expect([shows(p, 300, 380), shows(p, 200, 60), shows(p, 90, 175)]).toEqual([true, false, false]);
  expect(p.parts.filter((q) => q.role === 'legend')).toHaveLength(1);
});

const o = { lat: 1.35, lng: 103.85 }, at = (x: number, y: number): LatLng => ({ lat: o.lat - y / 111195, lng: o.lng + x / 111163 });
const map = (id: string, m: number, x: number, y: number, ring?: MapDoc['ring']) => ({ id, name: id, kind: 'outdoor', image: '', width: 1000, height: 1000, nodes: [], edges: [], createdAt: 0, ring,
  controlPoints: [[0, 0], [1000, 0], [1000, 1000], [0, 1000]].map(([u, v], i) => ({ id: `${i}`, px: { x: u, y: v }, geo: at(x + u * m, y + v * m) })) }) as MapDoc;

test('a building in the corner of the picture but outside the circle is not on the map', () => {
  const circle = ringOf({ cx: 500, cy: 500, a: 500, b: 500, angle: 0 }), round = map('round', 1, 0, 0, circle), corner = map('corner', 0.08, 20, 20), middle = map('middle', 0.08, 450, 450);
  expect([covers(placed(round)!, at(50, 50)), covers(placed(round)!, at(500, 500))]).toEqual([false, true]);
  expect(levels(round, [round, corner, middle]).closer.map((n) => n.map.id)).toEqual(['middle']);
  expect(levels(map('round', 1, 0, 0), [corner, middle]).closer).toHaveLength(2);
  expect(inRing(circle, { x: 20, y: 20 })).toBe(false);
});

test('routes follow the real roads, and only within the map', () => {
  const ref = fitGeoRef(map('a', 1, 0, 0).controlPoints)!, lines = [[at(100, 100), at(500, 100), at(900, 100)], [at(500, 100), at(500, 700), at(1700, 700)], [at(504, 706), at(200, 706)]], n = realNet(lines, ref, 1000, 1000);
  const r = findRoute(n.nodes, n.edges, { x: 100, y: 100 }, { x: 210, y: 706 });
  expect(r.viaNetwork).toBe(true);
  expect(r.points.some((p) => Math.hypot(p.x - 500, p.y - 100) < 2)).toBe(true);
  expect(Math.max(...n.nodes.map((q) => q.x))).toBeLessThan(1021);
});
