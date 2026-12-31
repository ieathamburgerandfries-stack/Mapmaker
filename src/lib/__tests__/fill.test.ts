import { fillAreas } from '../fill';
import { Inks, inkAt, labOf } from '../parkColours';

const ink = (name: string | undefined, c: [number, number, number]) => ({ name, seen: c, to: c, lab: labOf(...c), share: 0.2, rim: 0 });
const inks: Inks = { set: 'x', list: [ink('paper', [255, 255, 255]), ink('black', [20, 20, 20]), ink('building', [140, 140, 150]), ink(undefined, [90, 60, 110])] };

test('a stained building becomes one colour; its edge and its lettering stay', () => {
  const w = 300, h = 200, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inside = x > 60 && x < 240 && y > 40 && y < 160, letter = inside && x > 140 && x < 160 && x % 6 < 2 && y > 95 && y < 105;
    // A stain that comes on slowly, up to another ink altogether.
    const stain = inside ? Math.max(0, 1 - Math.hypot(x - 110, y - 110) / 40) : 0, c = letter ? [20, 20, 20] : inside ? [140 - 50 * stain, 140 - 80 * stain, 150 - 40 * stain] : [255, 255, 255];
    data.set([...c, 255], (y * w + x) * 4);
  }
  const r = { w, h, data }, f = fillAreas(r, r, inks), at = (x: number, y: number) => y * w + x;
  expect(inkAt(r, inks, at(110, 110))).not.toBe(2);
  expect(f.ink[at(110, 110)]).toBe(2);
  expect(f.ink[at(220, 60)]).toBe(2);
  expect(f.ink[at(20, 20)]).toBe(0);
  expect(f.mark[at(150, 100)]).toBe(1);
  expect(f.mark[at(110, 110)]).toBe(0);
});
