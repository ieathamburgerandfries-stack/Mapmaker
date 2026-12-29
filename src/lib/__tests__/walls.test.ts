import { cleanPrint } from '../clean';
import type { Raster } from '../raster';
import { drawnLarger, findWalls, inkStrip } from '../walls';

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

describe('a floor plan redrawn in ink', () => {
  const r = plan(), f = findWalls(r)!, s = drawnLarger(W, H), out = inkStrip(r, f, s, 0, H * s), at = (x: number, y: number) => out[(Math.round((y + 0.5) * s) * W * s + Math.round((x + 0.5) * s)) * 4];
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
