import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { applyH, homography, warp } from '../homography';
import { mergeAngles } from '../clean';
import { join, Photo } from '../join';
import { prints, registerAny, sureness } from '../match';
import type { Reader } from '../prepare';
import type { Raster } from '../raster';

const register = (a: Raster, b: Raster) => registerAny(prints(a), prints(b));
/** Reads whole pixels, no scaling: enough for small test pictures. */
const photo = (id: string, r: Raster): Photo => ({ id, w: r.w, h: r.h, read: (async (b) => {
  const x0 = Math.floor(b.x0), y0 = Math.floor(b.y0), w = Math.ceil(b.x1) - x0, h = Math.ceil(b.y1) - y0, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(r.data.subarray(((y0 + y) * r.w + x0) * 4, ((y0 + y) * r.w + x0 + w) * 4), y * w * 4);
  return { raster: { w, h, data }, x: x0, y: y0, k: 1 };
}) as Reader });
const cut = (r: Raster, x0: number, x1: number, y0 = 0, y1 = r.h): Raster => {
  const w = x1 - x0, h = y1 - y0, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) d.set(r.data.subarray(((y0 + y) * r.w + x0) * 4, ((y0 + y) * r.w + x1) * 4), y * w * 4);
  return { w, h, data: d };
};

const quad = (w: number, h: number) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
/** A second "photo" of `a`: different angle and darker. `truth` carries its pixels onto `a`. */
function secondPhoto(a: Raster) {
  const truth = homography(quad(a.w, a.h), [
    { x: 0.06 * a.w, y: 0.03 * a.h }, { x: 0.97 * a.w, y: 0.08 * a.h }, { x: 0.93 * a.w, y: 0.96 * a.h }, { x: 0.02 * a.w, y: 0.9 * a.h },
  ])!;
  const b = warp(a, truth, a.w, a.h);
  for (let i = 0; i < b.data.length; i += 4) for (let c = 0; c < 3; c++) b.data[i + c] *= 0.8;
  return { b, truth };
}
function addGlare(r: Raster, cx: number, cy: number, rad: number) {
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const d = Math.hypot(x - cx, y - cy) / rad;
    if (d < 1) for (let c = 0; c < 3; c++) r.data[(y * r.w + x) * 4 + c] = Math.min(255, r.data[(y * r.w + x) * 4 + c] + 300 * (1 - d));
  }
}
/** A busy made-up picture with plenty of corners: random blocks and lines. */
function busy(w: number, h: number, blocks = 160): Raster {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = new Uint8ClampedArray(w * h * 4).fill(235);
  for (let k = 0; k < blocks; k++) {
    const x0 = Math.floor(rnd() * w), y0 = Math.floor(rnd() * h), bw = 6 + Math.floor(rnd() * 40), bh = 6 + Math.floor(rnd() * 40);
    const col = [rnd() * 255, rnd() * 255, rnd() * 255];
    for (let y = y0; y < Math.min(h, y0 + bh); y++) for (let x = x0; x < Math.min(w, x0 + bw); x++) for (let c = 0; c < 3; c++) data[(y * w + x) * 4 + c] = col[c];
  }
  return { w, h, data };
}

describe('lining up two photos of the same map', () => {
  const j = jpeg.decode(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample.jpg')), { useTArray: true });
  const clean: Raster = { w: j.width, h: j.height, data: new Uint8ClampedArray(j.data) };

  test('finds the transform between two angles, and uses it to remove glare', () => {
    const { b, truth } = secondPhoto(clean);
    const a: Raster = { w: clean.w, h: clean.h, data: new Uint8ClampedArray(clean.data) };
    addGlare(a, 210, 180, 110); // glare sits in a different place in each photo
    addGlare(b, 420, 290, 110);
    const reg = register(a, b)!;
    expect(reg.inliers).toBeGreaterThan(15);
    for (const p of [...quad(clean.w, clean.h), { x: 300, y: 225 }]) {
      const got = applyH(reg.h, p), want = applyH(truth, p);
      expect(Math.hypot(got.x - want.x, got.y - want.y)).toBeLessThan(6);
    }
    const err = (r: Raster) => {
      let s = 0, n = 0;
      for (let y = 100; y < 260; y++) for (let x = 130; x < 290; x++, n++) s += Math.abs(r.data[(y * r.w + x) * 4 + 1] - clean.data[(y * r.w + x) * 4 + 1]);
      return s / n;
    };
    expect(err(a)).toBeGreaterThan(25);
    expect(err(mergeAngles(a, [{ raster: b, reg }]))).toBeLessThan(8);
  });

  test('joins two overlapping photos into one bigger picture', async () => {
    const full = busy(520, 380), { b, truth } = secondPhoto(full), left = cut(full, 0, 320), right = cut(b, 200, 520); // each misses part of the picture
    const reg = register(left, right)!;
    expect(sureness(reg)).toBeGreaterThan(1);
    const far = applyH(reg.h, { x: 300, y: 190 }), want = applyH(truth, { x: 500, y: 190 });
    expect(Math.hypot(far.x - want.x, far.y - want.y)).toBeLessThan(15); // this point lies well outside the overlap
    const out = (await join(photo('l', left), [photo('r', right)], { mode: 'closeups', most: 1e6, longest: 2000 }))!;
    expect(out.raster.w).toBeGreaterThan(470); // wider than either photo: it now covers (nearly) the full picture
    expect(out.raster.w).toBeLessThan(620);
    expect(out.cover).toHaveLength(2); // a slanted photo beside a straight one leaves corners bare
  });

  test('a close-up makes the picture finer, whatever its place, and one that is of something else is left out', async () => {
    const sharp = busy(1200, 900, 900), base = warp(sharp, [2, 0, 0, 0, 2, 0, 0, 0, 1], 600, 450);
    const r = (await join(photo('b', base), [photo('c', cut(sharp, 500, 1000, 300, 700)), photo('x', busy(410, 333))], { mode: 'closeups', most: 4e6, longest: 3000 }))!;
    expect(r.used).toEqual([true, false]);
    expect(r.raster.w).toBeGreaterThan(1150);
    expect(r.cover).toBeUndefined();
    const k = r.raster.w / 1200, err = (d: Raster, q: number) => { let s = 0, n = 0; for (let y = 380; y < 620; y += 2) for (let x = 580; x < 920; x += 2, n++) s += Math.abs(d.data[(Math.round(y * q) * d.w + Math.round(x * q)) * 4 + 1] - sharp.data[(y * 1200 + x) * 4 + 1]); return s / n; };
    expect(err(r.raster, k)).toBeLessThan(err(base, 0.5));
  });

  test('refuses to match unrelated pictures', () => {
    expect(register(clean, busy(520, 380))).toBeNull();
  });
});
