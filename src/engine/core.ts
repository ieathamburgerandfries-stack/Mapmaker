import jpeg from 'jpeg-js';

import { cleanPrint } from '../lib/clean';
import type { Building } from '../lib/footprint';
import { fitGeoRef, GeoRef, withTies } from '../lib/georef';
import { crop, H, invertH, warp } from '../lib/homography';
import { KnownMap, recognise } from '../lib/known';
import { join, Photo, tellApart, together } from '../lib/join';
import { placeByRoads, RoadFit } from '../lib/junctions';
import { legendPieces, Parts, stackLegend } from '../lib/plan';
import { encodePng, pngWriter } from '../lib/png';
import { Park, ParkFit, placeByParks, surePark, withRoads } from '../lib/parks';
import { drawIt, drawSheet, drawStraight, finish, inksOf, Look, lookAt, preview, Reader, Settings, Straight } from '../lib/prepare';
import { buildingOutline, findYouAreHere, lightLines, Raster } from '../lib/raster';
import { OnPath, placeByPath } from '../lib/pathplace';
import { OnStreets, placeByStreets, RoadsAs, World } from '../lib/roadslide';
import { bareBeyond } from '../lib/cutout';
import { findRing, ringOf } from '../lib/ring';
import { Placement, placeByShape } from '../lib/slide';
import { squareByRoads, Squared } from '../lib/square';
import type { ControlPoint, LatLng, Px } from '../lib/types';

/**
 * All the heavy work on pictures, as a few operations that take and give plain data. That way they can run where they
 * run best: in the browser engine that every phone has (see engine/index.ts), or right here if that is not to be had.
 */
export type PhotoRef = { uri: string; width: number; height: number };
export type Host = {
  photo(p: PhotoRef, most: number): Promise<Reader>;
  /** From the internet. */ get(url: string): Promise<Uint8Array>;
  buildings(at: LatLng, radius: number): Promise<Building[]>;
  pause(): Promise<void>;
  /** A quicker way to a JPEG than the one written in JavaScript. */ jpeg?(r: Raster, quality: number): Promise<Uint8Array | null>;
  /** Published park maps that can be recognised. */ known?: KnownMap[];
  /** Most pixels of a finished picture, and rows worked on at a time when joining. */ most: number; rows: number;
};
/** A look at a photo, without its pixels. */
export type LookInfo = Pick<Look, 'h' | 'how' | 'tilt' | 'dark' | 'parts' | 'shine' | 'known' | 'cut'> & { w: number; h2: number };
/** The same as far as it is known once the photo is straight. */
export type StraightInfo = Pick<LookInfo, 'h' | 'how' | 'tilt' | 'known' | 'cut' | 'w' | 'h2'>;
export type Pic = { bytes: Uint8Array; w: number; h: number };
export type Work = { photo: PhotoRef; settings: Settings };
export type Sought = { /** The plan's outer walls. Null: none were found. */ outline: Px[] | null; places: Placement[] };

function jpegOf(r: Raster, quality: number): Uint8Array {
  // jpeg-js's encoder calls Buffer.from, which neither React Native nor a web page has. Lend it a stand-in for the
  // duration of the call rather than defining a global for good.
  const g = globalThis as { Buffer?: unknown }, lent = !g.Buffer;
  if (lent) g.Buffer = { from: (a: ArrayLike<number>) => Uint8Array.from(a) };
  try { return jpeg.encode({ data: r.data as Uint8Array, width: r.w, height: r.h }, quality).data as Uint8Array; } finally { if (lent) delete g.Buffer; }
}
const pic = (r: Raster, quality = 90): Pic => ({ bytes: jpegOf(r, quality), w: r.w, h: r.h });

export function core(host: Host) {
  // The last look or two, with their pixels: what follows nearly always builds on them.
  const looks = new Map<string, { straight: Promise<Straight>; look: Promise<Look> }>();
  const lookOf = (w: Work): Promise<Look> => bothOf(w).look;
  const bothOf = ({ photo, settings }: Work): { straight: Promise<Straight>; look: Promise<Look> } => {
    const key = JSON.stringify([photo, settings]);
    let l = looks.get(key);
    if (l) looks.delete(key);
    else {
      let tell: (s: Straight) => void = () => {}, fail: (e: unknown) => void = () => {};
      const straight = new Promise<Straight>((ok, no) => { tell = ok; fail = no; });
      const look = host.photo(photo, host.most).then((read) => lookAt(read, { ...settings, most: host.most }, host.pause, host.known && ((r, k) => recognise(r, k, host.known!, host.pause)), tell));
      look.catch((e) => { looks.delete(key); fail(e); });
      straight.catch(() => {});
      l = { straight, look };
    }
    looks.set(key, l);
    while (looks.size > 2) looks.delete(looks.keys().next().value!);
    return l;
  };
  const withParts = async (w: Work, parts?: Parts): Promise<Look> => { const l = await lookOf(w); return parts ? { ...l, parts } : l; };
  /** A picture made earlier, no larger than `edge`. `scale`: its own pixels to one of these. */
  const small = async (p: PhotoRef, edge: number): Promise<{ raster: Raster; scale: number }> => {
    const most = Math.min(edge * edge, ((edge / Math.max(p.width, p.height)) ** 2) * p.width * p.height), r = await (await host.photo(p, most))({ x0: 0, y0: 0, x1: p.width, y1: p.height }, most);
    return { raster: r.raster, scale: r.k };
  };
  const asPhoto = async (p: PhotoRef, most: number): Promise<Photo> => ({ id: p.uri, w: p.width, h: p.height, read: async (b, m, n) => (await host.photo(p, most))(b, m, n) });
  const mostOfClose = Math.min(12.5e6, host.most);

  return {
    /** The photo straightened, as soon as it is. The rest of the look goes on behind. */
    async straighten(a: Work): Promise<{ info: StraightInfo; image: Pic }> {
      const s = await bothOf(a).straight;
      return { info: { h: s.h, how: s.how, tilt: s.tilt, known: s.known, cut: s.cut, w: s.plain.w, h2: s.plain.h }, image: pic(s.plain, 92) };
    },
    /** The same view as large as `most` pixels, or as the photo is sharp. */
    async sharp(a: Work & { most: number }): Promise<Pic> { return pic(await drawStraight(await host.photo(a.photo, host.most), await lookOf(a), a.most, host.pause), 88); },
    /** The first look: straightened, cleaned, sorted into map and legend. */
    async look(a: Work): Promise<{ info: LookInfo; image: Pic }> {
      const l = await lookOf(a);
      return { info: { h: l.h, how: l.how, tilt: l.tilt, dark: l.dark, parts: l.parts, shine: l.shine, known: l.known, cut: l.cut, w: l.clean.w, h2: l.clean.h }, image: pic(l.clean) };
    },
    /** The first look the way the final picture will be. `printed`: in the printed colours of a park map that was recognised. */
    async preview(a: Work & { parts: Parts }): Promise<{ image: Pic; printed: boolean; /** A floor plan's outer wall, and where its red label points, in pixels of the look. */ walls?: Px[]; here?: Px }> {
      const l = await withParts(a, a.parts), indoor = l.settings.indoor; let walls: Px[] | null = null;
      const p = await preview(l, host.pause, (w) => { walls = w; }), mark = indoor ? findYouAreHere(l.clean) : null;
      return { image: pic(p), walls: walls ?? undefined, here: mark?.tip, printed: !l.settings.indoor && !!inksOf(l) };
    },
    /** The final picture. */
    async draw(a: Work & { parts: Parts }, note: (share: number) => void): Promise<{ map: Pic; legend: Pic | null; plain: Pic; from: { x: number; y: number; k: number }; outline?: Px[]; here?: Px }> {
      const l = await withParts(a, a.parts), d = await drawIt(await host.photo(a.photo, host.most), l, host.pause, note);
      return { map: { bytes: d.map.png, w: d.map.w, h: d.map.h }, legend: d.legend && { bytes: d.legend.png, w: d.legend.w, h: d.legend.h }, plain: pic(d.plain), from: d.from, outline: d.outline, here: d.here };
    },
    /** A sheet cut into its floors, one picture each. `boxes` in pixels of the look. `k`: that look's pixels to the floor's. */
    async floors(a: Work & { parts: Parts; boxes: { a: Px; b: Px }[] }): Promise<{ floors: { map: Pic; plain: Pic; walls?: Px[]; k: number }[]; legend: Pic | null }> {
      const l = await withParts(a, a.parts), { clean, g } = await drawSheet(await host.photo(a.photo, host.most), l, host.pause), out = [];
      const key = stackLegend(legendPieces(l.parts, g).map((p) => ({ r: crop(clean, p.x, p.y, p.x + p.w, p.y + p.h), rows: p.rows })));
      for (const f of a.boxes) {
        const d = await finish(crop(clean, f.a.x * g, f.a.y * g, f.b.x * g, f.b.y * g), host.pause);
        out.push({ map: { bytes: d.png, w: d.w, h: d.h }, plain: pic(crop(l.plain, f.a.x, f.a.y, f.b.x, f.b.y)), walls: d.outline, k: g * d.s });
      }
      return { floors: out, legend: key && { bytes: encodePng(key), w: key.w, h: key.h } };
    },
    /** What each of these photos of the board in `base` is good for. */
    async sort(a: { base: PhotoRef; others: PhotoRef[] }): Promise<('angle' | 'closeup' | null)[]> {
      return tellApart(await asPhoto(a.base, host.most), await Promise.all(a.others.map((p) => asPhoto(p, mostOfClose))), host.pause);
    },
    /** Several photos of one board, taken in no order: which to join the others onto, and what each is good for. */
    async together(a: { photos: PhotoRef[] }): Promise<{ lead: number; kinds: ('angle' | 'closeup' | null)[] }> {
      return together(await Promise.all(a.photos.map((p) => asPhoto(p, mostOfClose))), host.pause);
    },
    /** Several photos of one board made into one. `look`: join them onto the board as straightened in this look. */
    async join(a: { mode: 'angles' | 'closeups'; base: PhotoRef; others: PhotoRef[]; look?: Work }, note: (share: number) => void): Promise<{ image: Pic; used: boolean[]; cover?: Px[][]; flat: boolean } | null> {
      const l = a.look ? await lookOf(a.look) : null, straight = !!l && l.how !== 'unsure';
      const j = await join(await asPhoto(a.base, host.most), await Promise.all(a.others.map((p) => asPhoto(p, mostOfClose))), {
        mode: a.mode, frame: straight ? { h: l!.h, w: l!.clean.w, h2: l!.clean.h } : undefined, most: host.most, longest: 6000, rows: host.rows, pause: host.pause, note,
      });
      return j && { image: { bytes: (await host.jpeg?.(j.raster, 95).catch(() => null)) ?? jpegOf(j.raster, 95), w: j.raster.w, h: j.raster.h }, used: j.used, cover: j.cover, flat: straight };
    },
    /** Slides a floor plan over everything built around a position. */
    async seek(a: { image: PhotoRef; walls?: Px[]; here?: Px; takenHere: boolean; at: LatLng; reach: number }): Promise<Sought> {
      const { raster, scale } = await small(a.image, 1000);
      await host.pause();
      const outline = a.walls ?? buildingOutline(lightLines(raster))?.map((q) => ({ x: (q.x + 0.5) * scale, y: (q.y + 0.5) * scale }));
      if (!outline) return { outline: null, places: [] };
      const mark = a.takenHere && !a.here ? findYouAreHere(raster) : null;
      return { outline, places: await placeByShape(outline, a.image.width, a.image.height, a.at, a.reach, { here: (a.takenHere && a.here) || (mark ? { x: mark.tip.x * scale, y: mark.tip.y * scale } : undefined), pause: host.pause, buildings: host.buildings, load: host.get }) };
    },
    /** Slides a park sign's roads over the real ones. `as`: how it draws them. `ring`: its border, on a picture `width` wide. */
    async roads(a: { image: PhotoRef; width: number; as: RoadsAs; ring?: Px[]; lines: World; at: LatLng; /** The photo was taken there, in front of the sign: the same view as photographed, to look for "You are here" on. */ photo?: PhotoRef; north?: number; /** A map of a whole region, tens of kilometres across. */ wide?: boolean }, note: (share: number) => void): Promise<OnStreets | null> {
      const { raster, scale: own } = await small(a.image, 1000), scale = (own * a.width) / a.image.width, e = a.ring ? null : findRing(raster), ring = a.ring?.map((p) => ({ x: p.x / scale, y: p.y / scale })) ?? (e ? ringOf(e) : undefined);
      const fine = a.photo ? (await small(a.photo, 1600)).raster : null, mark = fine && findYouAreHere(fine), k = fine ? raster.w / fine.w : 1; // the pointer is thin: needs detail
      return placeByStreets(raster, scale, a.lines, a.at, { as: a.as, ring, mark: mark ? { x: mark.tip.x * k, y: mark.tip.y * k } : undefined, north: a.north, range: a.wide ? [8000, 60000] : a.as === 'light' ? [300, 4500] : undefined, pause: host.pause, note });
    },
    /** Places a park connector's sign by its path alone, on the lines the app carries. `at`: unknown if left out. `photo`: the view as photographed. */
    async path(a: { image: PhotoRef; photo: PhotoRef; width: number; at?: LatLng; /** The photo was taken there. */ here?: boolean; ring?: Px[] }, note: (share: number) => void): Promise<OnPath | null> {
      const { raster, scale: own } = await small(a.image, 1000), scale = (own * a.width) / a.image.width, fine = await small(a.photo, 1600), mark = a.here ? findYouAreHere(fine.raster) : null, k = raster.w / fine.raster.w, e = a.ring ? null : findRing(raster);
      const thin = await small(a.photo, 1300);
      return placeByPath(raster, scale, { at: a.at, mark: mark ? { x: mark.tip.x * k, y: mark.tip.y * k } : undefined, ring: a.ring?.map((p) => ({ x: p.x / scale, y: p.y / scale })) ?? (e ? ringOf(e) : undefined), routes: { r: thin.raster, scale: (thin.scale * a.width) / a.photo.width }, pause: host.pause, note });
    },
    /** Lays a park sign's green areas on the outlines of the real parks around. */
    async parks(a: { image: PhotoRef; parks: Park[]; lines: World; at: LatLng }): Promise<{ fits: ParkFit[]; sure: boolean }> {
      const { raster, scale } = await small(a.image, 1000), alone = await placeByParks(raster, scale, a.parks, a.at, host.pause), both = await withRoads(raster, scale, alone, a.lines, a.at, host.pause);
      return { fits: both.fits, sure: both.sure || (surePark(alone) && both.fits[0]?.name === alone[0].name && both.fits[0].areas === alone[0].areas) };
    },
    /** Where the sign's red "You are here" points. */
    async marker(a: { image: PhotoRef }): Promise<Px | null> {
      const { raster, scale } = await small(a.image, 1600), hit = findYouAreHere(raster); // the pointer is thin: needs detail
      return hit && { x: hit.tip.x * scale, y: hit.tip.y * scale };
    },
    /** A finished picture cut down to its border: white beyond it, and no larger. `x`, `y`: where it began on the old one. */
    async trim(a: { image: PhotoRef; plain?: PhotoRef; ring: Px[] }): Promise<{ image: Pic; plain: Pic; x: number; y: number }> {
      const { width: W, height: H_ } = a.image, xs = a.ring.map((p) => p.x), ys = a.ring.map((p) => p.y), x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), x1 = Math.min(W, Math.ceil(Math.max(...xs))), y1 = Math.min(H_, Math.ceil(Math.max(...ys)));
      if (x1 - x0 < 50 || y1 - y0 < 50) throw new Error('That leaves too little of the map.');
      const full = (await (await host.photo(a.image, W * H_))({ x0, y0, x1, y1 }, W * H_)).raster;
      await host.pause();
      bareBeyond(full, a.ring, full.w / (x1 - x0), x0, y0);
      for (let i = 0; i < full.data.length; i += 4) if (!full.data[i + 3]) full.data[i] = full.data[i + 1] = full.data[i + 2] = full.data[i + 3] = 255;
      const png = pngWriter(full.w, full.h);
      for (let y = 0; y < full.h; y += 200) { const n = Math.min(200, full.h - y); png.add(full.data.subarray(y * full.w * 4, (y + n) * full.w * 4) as Uint8ClampedArray, n); await host.pause(); }
      const p = a.plain ?? a.image, k = p.width / W, part = await (await host.photo(p, 2.4e6))({ x0: Math.floor(x0 * k), y0: Math.floor(y0 * k), x1: Math.ceil(x1 * k), y1: Math.ceil(y1 * k) }, 2.4e6);
      return { image: { bytes: png.done(), w: full.w, h: full.h }, plain: pic(part.raster), x: x0, y: y0 };
    },
    /** A floor plan's outer walls. */
    async walls(a: { image: PhotoRef }): Promise<Px[] | null> {
      const { raster, scale } = await small(a.image, 1000);
      return buildingOutline(lightLines(raster))?.map((q) => ({ x: (q.x + 0.5) * scale, y: (q.y + 0.5) * scale })) ?? null;
    },
    /** Matches road junctions; `harder`: also for a picture taken at an angle, which it straightens. */
    async junctions(a: { image: PhotoRef; lines: LatLng[][]; known: GeoRef | null; pin: ControlPoint; north?: number; lens?: number; harder?: boolean }): Promise<{ fit: RoadFit | null; square?: Squared | null }> {
      const { raster, scale } = await small(a.image, 1000);
      if (a.harder) { const square = await squareByRoads(raster, scale, a.lines, a.pin, a.known, a.lens, a.north, host.pause); return { fit: square?.fit ?? null, square }; }
      return { fit: placeByRoads(raster, scale, a.lines, a.known, a.known ? null : a.pin, (p, north, metersPerPx) => fitGeoRef([p], { north, metersPerPx }), (p) => fitGeoRef(p), withTies, undefined, a.north) };
    },
    /** A finished picture redrawn through `h`, which takes its pixels to a frame of w x h2. `clean`: it was never cleaned. */
    async redraw(a: { image: PhotoRef; plain?: PhotoRef; h: H; w: number; h2: number; clean?: { indoor: boolean; matte?: boolean } }): Promise<{ image: Pic; plain: Pic }> {
      const through = async (p: PhotoRef, most: number): Promise<Raster> => {
        const g = Math.min(1, Math.sqrt(most / (a.w * a.h2))), W = Math.round(a.w * g), T = Math.round(a.h2 * g), src = await (await host.photo(p, most))({ x0: 0, y0: 0, x1: p.width, y1: p.height }, most), b = invertH(a.h), k = src.k;
        // Result pixel -> frame -> picture -> the copy that was read.
        const back: H = [b[0] / g / k, b[1] / g / k, b[2] / k, b[3] / g / k, b[4] / g / k, b[5] / k, b[6] / g, b[7] / g, b[8]], out = warp(src.raster, back, W, T, false);
        for (let i = 0; i < out.data.length; i += 4) if (!out.data[i + 3]) out.data[i] = out.data[i + 1] = out.data[i + 2] = out.data[i + 3] = 255;
        return out;
      };
      const plain = await through(a.plain ?? a.image, 2.4e6), full = await through(a.image, host.most), print = a.clean ? cleanPrint(full, undefined, { pale: !a.clean.indoor, matte: a.clean.matte }) : full;
      return { image: { bytes: encodePng(print), w: print.w, h: print.h }, plain: pic(plain) };
    },
  };
}
export type Core = ReturnType<typeof core>;
export type Op = keyof Core;
