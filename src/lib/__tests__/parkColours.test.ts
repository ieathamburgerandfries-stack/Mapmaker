import { paint, readInks } from '../parkColours';
import type { Raster } from '../raster';

/** A sign: forest, a park, a lake, a road and a red route, all a little off as on a photo. */
function sign(colours: { nature: number[]; park: number[]; water: number[]; road: number[]; garden?: number[] }): Raster {
  const w = 300, h = 240, data = new Uint8ClampedArray(w * h * 4).fill(255);
  const box = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let i = 0; i < 3; i++) data[(y * w + x) * 4 + i] = c[i] + ((x * 7 + y * 13) % 5) - 2; };
  box(10, 10, 180, 200, colours.nature); box(180, 10, 280, 90, colours.park); box(40, 120, 150, 180, colours.water); box(200, 100, 212, 235, colours.road);
  if (colours.garden) box(230, 120, 290, 160, colours.garden);
  box(10, 60, 180, 62, [215, 40, 35]);
  // A soft edge, as from a lens.
  for (let y = 10; y < 90; y++) for (let i = 0; i < 3; i++) data[(y * w + 280) * 4 + i] = (colours.park[i] + 255) / 2;
  return { w, h, data };
}
const at = (d: Uint8ClampedArray, w: number, x: number, y: number) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];

describe('printed colours of park maps', () => {
  // MacRitchie's sign as a phone saw it.
  const photo = sign({ nature: [110, 221, 65], park: [192, 249, 77], water: [144, 238, 253], road: [122, 149, 158], garden: [240, 243, 90] });
  it('knows the sign, and gives it exactly its printed colours', async () => {
    const inks = readInks(photo);
    expect(inks.set).toBe('central-catchment');
    const p = await paint(photo, inks), d = p.strip(0, p.h);
    expect(at(d, 300, 30, 30)).toEqual([0x7f, 0xc4, 0x2b]);
    expect(at(d, 300, 230, 40)).toEqual([0xbf, 0xe1, 0x67]);
    expect(at(d, 300, 90, 150)).toEqual([0x99, 0xdd, 0xe1]);
    expect(at(d, 300, 206, 180)).toEqual([0x7a, 0x7f, 0x87]);
    expect(at(d, 300, 290, 230)).toEqual([255, 255, 255]);
  });
  it('leaves a thin red route red', async () => {
    const p = await paint(photo, readInks(photo)), [r, g] = at(p.strip(0, p.h), 300, 100, 60);
    expect(r).toBeGreaterThan(190); expect(g).toBeLessThan(70);
  });
  it('never turns a grey road into water', () => {
    const inks = readInks(sign({ nature: [177, 181, 82], park: [98, 110, 74], water: [174, 232, 241], road: [218, 218, 219] }));
    expect(inks.set).not.toBeNull();
    for (const k of inks.list) if (Math.hypot(k.lab[1], k.lab[2]) < 5) expect(['paper', 'black', 'road', 'building', undefined]).toContain(k.name);
  });
  it('leaves a map in other colours alone', () => {
    expect(readInks(sign({ nature: [250, 214, 165], park: [230, 150, 140], water: [120, 80, 170], road: [90, 60, 40] })).set).toBeNull();
  });
});
