import { KNOWN } from '../known.generated';
import { mapsOf, pack, recognise } from '../known';
import { fingerprint } from '../match';
import { SETS } from '../parkColours';
import { homography, invertH, warp } from '../homography';
import type { Raster } from '../raster';

/** A made-up map: blocks and bars of many sizes. */
function board(seed: number, w = 900, h = 700): Raster {
  const data = new Uint8ClampedArray(w * h * 4).fill(255); let s = seed;
  const rnd = (n: number) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let i = 0; i < 260; i++) { const x = rnd(w - 60), y = rnd(h - 60), a = 6 + rnd(50), b = 6 + rnd(30), v = rnd(200); for (let Y = y; Y < y + b; Y++) for (let X = x; X < x + a; X++) data.fill(v, (Y * w + X) * 4, (Y * w + X) * 4 + 3); }
  return { w, h, data };
}

describe('recognising a published map', () => {
  it('finds the sheet on a slanted photo, and nothing on another sign', async () => {
    const A = board(5), maps = mapsOf([board(3), A, board(8)].map((r, i) => { const f = fingerprint(r, 350, 720); return ['abc'[i], 'ABC'[i], '', Math.round(r.w * f.k), Math.round(r.h * f.k), pack(f.features)]; }));
    const quad = [{ x: 90, y: 70 }, { x: 1010, y: 40 }, { x: 980, y: 800 }, { x: 120, y: 760 }], h = homography([{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 700 }, { x: 0, y: 700 }], quad)!;
    const photo = warp(A, invertH(h), 1100, 850, false); for (let i = 0; i < photo.data.length; i += 4) if (!photo.data[i + 3]) (photo.data as Uint8ClampedArray).fill(120, i, i + 3);
    const r = (await recognise(photo, 2, maps))!;
    expect(r.name).toBe('B'); expect(r.aspect).toBeCloseTo(9 / 7, 2);
    r.quad.forEach((p, i) => expect(Math.hypot(p.x / 2 - quad[i].x, p.y / 2 - quad[i].y)).toBeLessThan(6));
    expect(await recognise(board(21), 1, maps)).toBeNull();
  });
  it('knows every map it lists', () => {
    const maps = mapsOf(KNOWN);
    expect(maps.length).toBeGreaterThan(35);
    for (const m of maps) { if (m.set) expect(SETS.some((s) => s.name === m.set)).toBe(true); expect(m.print().features.length).toBeGreaterThan(300); }
  });
});
