import { cleanPrint, mergeAngles } from '../clean';
import { stretchToOutline } from '../footprint';
import { fitGeoRef, geoToPx, pxToGeo, withTies } from '../georef';
import { readPdf, writePdf } from '../pdf';
import { keepParts, partAt, planParts } from '../plan';
import { isDark, type Raster } from '../raster';
import type { ControlPoint, MapDoc, Px } from '../types';

const W = 420, H = 320;
type Paint = (x: number, y: number) => [number, number, number];
const make = (f: Paint, w = W, h = H): Raster => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y), i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; } return { w, h, data }; };
const at = (r: Raster, x: number, y: number) => Array.from(r.data.slice((y * r.w + x) * 4, (y * r.w + x) * 4 + 3));
/** A print: a green park, a blue lake, a grey road and black lettering on white. */
const print: Paint = (x, y) => {
  if (x > 40 && x < 180 && y > 40 && y < 150) return [120, 170, 50];
  if (x > 220 && x < 360 && y > 180 && y < 280) return [110, 190, 230];
  if (y > 200 && y < 210 && x < 200) return [120, 120, 125];
  if (x > 250 && x < 253 && y > 40 && y < 120) return [10, 10, 10];
  return [255, 255, 255];
};
/** The same behind glass in the shade, with a patchy reflection whose place depends on where one stands. */
const photo = (shift: number) => make((x, y) => { const c = print(x, y), g = Math.sin((x + shift) / 17) + Math.sin((y + shift * 0.7) / 13) > 0.7 ? 60 : 0, k = 0.5 + (0.15 * x) / W; return [c[0] * k + g, c[1] * k + g, c[2] * k + g * 1.05]; });
const miss = (r: Raster) => { let t = 0; for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) { const c = print(x, y), q = at(r, x, y); t += Math.abs(c[0] - q[0]) + Math.abs(c[1] - q[1]) + Math.abs(c[2] - q[2]); } return t / ((H - 8) * (W - 8) * 3); };

describe('clean prints', () => {
  test('one photo: reflections go, paper is pure white, inks stay', () => {
    const c = cleanPrint(photo(0), false);
    expect(miss(photo(0))).toBeGreaterThan(70);
    expect(miss(c)).toBeLessThan(22);
    let white = 0, n = 0;
    for (let y = 5; y < 35; y++) for (let x = 5; x < W - 5; x++) { n++; if (at(c, x, y).every((v) => v === 255)) white++; }
    expect(white / n).toBeGreaterThan(0.97);
    expect(at(c, 100, 100)[1]).toBeGreaterThan(at(c, 100, 100)[2] + 60); // still green
  });
  test('more angles help further', () => {
    const same = { h: [1, 0, 0, 0, 1, 0, 0, 0, 1], inliers: 99, spread: 1 } as never;
    const merged = mergeAngles(photo(0), [40, 85].map((s) => ({ raster: photo(s), reg: same })));
    expect(miss(cleanPrint(merged, false))).toBeLessThan(miss(cleanPrint(photo(0), false)));
  });
  // Brushed metal: darker than the red printed on it, grainy, with a sheen across it.
  const metal = make((x, y) => {
    const sheen = 0.8 + 0.25 * Math.sin(x / 90), grain = ((x * 7 + y * 131) % 9) - 4;
    if ((x > 60 && x < 64) || (y > 100 && y < 103) || (x > 300 && x < 303) || (y > 250 && y < 253)) return [22, 20, 20];
    if (x > 120 && x < 200 && y > 150 && y < 200) return [165 * sheen, 38 * sheen, 52 * sheen];
    return [104 * sheen + grain, 98 * sheen + grain, 90 * sheen + grain];
  });
  test('bare metal is not a black board, and turns white', () => {
    expect(isDark(metal)).toBe(false);
    const c = cleanPrint(metal);
    let white = 0, n = 0;
    for (let y = 110; y < 145; y++) for (let x = 70; x < 290; x++) { n++; if (Math.min(...at(c, x, y)) > 235) white++; }
    expect(white / n).toBeGreaterThan(0.97);
    expect(at(c, 62, 200)[0]).toBeLessThan(90);
  });
  test('red on metal stays red and does not turn pink', () => {
    const [r, g, b] = at(cleanPrint(metal), 160, 175);
    expect(r).toBeGreaterThan(180);
    expect(Math.max(g, b)).toBeLessThan(0.45 * r);
  });
  test('a photo a few pixels out of place does not double the lines', () => {
    const near = { h: [1, 0, 3, 0, 1, -2, 0, 0, 1], inliers: 99, spread: 1 } as never;
    const m = mergeAngles(photo(0), [{ raster: photo(60), reg: near }]);
    const dark = (r: Raster) => { let k = 0; for (let x = 235; x < 268; x++) if (at(r, x, 80)[1] < 90) k++; return k; };
    expect(dark(cleanPrint(m, false))).toBeLessThanOrEqual(4);
  });
  test('white on black comes out as black on white', () => {
    const board = make((x, y) => { const glow = 40 + (60 * y) / H, line = (x > 60 && x < 63) || (y > 100 && y < 103) || (y > 220 && y < 223); const v = line ? glow + 130 : glow; return [v, v, v]; });
    const c = cleanPrint(board, true);
    expect(at(c, 200, 160)).toEqual([255, 255, 255]);
    expect(at(c, 200, 290)).toEqual([255, 255, 255]);
    expect(at(c, 61, 160)[0]).toBeLessThan(90);
  });
});

describe('leaving out what is not the plan', () => {
  const box = (x: number, y: number, a: number, b: number, c: number, d: number) => (x >= a && x <= c && y >= b && y <= d) && (x < a + 3 || x > c - 3 || y < b + 3 || y > d - 3);
  const sheet = make((x, y) => (box(x, y, 40, 60, 330, 280) || box(x, y, 150, 150, 170, 170) || box(x, y, 60, 15, 160, 32) || box(x, y, 370, 100, 410, 200) || y > H - 4 ? [0, 0, 0] : [255, 255, 255]));
  test('the plan is kept with what is inside it; title, legend and frame turn white', () => {
    const p = planParts(sheet), out = keepParts(sheet, p);
    expect(p.parts.filter((q) => q.keep)).toHaveLength(1);
    expect(p.parts.length).toBeGreaterThanOrEqual(3);
    expect(out.w).toBeLessThan(320);
    expect(out.h).toBeLessThan(250);
    const dx = p.parts[0].box.x0; // the pillar inside survives
    let ink = 0;
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] < 100) ink++;
    expect(dx).toBeLessThan(45);
    expect(ink).toBeGreaterThan(2 * (290 + 220) * 3 * 0.9);
  });
  test('a tap brings a part back', () => {
    const p = planParts(sheet), i = partAt(p, 390, 150);
    expect(p.parts[i].keep).toBe(false);
    p.parts[i].keep = true;
    expect(keepParts(sheet, p).w).toBeGreaterThan(360);
  });
});

describe('PDF', () => {
  const doc = { id: 'a1', name: 'Funan: Floor 1 (north) 福南', kind: 'floorplan', image: 'x', width: W, height: H, nodes: [], edges: [], createdAt: 3, folder: 'f',
    controlPoints: [{ id: 'p', px: { x: 10, y: 10 }, geo: { lat: 1.291, lng: 103.849 } }, { id: 'q', px: { x: 400, y: 300 }, geo: { lat: 1.2902, lng: 103.8501 } }] } as MapDoc;
  const raster = make((x, y) => { const c = print(x, y); return c[0] === 255 ? [252, 250, 253] : c; });
  const pdf = writePdf([{ map: doc, raster }], [doc], { app: 'mapmaker', version: 1, savedAt: 9, folders: [{ id: 'f', name: 'Funan' }], maps: [doc] }, () => 'Credit (here)');
  test('comes back whole, with paper pure white', () => {
    const r = readPdf(pdf), q = r.pictures.get('a1')!;
    expect(r.backup.maps[0]).toEqual(doc);
    expect(r.backup.folders).toEqual([{ id: 'f', name: 'Funan' }]);
    expect([q.w, q.h]).toEqual([W, H]);
    expect(at(q, 300, 20)).toEqual([255, 255, 255]);
    expect(at(q, 100, 100)).toEqual([120, 170, 50]);
  });
  test('is well formed: every object is where the index says', () => {
    const text = Buffer.from(pdf).toString('latin1'), xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.startsWith('%PDF-1.7')).toBe(true);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const rows = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)];
    rows.forEach((m, i) => expect(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(text).toContain('/Subtype /GEO');
  });
  test('says so when it is some other PDF', () => {
    expect(() => readPdf(Buffer.from('%PDF-1.4 something else'))).toThrow(/not made by Mapmaker/);
    expect(() => readPdf(Buffer.from('hello'))).toThrow(/not made by Mapmaker/);
  });
});

test('ground-floor walls are pulled onto the real outline, and only near ones', () => {
  const pin = (id: string, px: Px): ControlPoint => ({ id, px, geo: pxToGeo(truth, px) });
  const truth = fitGeoRef([{ id: 'o', px: { x: 200, y: 200 }, geo: { lat: 1.29, lng: 103.85 } }], { north: 0.4, metersPerPx: 0.2 })!;
  const ref = fitGeoRef([pin('auto0', { x: 0, y: 0 }), pin('auto1', { x: 400, y: 0 }), pin('auto2', { x: 0, y: 400 })])!;
  // The plan has its right wall 10 px too far in, and leaves out a deep recess the real building has.
  const plan: Px[] = [{ x: 50, y: 50 }, { x: 340, y: 50 }, { x: 340, y: 350 }, { x: 50, y: 350 }];
  const real: Px[] = [{ x: 50, y: 50 }, { x: 350, y: 50 }, { x: 350, y: 350 }, { x: 220, y: 350 }, { x: 220, y: 250 }, { x: 180, y: 250 }, { x: 180, y: 350 }, { x: 50, y: 350 }, { x: 50, y: 50 }];
  const s = stretchToOutline(plan, real.map((p) => pxToGeo(truth, p)), ref, 400, 400)!, bent = withTies(s.pins, s.reach, s.noise)!;
  const right = geoToPx(bent, pxToGeo(truth, { x: 350, y: 200 })), left = geoToPx(bent, pxToGeo(truth, { x: 50, y: 200 }));
  expect(Math.abs(right.x - 340)).toBeLessThan(2.5);
  expect(Math.abs(left.x - 50)).toBeLessThan(2.5);
  expect(s.share).toBeLessThan(1);
});
