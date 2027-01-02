import { cleaner, cleanPrint, shine } from './clean';
import { applyH, boardShape, H, homography, invertH, rectifiedSize, warp } from './homography';
import { bareBeyond, boardOutline } from './cutout';
import type { Recognised } from './known';
import { findBoard, keptBox, legendPieces, Parts, planParts, ringParts, shows, stackLegend } from './plan';
import { encodePng, pngWriter } from './png';
import { findYouAreHere, isDark, Raster } from './raster';
import { findRing, ringOf } from './ring';
import { squareByCircle } from './round';
import type { Px } from './types';
import { findUpright, frameOf, moved, straightLines } from './upright';
import { Fill, fillAreas } from './fill';
import { Inks, paint, readInks } from './parkColours';
import { drawnLarger, settle, Tones } from './tones';

/**
 * From a photo to a map, by itself: straighten, find the board, take out reflections and shade, whiten the paper, and
 * tell the map from its legend. Done twice: first on a small copy, in a second or two, to be looked at and put right; then,
 * the way it was agreed, on the photo at its full sharpness.
 */
type Box = { x0: number; y0: number; x1: number; y1: number };
/** Part of the photo as pixels: `k` photo pixels to one of these, starting at (x, y) of the photo. */
export type Piece = { raster: Raster; x: number; y: number; k: number };
/** Reads a part of the photo, with at most this many pixels in all. */
export type Reader = (box: Box, most: number, note?: (share: number) => void) => Promise<Piece>;

export type Corners = { quad: Px[]; openBottom?: boolean; /** Width over height, where it is known better than the photo tells. */ aspect?: number };
export type Settings = {
  width: number; height: number; lens?: number; indoor: boolean;
  /** Corners placed by hand, in photo pixels. */ corners?: Corners;
  /** Already square-on: leave its shape alone. */ flat?: boolean;
  /** Does not shine: reflections are not looked for. */ matte?: boolean;
  /** Leave a park map in the photo's own colours. */ asPhoto?: boolean;
  /** Keep what is around the board, and around the circle a map is drawn in. */ whole?: boolean;
  /** A picture joined from several photos: their outlines on it, if they leave parts of it bare. */ cover?: Px[][];
  /** Most pixels of the final picture. */ most?: number;
 
};
export type Look = {
  settings: Settings;
  /** Photo pixels to pixels of the small copy. */ h: H;
  /** The straightened photo before and after cleaning, small. */ plain: Raster; clean: Raster;
  parts: Parts;
  dark: boolean;
  /** How it was straightened: by hand, by its lines, by its circle, not needing it, or not possible to tell. */ how: 'hand' | 'known' | 'lines' | /** By the circle the map is drawn in. */ 'circle' | 'flat' | 'unsure';
  /** Degrees it was turned by. */ tilt: number;
  /** The published map it was recognised as (see known.ts), and that map's set of colours. */ known?: { name: string; set?: string };
  /** Share of the board hidden under a reflection, 0 to 1. */ shine: number;
  /** The board's own outline, if it was cut out of its surroundings. */ cut?: Px[];
};
/** What is known as soon as the photo is straight, before it is cleaned. */
export type Straight = Pick<Look, 'h' | 'plain' | 'how' | 'tilt' | 'known' | 'cut'>;

const SMALL = 1500, SMALL_AREA = 2.4e6;
/** What the app's own engine can hold and still be done within a minute or so: the full picture of a 12-megapixel camera. The phone's browser engine takes twice that (see engine/). */
export const MOST = 12.5e6;
/** Longest side: pictures over 100 MB in memory are refused by Android. */
const LONGEST = 6000;

export const times = (a: H, b: H): H => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));
const scaled = (k: number, x = 0, y = 0): H => [k, 0, x, 0, k, y, 0, 0, 1];

/** Paints what lies outside the photo in the board's own colour, and says where that is. */
function fillBlank(r: Raster): Uint8Array | null {
  const d = r.data, n = r.w * r.h, blank = new Uint8Array(n);
  let any = false;
  for (let p = 0, i = 3; p < n; p++, i += 4) if (!d[i]) { blank[p] = 1; any = true; }
  if (!any) return null;
  const mid = [0, 1, 2].map((c) => { const v: number[] = []; for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 3]) v.push(d[i + c]); v.sort((a, b) => a - b); return v[v.length >> 1] ?? 255; });
  for (let p = 0, i = 0; p < n; p++, i += 4) if (blank[p]) { d[i] = mid[0]; d[i + 1] = mid[1]; d[i + 2] = mid[2]; d[i + 3] = 255; }
  return blank;
}

/** Marks as empty what none of the joined photos shows, and the last few pixels along their rims. `on`: from the joined picture to this one. */
function bareOut(r: Raster, on: H, cover?: Px[][]): Raster {
  if (!cover) return r;
  const { w, h, data } = r, seen = new Uint8Array(w * h);
  for (const quad of cover) {
    const q = quad.map((p) => applyH(on, p)), mx = q.reduce((t, p) => t + p.x, 0) / 4, my = q.reduce((t, p) => t + p.y, 0) / 4;
    const c = q.map((p) => { const d = Math.hypot(p.x - mx, p.y - my) || 1, t = Math.max(0, 1 - 4 / d); return { x: mx + (p.x - mx) * t, y: my + (p.y - my) * t }; });
    for (let y = Math.max(0, Math.floor(Math.min(...c.map((p) => p.y)))); y < Math.min(h, Math.max(...c.map((p) => p.y))); y++) {
      const xs: number[] = [];
      for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], Y = y + 0.5; if (a.y > Y !== b.y > Y) xs.push(a.x + ((Y - a.y) / (b.y - a.y)) * (b.x - a.x)); }
      if (xs.length > 1) seen.fill(1, y * w + Math.max(0, Math.min(w, Math.ceil(Math.min(...xs) - 0.5))), y * w + Math.max(0, Math.min(w, Math.floor(Math.max(...xs) + 0.5))));
    }
  }
  for (let p = 0; p < seen.length; p++) if (!seen[p]) data[p * 4 + 3] = 0;
  return r;
}

/** The part of the photo a box of the straightened picture comes from. */
function source(back: H, w: number, h: number, W: number, H_: number): Box {
  const c = [[0, 0], [w / 2, 0], [w, 0], [w, h / 2], [w, h], [w / 2, h], [0, h], [0, h / 2]].map(([x, y]) => applyH(back, { x, y }));
  const x0 = Math.max(0, Math.floor(Math.min(...c.map((p) => p.x)) - 3)), y0 = Math.max(0, Math.floor(Math.min(...c.map((p) => p.y)) - 3));
  return { x0, y0, x1: Math.min(W, Math.ceil(Math.max(...c.map((p) => p.x)) + 3)), y1: Math.min(H_, Math.ceil(Math.max(...c.map((p) => p.y)) + 3)) };
}
/** Photo pixels to one pixel of the straightened picture, at its middle. */
function fineness(back: H, w: number, h: number): number {
  const a = applyH(back, { x: w / 2, y: h / 2 }), b = applyH(back, { x: w / 2 + 1, y: h / 2 }), c = applyH(back, { x: w / 2, y: h / 2 + 1 });
  return Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - a.x, c.y - a.y));
}
const draw = (p: Piece, back: H, w: number, h: number) => warp(p.raster, times(scaled(1 / p.k, -p.x / p.k, -p.y / p.k), back), w, h, false);

/** The first look: straightened, cleaned, and sorted into map, legend and leftovers. */
export async function lookAt(read: Reader, s: Settings, pause: () => Promise<void> = async () => {}, recognise?: (r: Raster, k: number) => Promise<Recognised | null>, onStraight?: (s: Straight) => void): Promise<Look> {
  const { width: W, height: H_, indoor } = s, whole = { x0: 0, y0: 0, x1: W, y1: H_ }, all = await read(whole, SMALL_AREA);
  await pause();
  let h: H = [1, 0, 0, 0, 1, 0, 0, 0, 1], box: Box = whole, how: Look['how'] = 'unsure', tilt = 0;
  const found = !s.corners && !indoor && recognise ? await recognise(all.raster, all.k) : null;
  if (found) {
    // Its sheet is known to the millimetre. What lies outside the photo is left off.
    const w = rectifiedSize(found.quad).w, t = w / found.aspect, m = homography(found.quad, [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: t }, { x: 0, y: t }])!;
    const rim = [[0, 0], [W, 0], [W, H_], [0, H_]].map(([x, y]) => applyH(m, { x, y })), ahead = [[0, 0], [W, 0], [W, H_], [0, H_]].every(([x, y]) => (m[6] * x + m[7] * y + 1) * (m[6] * found.quad[0].x + m[7] * found.quad[0].y + 1) > 0);
    h = m; how = 'known'; box = { x0: 0, y0: 0, x1: w, y1: t };
    if (ahead) box = { x0: Math.max(0, Math.min(...rim.map((p) => p.x))), y0: Math.max(0, Math.min(...rim.map((p) => p.y))), x1: Math.min(w, Math.max(...rim.map((p) => p.x))), y1: Math.min(t, Math.max(...rim.map((p) => p.y))) };
  } else if (s.corners) {
    const b = s.corners.aspect ? { quad: s.corners.quad, aspect: s.corners.aspect } : boardShape(s.corners.quad, W, H_, s.lens, s.corners.openBottom);
    if (!b) throw new Error('Those corners cannot be straightened. Place them on the four corners of the map, in order.');
    const w = rectifiedSize(b.quad).w, t = w / b.aspect, m = homography(b.quad, [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: t }, { x: 0, y: t }]);
    if (!m) throw new Error('Those corners cannot be straightened. Place them on the four corners of the map, in order.');
    h = m; box = { x0: 0, y0: 0, x1: w, y1: t }; how = 'hand';
  } else {
    // In the photo's own pixels, so that the lens fits.
    const lines = straightLines(all.raster).filter((l) => !alongRim(l, all.k, s.cover)).map((l) => ({ a: { x: l.a.x * all.k, y: l.a.y * all.k }, b: { x: l.b.x * all.k, y: l.b.y * all.k }, len: l.len * all.k }));
    const u = s.flat ? null : findUpright(lines, W, H_, s.lens);
    await pause();
    let seen = all.raster, now = lines, blank: Uint8Array | null = null, k = all.k;
    // A park sign's roads run every way; only a photo full of the board's own lines can be trusted to say how it was held.
    if (u && u.sure && (indoor || u.square > 0.62)) {
      tilt = Math.hypot(u.yaw, u.pitch, u.roll);
      how = tilt < 0.4 ? 'flat' : 'lines';
      const f = how === 'lines' ? frameOf(u.h, whole, 1600) : null;
      if (f) {
        h = f.h; seen = bareOut(draw(all, invertH(f.h), f.w, f.h2), h, s.cover); blank = fillBlank(seen); now = moved(lines, f.h); k = 1;
        box = { x0: 0, y0: 0, x1: f.w, y1: f.h2 };
      }
    } else if (s.flat || (u && u.square > 0.75 && Math.hypot(u.yaw, u.pitch, u.roll) < 1.5)) how = 'flat';
    if (!indoor && how === 'unsure' && !s.cover) {
      const e = findRing(all.raster, 0.55), c = e && squareByCircle({ ...e, cx: e.cx * all.k, cy: e.cy * all.k, a: e.a * all.k, b: e.b * all.k }, W, H_, s.lens, lines), f = c && frameOf(c.h, whole, 1600);
      if (f) { how = 'circle'; tilt = c.tilt; h = f.h; box = { x0: 0, y0: 0, x1: f.w, y1: f.h2 }; }
      await pause();
    }
    if (indoor && how !== 'unsure') {
      const b = findBoard(seen, now.map((l) => ({ a: { x: l.a.x / k, y: l.a.y / k }, b: { x: l.b.x / k, y: l.b.y / k } })), blank ? (p) => !!blank![p] : undefined);
      if (b) { const m = 0.004 * Math.max(b.x1 - b.x0, b.y1 - b.y0); box = { x0: (b.x0 + m) * k, y0: (b.y0 + m) * k, x1: (b.x1 - m) * k, y1: (b.y1 - m) * k }; }
    }
  }
  await pause();
  // The same view again, only of the board, as sharp as the photo allows up to the size of the small copy.
  let w = box.x1 - box.x0, t = box.y1 - box.y0;
  const base = times(invertH(h), scaled(1, box.x0, box.y0)), grow = Math.min(fineness(base, w, t), SMALL / Math.max(w, t));
  h = times(scaled(grow, -box.x0 * grow, -box.y0 * grow), h); w = Math.max(2, Math.round(w * grow)); t = Math.max(2, Math.round(t * grow));
  const back = invertH(h), piece = await read(source(back, w, t, W, H_), SMALL_AREA), plain = bareOut(draw(piece, back, w, t), h, s.cover);
  // A board that could not be straightened may stand among trees, or have a shape of its own.
  const cut = !indoor && how === 'unsure' && !s.whole && !s.cover ? boardOutline(plain) ?? undefined : undefined;
  if (cut) bareBeyond(plain, cut);
  const blank = fillBlank(plain), known = found ? { name: found.name, set: found.set } : undefined;
  onStraight?.({ h, plain, how, tilt, known, cut });
  await pause();
  const dark = isDark(plain), clean = cleanPrint(plain, dark, { matte: s.matte, pale: !indoor });
  if (blank) whiten(clean, blank);
  await pause();
  const e = indoor || s.whole ? null : findRing(plain) ?? findRing(clean);
  await pause();
  const parts = e ? ringParts(clean, ringOf({ ...e, a: e.a * 1.004, b: e.b * 1.004 }, 240)) : planParts(clean, !indoor);
  if (!parts.parts.length) throw new Error('Nothing was left after cleaning. The picture may be too dark or blurred.');
  return { settings: s, h, plain, clean, parts, dark, how, tilt, shine: dark || s.matte ? 0 : shine(plain, !indoor), known, cut };
}

/** White wherever the photo did not reach, and a few pixels further, where its edge shows. */
function whiten(r: Raster, blank: Uint8Array) {
  const { w, h, data } = r, R = 4;
  for (let y = 0; y < h; y++) for (let x = 0, p = y * w; x < w; x++, p++) if (blank[p] || blank[y * w + Math.min(w - 1, x + R)] || blank[y * w + Math.max(0, x - R)] || blank[Math.min(h - 1, y + R) * w + x] || blank[Math.max(0, y - R) * w + x]) data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 255;
}

/** The rim of a joined photo is a straight line too, and says nothing about the board. */
function alongRim(l: { a: Px; b: Px }, k: number, cover?: Px[][]): boolean {
  const off = (p: Px, a: Px, b: Px) => Math.abs((b.x - a.x) * (a.y - p.y * k) - (a.x - p.x * k) * (b.y - a.y)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
  return !!cover?.some((q) => q.some((a, i) => { const b = q[(i + 1) % 4]; return off(l.a, a, b) < 6 * k && off(l.b, a, b) < 6 * k; }));
}

export type Drawn = { map: { png: Uint8Array; w: number; h: number }; legend: { png: Uint8Array; w: number; h: number } | null; /** A floor plan's outer wall, on `map`. */ outline?: Px[]; /** Where "You are here" points on it. */ here?: Px; /** From a pixel of the look to one of `map`: (p - at) * k. */ from: { x: number; y: number; k: number }; /** The map's part before cleaning, small: roads and signs are easier to find on it. */ plain: Raster };

/** How many times finer than the small copy the photo is, within what the phone can hold. */
export function finest(l: Look, box: Box): number {
  const w = box.x1 - box.x0, h = box.y1 - box.y0, back = invertH(l.h), f = fineness(times(back, scaled(1, box.x0, box.y0)), w, h);
  return Math.max(1, Math.min(f, LONGEST / Math.max(w, h), Math.sqrt((l.settings.most ?? MOST) / (w * h))));
}

/** The straightened photo, or a part of it, `g` times larger than the small copy, cleaned; handed over a strip at a time. */
async function strips(read: Reader, l: Look, box: Box, g: number, each: (data: Uint8ClampedArray, y: number, rows: number) => void, pause: () => Promise<void>, note: (share: number) => void): Promise<void> {
  const w = Math.round((box.x1 - box.x0) * g), h = Math.round((box.y1 - box.y0) * g), s = l.settings;
  const back = times(invertH(l.h), times(scaled(1, box.x0, box.y0), scaled(1 / g))), piece = await read(source(back, w, h, s.width, s.height), 1.15 * (s.most ?? MOST), (v) => note(0.35 * v));
  // Straightened a strip at a time as well, so that the screen stays alive.
  const flat: Raster = { w, h, data: new Uint8ClampedArray(w * h * 4) }, N = 160;
  for (let y = 0; y < h; y += N) { const n = Math.min(N, h - y); flat.data.set(draw(piece, times(back, scaled(1, 0, y)), w, n).data, y * w * 4); note(0.35 + (0.25 * (y + n)) / h); await pause(); }
  piece.raster = { w: 1, h: 1, data: new Uint8ClampedArray(4) }; // let go of the photo
  bareOut(flat, invertH(back), s.cover);
  if (l.cut) bareBeyond(flat, l.cut, g, box.x0, box.y0);
  const blank = fillBlank(flat), white = (out: Uint8ClampedArray, y0: number, n: number) => { if (blank) for (let p = y0 * w, i = 0; i < n * w * 4; p++, i += 4) if (blank[p]) out[i] = out[i + 1] = out[i + 2] = 255; };
  await pause();
  if (l.dark) {
    const c = cleanPrint(flat, true);
    await pause();
    for (let y = 0; y < h; y += N) { const n = Math.min(N, h - y), out = c.data.slice(y * w * 4, (y + n) * w * 4) as Uint8ClampedArray; white(out, y, n); each(out, y, n); note(0.7 + (0.3 * (y + n)) / h); await pause(); }
    return;
  }
  const c = cleaner(flat, { matte: s.matte, pale: !s.indoor });
  await pause();
  for (let y = 0; y < h; y += N) { const n = Math.min(N, h - y), out = new Uint8ClampedArray(n * w * 4); c.strip(y, y + n, out, 0); white(out, y, n); each(out, y, n); note(0.65 + (0.35 * (y + n)) / h); await pause(); }
}

/** The straightened photo as it is, sharper than the look: to work on while the final picture is made. Same view, `k` times as large. */
export async function drawStraight(read: Reader, l: Look, most: number, pause: () => Promise<void> = async () => {}): Promise<Raster> {
  const box = { x0: 0, y0: 0, x1: l.clean.w, y1: l.clean.h }, g = Math.min(finest(l, box), Math.max(1, Math.sqrt(most / (box.x1 * box.y1)))), w = Math.round(box.x1 * g), h = Math.round(box.y1 * g), s = l.settings;
  const back = times(invertH(l.h), scaled(1 / g)), piece = await read(source(back, w, h, s.width, s.height), 1.15 * most), flat: Raster = { w, h, data: new Uint8ClampedArray(w * h * 4) }, N = 160;
  for (let y = 0; y < h; y += N) { const n = Math.min(N, h - y); flat.data.set(draw(piece, times(back, scaled(1, 0, y)), w, n).data, y * w * 4); await pause(); }
  bareOut(flat, invertH(back), s.cover);
  if (l.cut) bareBeyond(flat, l.cut, g);
  fillBlank(flat);
  return flat;
}

/** The printed colours of a park map, if it is one of NParks'. Only what is kept as map counts. */
export function inksOf(l: Look): Inks | null {
  let i = inkCache.get(l.parts);
  if (i === undefined || l.settings.asPhoto) inkCache.set(l.parts, (i = findInks(l)));
  return i;
}
const inkCache = new WeakMap<Parts, Inks | null>();
/** What each printed area of the map is, on the small copy. */
function fillOf(l: Look, inks: Inks, box: Box): Fill {
  const had = fills.get(inks), f = had ?? fillAreas(cut(l.plain, box), cut(l.clean, box), inks);
  if (!had) fills.set(inks, f);
  return f;
}
const fills = new WeakMap<Inks, Fill>();
function findInks(l: Look): Inks | null {
  const box = l.settings.indoor || l.settings.asPhoto || l.dark ? null : keptBox(l.parts, l.clean.w, l.clean.h);
  if (!box) return null;
  const r = cut(l.clean, box), x0 = Math.floor(box.x0), y0 = Math.floor(box.y0), i = readInks(r, (p) => shows(l.parts, (p % r.w) + x0, ((p / r.w) | 0) + y0), l.known?.set);
  return i.set ? i : null;
}

/** The final picture and its legend, as sharp as the photo. */
export async function drawIt(read: Reader, l: Look, pause: () => Promise<void> = async () => {}, note: (share: number) => void = () => {}): Promise<Drawn> {
  const box = keptBox(l.parts, l.clean.w, l.clean.h);
  if (!box) throw new Error('Nothing is marked as the map. Tap at least one part.');
  // The legend is drawn along with the map, so the area has to hold both.
  const area = { ...box };
  for (const p of legendPieces(l.parts)) { area.x0 = Math.min(area.x0, p.x); area.y0 = Math.min(area.y0, p.y); area.x1 = Math.max(area.x1, p.x + p.w); area.y1 = Math.max(area.y1, p.y + p.h); }
  area.x1 = Math.min(area.x1, l.clean.w); area.y1 = Math.min(area.y1, l.clean.h);
  const g = finest(l, area), bx = Math.round((box.x0 - area.x0) * g), by = Math.round((box.y0 - area.y0) * g), w = Math.round((box.x1 - box.x0) * g), h = Math.min(Math.round((box.y1 - box.y0) * g), Math.round((area.y1 - area.y0) * g) - by);
  const inks = inksOf(l), ink = l.settings.indoor || !!inks, png = ink ? null : pngWriter(w, h), whole: Raster | null = ink ? { w, h, data: new Uint8ClampedArray(w * h * 4) } : null, W = Math.round((area.x1 - area.x0) * g), ox = Math.round(area.x0 * g), oy = Math.round(area.y0 * g);
  const key = legendPieces(l.parts, g).map((p) => ({ ...p, r: { w: p.w, h: p.h, data: new Uint8ClampedArray(p.w * p.h * 4).fill(255) } }));
  await strips(read, l, area, g, (data, y, rows) => {
    const from = Math.max(y, by), to = Math.min(y + rows, by + h);
    if (to > from) {
      const out = new Uint8ClampedArray((to - from) * w * 4).fill(255);
      for (let Y = from, o = 0; Y < to; Y++) for (let x = 0, i = ((Y - y) * W + bx) * 4; x < w; x++, i += 4, o += 4) {
        if ((data[i] & data[i + 1] & data[i + 2]) === 255 || !shows(l.parts, x + bx + area.x0 * g, Y + area.y0 * g, g)) continue;
        out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2];
      }
      if (whole) (whole.data as Uint8ClampedArray).set(out, (from - by) * w * 4); else png!.add(out, to - from);
    }
    for (const p of key) for (let Y = Math.max(y, p.y - oy); Y < Math.min(y + rows, p.y - oy + p.h); Y++) for (let x = 0; x < p.w; x++) {
      const X = p.x - ox + x, i = ((Y - y) * W + X) * 4, o = ((Y - (p.y - oy)) * p.w + x) * 4;
      if (X < 0 || X >= W || !shows(l.parts, X + ox, Y + oy, g, 'legend')) continue;
      p.r.data[o] = data[i]; p.r.data[o + 1] = data[i + 1]; p.r.data[o + 2] = data[i + 2];
    }
  }, pause, (v) => note(ink ? 0.75 * v : v));
  const plainKey = stackLegend(key), legend = plainKey && inks ? await repaint(plainKey, inks, pause) : plainKey, map = whole ? await finish(whole, pause, (v) => note(0.75 + 0.25 * v), inks, inks && fillOf(l, inks, box)) : { png: png!.done(), w, h, s: 1, outline: undefined };
  let here: Px | undefined;
  if (whole && l.settings.indoor) { const m = findYouAreHere(cut(l.clean, box)); if (m) here = { x: m.tip.x * g * map.s, y: m.tip.y * g * map.s }; }
  return { map, from: { x: area.x0 + bx / g, y: area.y0 + by / g, k: g * map.s }, outline: map.outline, here, legend: legend && { png: encodePng(legend), w: legend.w, h: legend.h }, plain: cut(l.plain, box) };
}

const repaint = async (r: Raster, inks: Inks, pause: () => Promise<void>): Promise<Raster> => { const t = await paint(r, inks, 1, pause); return { w: t.w, h: t.h, data: t.strip(0, t.h) }; };

/** The last touch, `s` times as large: a park map in its printed colours (see parkColours.ts), or a floor plan (see tones.ts) and its outer wall. */
export async function finish(r: Raster, pause: () => Promise<void> = async () => {}, note: (share: number) => void = () => {}, inks: Inks | null = null, fill: Fill | null = null): Promise<{ png: Uint8Array; w: number; h: number; s: number; outline?: Px[] }> {
  await pause();
  const t = inks ? { ...(await paint(r, inks, drawnLarger(r.w, r.h), pause, fill)), outline: null } : await settle(r, undefined, pause), png = pngWriter(t.w, t.h);
  for (let y = 0; y < t.h; y += 200) { note(0.4 + (0.6 * y) / t.h); await pause(); const n = Math.min(200, t.h - y); png.add(t.strip(y, y + n), n); }
  return { png: png.done(), w: t.w, h: t.h, s: t.s, outline: t.outline?.map((p) => ({ x: p.x * t.s, y: p.y * t.s })) };
}

/** The small copy the way the final picture will look: the map with its last touch, the legend and what is left out as they are. */
export async function preview(l: Look, pause: () => Promise<void> = async () => {}, found?: (walls: Px[] | null) => void): Promise<Raster> {
  const inks = inksOf(l), box = l.settings.indoor || inks ? keptBox(l.parts, l.clean.w, l.clean.h) : null;
  if (!box) return l.clean;
  const r = cut(l.clean, box), out: Raster = { w: l.clean.w, h: l.clean.h, data: l.clean.data.slice() as Uint8ClampedArray }, x0 = Math.floor(box.x0), y0 = Math.floor(box.y0), mine = new Uint8Array(r.w * r.h), d = r.data as Uint8ClampedArray;
  for (let y = 0, p = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, p++) if (shows(l.parts, x + x0, y + y0)) mine[p] = 1; else d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = 255;
  const done = inks ? await paint(r, inks, 1, pause, fillOf(l, inks, box)) : await settle(r, 1, pause), t = done.strip(0, r.h);
  if (!inks) found?.((done as Tones).outline?.map((p) => ({ x: p.x + x0, y: p.y + y0 })) ?? null);
  for (let y = 0, p = 0; y < r.h; y++) for (let x = 0; x < r.w; x++, p++) if (mine[p]) (out.data as Uint8ClampedArray).set(t.subarray(p * 4, p * 4 + 3), ((y + y0) * out.w + x + x0) * 4);
  return out;
}

/** The whole sheet as clean pixels, for cutting it into floors. `g` = how much larger than the small copy it came out. */
export async function drawSheet(read: Reader, l: Look, pause: () => Promise<void> = async () => {}, note: (share: number) => void = () => {}): Promise<{ clean: Raster; g: number }> {
  const box = { x0: 0, y0: 0, x1: l.clean.w, y1: l.clean.h }, g = finest(l, box), w = Math.round(box.x1 * g), h = Math.round(box.y1 * g), out: Raster = { w, h, data: new Uint8ClampedArray(w * h * 4) };
  await strips(read, l, box, g, (data, y) => { (out.data as Uint8ClampedArray).set(data, y * w * 4); }, pause, note);
  return { clean: out, g };
}

const cut = (r: Raster, b: Box): Raster => {
  const x0 = Math.floor(b.x0), y0 = Math.floor(b.y0), w = Math.min(r.w, Math.ceil(b.x1)) - x0, h = Math.min(r.h, Math.ceil(b.y1)) - y0, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(r.data.subarray(((y0 + y) * r.w + x0) * 4, ((y0 + y) * r.w + x0 + w) * 4), y * w * 4);
  return { w, h, data };
};
