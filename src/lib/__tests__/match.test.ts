import fs from 'fs';
import path from 'path';

import jpeg from 'jpeg-js';

import { applyH, homography, warp } from '../homography';
import { register, removeGlare, stitch } from '../match';
import type { Raster } from '../raster';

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
function busy(w: number, h: number): Raster {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const data = new Uint8ClampedArray(w * h * 4).fill(235);
  for (let k = 0; k < 160; k++) {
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
    expect(err(removeGlare(a, b, reg))).toBeLessThan(8);
  });

  test('joins two overlapping photos into one bigger picture', () => {
    const full = busy(520, 380);
    const { b, truth } = secondPhoto(full);
    const cut = (r: Raster, x0: number, x1: number): Raster => {
      const w = x1 - x0, d = new Uint8ClampedArray(w * r.h * 4);
      for (let y = 0; y < r.h; y++) d.set(r.data.subarray((y * r.w + x0) * 4, (y * r.w + x1) * 4), y * w * 4);
      return { w, h: r.h, data: d };
    };
    const left = cut(full, 0, 320), right = cut(b, 200, 520); // each misses part of the picture
    const reg = register(left, right)!;
    expect(reg.inliers).toBeGreaterThan(15);
    const far = applyH(reg.h, { x: 300, y: 190 }), want = applyH(truth, { x: 500, y: 190 });
    expect(Math.hypot(far.x - want.x, far.y - want.y)).toBeLessThan(15); // this point lies well outside the overlap
    const out = stitch(left, right, reg);
    expect(out.w).toBeGreaterThan(470); // wider than either photo: it now covers (nearly) the full picture
    expect(out.w).toBeLessThan(560);
  });

  test('refuses to match unrelated pictures', () => {
    expect(register(clean, busy(520, 380))).toBeNull();
  });
});
