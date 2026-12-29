import { cleanPrint } from '../clean';
import type { Raster } from '../raster';
import { findMarks, Mark } from '../symbols';
import { settle, Tones } from '../tones';
import { findWalls, inkStrip } from '../walls';

const W = 900, H = 700;
type Ink = [number, number, number];
function sheet(paper: Ink = [250, 250, 250]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = paper[0]; data[i + 1] = paper[1]; data[i + 2] = paper[2]; data[i + 3] = 255; }
  const box = (x: number, y: number, w: number, h: number, c: Ink) => { for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) data.set(c, (v * W + u) * 4); };
  return { r: { w: W, h: H, data } as Raster, box };
}
/** Grey walls round a floor of three rooms, a door in the outer wall, a red room name and a green sign. */
function plan() {
  const { r, box } = sheet(), wall: Ink = [70, 72, 75];
  box(100, 100, 700, 8, wall); box(100, 592, 700, 8, wall); box(100, 100, 8, 500, wall);
  box(792, 100, 8, 200, wall); box(792, 340, 8, 260, wall); // a 40 px door on the right
  box(400, 100, 6, 320, wall); box(400, 414, 400, 6, wall);
  box(180, 200, 60, 40, [40, 160, 90]);
  for (let i = 0; i < 5; i++) { box(500 + i * 16, 200, 3, 16, [200, 40, 40]); box(500 + i * 16, 207, 9, 3, [200, 40, 40]); box(506 + i * 16, 200, 3, 16, [200, 40, 40]); }
  return r;
}

describe('the walls alone, for finding the building by its shape', () => {
  const r = plan(), f = findWalls(r)!, s = 2, out = inkStrip(r, f, s, 0, H * s), at = (x: number, y: number) => out[(Math.round((y + 0.5) * s) * W * s + Math.round((x + 0.5) * s)) * 4];
  /** Is there ink within a few pixels? */
  const ink = (x: number, y: number, R = 4) => { for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) if (at(x + u, y + v) === 0) return true; return false; };

  test('is nothing but pure black and pure white', () => {
    const seen = new Set<string>();
    for (let i = 0; i < out.length; i += 4) seen.add(`${out[i]},${out[i + 1]},${out[i + 2]},${out[i + 3]}`);
    expect([...seen].sort()).toEqual(['0,0,0,255', '255,255,255,255']);
  });

  test('keeps the walls, solid, and the rooms white', () => {
    for (const [x, y] of [[300, 104], [600, 596], [104, 350], [796, 200], [796, 500], [403, 250], [600, 417]]) expect(at(x, y)).toBe(0);
    for (const [x, y] of [[300, 500], [700, 300], [600, 500], [40, 40]]) expect(at(x, y)).toBe(255);
  });

  test('coloured lettering turns black, a coloured patch goes', () => {
    expect(ink(501, 208)).toBe(true);
    expect(ink(210, 220)).toBe(false);
  });
});

test('a park map keeps its colours: only what is black or white already is made so', () => {
  const { r, box } = sheet([236, 238, 235]);
  const inks: [string, Ink][] = [['grass', [150, 180, 60]], ['water', [120, 200, 230]], ['road', [190, 188, 190]], ['forest', [40, 72, 55]], ['sand', [236, 226, 196]], ['print', [38, 38, 40]]];
  inks.forEach(([, c], i) => box(60 + i * 135, 200, 110, 260, c));
  const c = cleanPrint(r, false, { pale: true }), px = (i: number) => Array.from(c.data.slice((330 * W + 115 + i * 135) * 4, (330 * W + 115 + i * 135) * 4 + 3)), hue = (v: number[]) => Math.max(...v) - Math.min(...v);
  expect(px(5)).toEqual([0, 0, 0]);
  expect(Array.from(c.data.slice(0, 3))).toEqual([255, 255, 255]);
  expect([0, 1, 3, 4].map((i) => [inks[i][0], hue(px(i)) > 12, px(i)])).toEqual([0, 1, 3, 4].map((i) => [inks[i][0], true, px(i)]));
  expect(px(2)[0]).toBeGreaterThan(150); expect(px(2)[0]).toBeLessThan(230);
});

describe('the last touch on a floor plan', () => {
  // The same plan with stairs (lines 4 px apart), a grey shaft and a photo's unevenness in paper and ink.
  const r = plan(), d = r.data as Uint8ClampedArray, put = (x: number, y: number, v: number) => { d[(y * W + x) * 4] = d[(y * W + x) * 4 + 1] = d[(y * W + x) * 4 + 2] = v; };
  for (let y = 460; y < 520; y++) for (let x = 200; x < 280; x++) put(x, y, x % 4 < 2 ? 120 : 190);
  for (let y = 460; y < 520; y++) for (let x = 560; x < 620; x++) put(x, y, 165);
  for (let i = 0, n = 7; i < d.length; i += 4) { n = (n * 16807) % 2147483647; const v = (n % 9) - 4; if (d[i] === 250) d[i] = d[i + 1] = d[i + 2] = 247 + v; }
  let t: Tones, out: Uint8ClampedArray;
  beforeAll(async () => { t = await settle(r); out = t.strip(0, t.h); });
  const at = (x: number, y: number) => { const i = (Math.round((y + 0.5) * t.s) * t.w + Math.round((x + 0.5) * t.s)) * 4; return Array.from(out.slice(i, i + 3)); };

  test('paper is exactly white and walls are exactly black', () => {
    for (const [x, y] of [[300, 300], [700, 300], [40, 40], [500, 560]]) expect(at(x, y)).toEqual([255, 255, 255]);
    for (const [x, y] of [[300, 104], [600, 596], [104, 350], [403, 250], [600, 417]]) expect(at(x, y)).toEqual([0, 0, 0]);
  });

  test('colours stay: a green sign, red lettering', () => {
    const [a, b, c] = at(210, 220);
    expect([Math.abs(a - 40) < 12, Math.abs(b - 160) < 12, Math.abs(c - 90) < 12]).toEqual([true, true, true]);
    const red = at(501, 208);
    expect(red[0] - red[1]).toBeGreaterThan(60);
  });

  test('the lines of stairs stay apart, and a grey area stays grey', () => {
    const row = Array.from({ length: 40 }, (_, i) => at(215 + i, 490)[0]), turns = row.filter((v, i) => i && v > 128 !== row[i - 1] > 128).length;
    expect(Math.max(...row) - Math.min(...row)).toBeGreaterThan(120);
    expect(turns).toBeGreaterThan(15);
    expect(at(590, 490)[0]).toBeGreaterThan(140); expect(at(590, 490)[0]).toBeLessThan(190);
  });

  test('knows the outer wall', () => {
    const xs = t.outline!.map((p) => p.x), ys = t.outline!.map((p) => p.y);
    for (const [v, w] of [[Math.min(...xs), 100], [Math.max(...xs), 800], [Math.min(...ys), 100], [Math.max(...ys), 600]]) expect(Math.abs(v - w)).toBeLessThan(6);
  });
});

describe('standard symbols, on a soft photo', () => {
  // Drawn four times as large and averaged down, as a camera would see it: doors 9 px wide, treads 2.6 px apart.
  const Z = 4, big = new Uint8ClampedArray(W * Z * H * Z).fill(250);
  const dot = (x: number, y: number, h: number) => { for (let v = Math.round((y - h) * Z); v < Math.round((y + h) * Z); v++) for (let u = Math.round((x - h) * Z); u < Math.round((x + h) * Z); u++) big[v * W * Z + u] = 20; };
  const line = (x0: number, y0: number, x1: number, y1: number, h: number) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * Z); for (let i = 0; i <= n; i++) dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, h); };
  const door = (x: number, y: number, r: number, way: number, up: number) => { line(x, y, x, y + up * r, 0.4); for (let f = 0; f <= Math.PI / 2; f += 0.01) dot(x + way * r * Math.cos(f), y + up * r * Math.sin(f), 0.4); };
  line(100, 100, 800, 100, 1); line(100, 600, 800, 600, 1); line(100, 100, 100, 600, 1); line(800, 100, 800, 600, 1);
  // The wall in the middle has gaps for its doors: one single, one double.
  line(100, 350, 300, 350, 1); line(309, 350, 500, 350, 1); line(518, 350, 800, 350, 1);
  door(300, 350, 9, 1, -1); door(500, 350, 9, 1, 1); door(518, 350, 9, -1, 1);
  // A pillar of a door's size on the wall, and a flight of 20 steps.
  line(650, 350, 650, 341, 0.6); line(650, 341, 659, 341, 0.6); line(659, 341, 659, 350, 0.6);
  for (let i = 0; i < 20; i++) line(200, 450 + i * 2.6, 240, 450 + i * 2.6, 0.65);
  const { r } = sheet(), d = r.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let t = 0; for (let v = 0; v < Z; v++) for (let u = 0; u < Z; u++) t += big[(y * Z + v) * W * Z + x * Z + u]; const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = t / Z / Z; }
  let marks: Mark[];
  beforeAll(async () => { marks = await findMarks(r, findWalls(r)!.strokes); });

  test('finds the three leaves where they are, and does not take the pillar for one', () => {
    const at = marks.filter((m) => m.kind === 'door').map((m) => m.strokes[12].a).sort((a, b) => a.x - b.x);
    expect(at).toHaveLength(3);
    [300, 500, 518].forEach((x, i) => { expect(Math.abs(at[i].x - x)).toBeLessThan(1.6); expect(Math.abs(at[i].y - 350)).toBeLessThan(1.6); });
  });

  test('counts the steps', () => {
    const steps = marks.filter((m) => m.kind === 'steps' && m.wipe > 0);
    expect(steps).toHaveLength(1);
    expect(Math.abs(steps[0].strokes.length - 20)).toBeLessThan(2);
  });
});
