import fs from 'fs';
import jpeg from 'jpeg-js';
import path from 'path';

import { core, PhotoRef } from '../../src/engine/core';
import { fetchBuildings } from '../../src/lib/footprint';
import { geoToPx, GeoRef, pxToGeo } from '../../src/lib/georef';
import { joinUp, Kind } from '../../src/lib/joinUp';
import { KNOWN } from '../../src/lib/known.generated';
import { mapsOf } from '../../src/lib/known';
import { get } from '../../src/lib/onemap';
import { fetchParks, fetchRegion, fetchWorld } from '../../src/lib/osm';
import { longRoutes, stretches } from '../../src/lib/pcn';
import { decodePng, looksLikePng } from '../../src/lib/png';
import type { Settings } from '../../src/lib/prepare';
import type { Raster } from '../../src/lib/raster';
import { anyRoads, OnStreets, RoadsAs, strokesOf, WELL, World } from '../../src/lib/roadslide';
import type { LatLng } from '../../src/lib/types';
import type { Case, Result } from './cases';
import { box, plainColours, turned } from './pictures';

/** Makes one map from its photos the way the app does, and says how it went. Run by tools/check.js, each in a process of its own. */
const open = new Map<string, Raster>();
function picture(file: string): Raster {
  let r = open.get(file);
  if (!r) {
    const b = fs.readFileSync(file);
    if (looksLikePng(b)) r = decodePng(b);
    else { const j = jpeg.decode(b, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 8192, maxResolutionInMP: 200 }); r = plainColours(turned({ w: j.width, h: j.height, data: j.data }, b), b); }
    open.set(file, r);
    if (open.size > 6) open.delete(open.keys().next().value!);
  }
  return r;
}

const MOST = 24e6;
const make = core({
  photo: async (p) => async (b, most) => box(picture(p.uri), b, most),
  get, buildings: fetchBuildings, pause: async () => {}, most: MOST, rows: 512, known: mapsOf(KNOWN),
});

/** How far each bit of drawn road is from the nearest real one, in metres. */
function offRoads(r: Raster, k: number, ref: GeoRef, lines: LatLng[][], as: RoadsAs, ring?: { x: number; y: number }[]): Result['roads'] {
  const at = pxToGeo(ref, { x: (r.w * k) / 2, y: (r.h * k) / 2 }), ky = 111195, kx = ky * Math.cos((at.lat * Math.PI) / 180), L = lines.map((l) => l.map((g) => ({ x: (g.lng - at.lng) * kx, y: (g.lat - at.lat) * ky })));
  const off = strokesOf(r, 500, as, ring).map((s) => {
    const g = pxToGeo(ref, { x: s.x * k, y: s.y * k }), x = (g.lng - at.lng) * kx, y = (g.lat - at.lat) * ky;
    let best = 1e9;
    for (const l of L) for (let i = 1; i < l.length; i++) { const a = l[i - 1], b = l[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(a.x + t * dx - x, a.y + t * dy - y)); }
    return best;
  }), near = off.filter((v) => v < 25).sort((a, b) => a - b);
  return near.length ? { on: near.length / off.length, median: near[near.length >> 1] } : undefined;
}

/** The finished map in pale, with the real world drawn over it where it was placed: roads purple, connectors pink, water blue, the photo's place red. */
function drawOver(r: Raster, on: (g: LatLng) => { x: number; y: number }, world: World, at: LatLng, rings: LatLng[][] = []): Uint8Array {
  const { w, h } = r, d = new Uint8ClampedArray(r.data), dot = (x: number, y: number, s: number, c: number[]) => { for (let v = -s; v <= s; v++) for (let u = -s; u <= s; u++) { const X = Math.round(x + u), Y = Math.round(y + v); if (X < 0 || Y < 0 || X >= w || Y >= h || u * u + v * v > s * s + 1) continue; const i = (Y * w + X) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; } };
  for (let i = 0; i < d.length; i++) if (i % 4 < 3) d[i] = 255 - (255 - d[i]) * 0.6;
  const draw = (lines: LatLng[][], s: number, c: number[]) => { for (const l of lines) { let a = on(l[0]); for (const g of l.slice(1)) { const b = on(g), x0 = a.x, y0 = a.y, x1 = b.x, y1 = b.y, n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)); a = b; if (Math.max(x0, x1) < 0 || Math.max(y0, y1) < 0 || Math.min(x0, x1) > w || Math.min(y0, y1) > h || n > 9e4) continue; for (let i = 0; i <= n; i++) dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, s, c); } } };
  draw(world.wide ?? [], 1, [20, 90, 230]); draw(world.roads, 1, [130, 40, 200]); draw(rings, 1, [0, 120, 60]); draw(world.green ?? [], 2, [255, 30, 160]);
  const p = on(at); dot(p.x, p.y, 9, [230, 0, 0]);
  return jpeg.encode({ width: w, height: h, data: d as unknown as Uint8Array }, 88).data;
}

async function run(c: Case, out: string): Promise<Result> {
  const began = Date.now(), res: Result = { name: c.name, id: c.id, photos: c.photos.length }, save = async (b: Uint8Array) => { const f = path.join(out, `${c.id}-${Math.random().toString(36).slice(2, 8)}.tmp`); fs.writeFileSync(f, b); return f; };
  const refs: PhotoRef[] = c.photos.map((p) => { const r = picture(p.file); return { uri: p.file, width: r.w, height: r.h }; });
  let lead = 0, kinds: Kind[] = [];
  if (refs.length > 1) ({ lead, kinds } = await make.together({ photos: refs }));
  const first = c.photos[lead], from = first.corners;
  // Corners were placed on this photo, or on what it had been made into, which shows the same at another size.
  const k = from ? refs[lead].width / from.width : 1, corners = from && { quad: from.quad.map((p) => ({ x: p.x * k, y: p.y * k })), openBottom: from.openBottom, aspect: from.aspect };
  let photo = refs[lead], settings: Settings = { width: photo.width, height: photo.height, lens: first.lens, indoor: c.indoor, corners, flat: first.flat, cover: first.cover, matte: c.matte, whole: c.whole, asPhoto: c.asPhoto };
  const others = refs.filter((_, i) => i !== lead), rest = kinds.filter((_, i) => i !== lead);
  if (others.length) {
    res.used = 1 + rest.filter(Boolean).length;
    const j = await joinUp(photo, settings, others, rest, (a) => make.join(a, () => {}), save);
    if (j) { photo = { uri: j.uri, width: j.width, height: j.height }; settings = { ...settings, width: j.width, height: j.height, corners: j.corners, cover: j.cover, flat: j.flat || settings.flat }; }
  }
  const work = { photo, settings }, s = await make.straighten(work), l = await make.look(work), seen = await make.preview({ ...work, parts: l.info.parts });
  res.straight = s.info.how; res.known = s.info.known?.name; res.circle = !!l.info.parts.ring; res.recoloured = seen.printed; res.shine = l.info.shine;
  const straight: PhotoRef = { uri: await save(s.image.bytes), width: s.image.w, height: s.image.h };
  const d = await make.draw({ ...work, parts: l.info.parts }, () => {});
  res.size = [d.map.w, d.map.h]; res.legend = !!d.legend;
  const png = path.join(out, `${c.id}.png`);
  fs.writeFileSync(png, d.map.bytes);
  const small = box(picture(png), { x0: 0, y0: 0, x1: d.map.w, y1: d.map.h }, 1e6).raster;
  fs.writeFileSync(path.join(out, `${c.id}.jpg`), jpeg.encode({ width: small.w, height: small.h, data: small.data as Uint8Array }, 85).data);

  const at = c.photos.find((p) => p.takenAt)?.takenAt;
  if (!at) res.place = 'no location in the photo';
  else try {
    if (c.indoor) {
      const f = (await make.seek({ image: { uri: png, width: d.map.w, height: d.map.h }, walls: d.outline, here: d.here, takenHere: true, at, reach: 60 })).places[0];
      if (f) { res.place = 'building'; res.match = f.match; res.centre = pxToGeo(f.ref, { x: d.map.w / 2, y: d.map.h / 2 }); fs.writeFileSync(path.join(out, `${c.id}-over.jpg`), drawOver(small, (g) => { const p = geoToPx(f.ref, g), q = small.w / d.map.w; return { x: p.x * q, y: p.y * q }; }, { roads: [f.ring] }, at)); } else res.place = 'not placed';
    } else {
      const world = await fetchWorld(at, 4500), lines = world.roads; let over: World = world, rings: LatLng[][] = [];
      let ref = null as GeoRef | null, as: RoadsAs = 'dark';
      const clean: PhotoRef | null = seen.printed ? { uri: await save(seen.image.bytes), width: seen.image.w, height: seen.image.h } : null;
      const fit = await anyRoads(straight, clean, (image, how) => { as = how; return make.roads({ image, width: straight.width, as: how, lines: world, at, photo: straight }, () => {}); });
      const by = (f: NonNullable<typeof fit>, how: string) => { ref = f.ref; res.place = how; res.match = f.match; };
      if (fit && fit.match >= WELL) by(fit, `roads, ${as}`);
      else {
        const p = await make.parks({ image: straight, parks: await fetchParks(at, 2500).catch(() => []), lines: world, at });
        const way = p.sure ? null : await make.path({ image: clean ?? straight, photo: straight, width: straight.width, at, here: true }, () => {}), along = (f: OnStreets & { route?: string }) => { by(f, f.route ?? `connectors alone${f.sure ? '' : ', unsure'}`); over = { roads: [], green: (f.route ? longRoutes().filter((r) => r.name === f.route) : stretches()).flatMap((s) => s.lines) }; };
        if (way?.sure) along(way);
        else if (!p.sure && fit) by(fit, `roads, ${as}`);
        else if (p.sure || p.fits[0]?.match >= 0.72) { ref = (p.fits[0].roads ?? p.fits[0]).ref; res.place = p.sure ? 'park' : 'park, unsure'; res.match = p.fits[0].match; rings = p.fits[0].rings; }
        else {
          const region = await fetchRegion(at), all = await make.roads({ image: clean ?? straight, width: straight.width, as: clean ? 'grey' : 'dark', lines: region, at, photo: straight, wide: true }, () => {});
          if (all) { by(all, 'region'); over = region; } else if (way) along(way); else res.place = 'not placed';
        }
      }
      if (ref) {
        res.centre = pxToGeo(ref, { x: straight.width / 2, y: straight.height / 2 });
        res.here = geoToPx(ref, at);
        fs.writeFileSync(path.join(out, `${c.id}-over.jpg`), drawOver(small, (g) => { const p = geoToPx(ref!, g), z = l.info.w / straight.width, q = small.w / d.map.w; return { x: (p.x * z - d.from.x) * d.from.k * q, y: (p.y * z - d.from.y) * d.from.k * q }; }, over, at, rings));
        const grey = seen.printed, on = grey ? picture(await save(seen.image.bytes)) : picture(straight.uri), ring = l.info.parts.ring?.map((q) => ({ x: (q.x * on.w) / l.info.w, y: (q.y * on.h) / l.info.h2 })), k = straight.width / on.w;
        res.roads = offRoads(on, k, ref, lines, grey ? 'grey' : as, ring);
      }
    }
  } catch (e) { res.place = `could not look: ${String((e as Error)?.message ?? e).slice(0, 120)}`; res.offline = true; }
  res.seconds = Math.round((Date.now() - began) / 1000);
  return res;
}

const [file, out] = process.argv.slice(2), c = JSON.parse(fs.readFileSync(file, 'utf8')) as Case;
// What comes from the internet is kept, so that a second run is quick and sees the same roads.
const web = globalThis.fetch, store = path.join(out, '..', 'web');
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createHash } = require('crypto') as typeof import('crypto'), name = path.join(store, createHash('sha256').update(`${String(url).replace(/^https:\/\/[^/]*(overpass|kumi)[^/]*/, 'overpass')} ${String(init?.body ?? '')}`).digest('hex').slice(0, 24));
  if (fs.existsSync(name)) return new Response(fs.readFileSync(name));
  const r = await web(url, init);
  if (!r.ok) return r;
  const b = Buffer.from(await r.arrayBuffer());
  fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(name, b);
  return new Response(b);
}) as typeof fetch;
run(c, out).catch((e): Result => ({ name: c.name, id: c.id, photos: c.photos.length, failed: String((e as Error)?.message ?? e) })).then((r) => {
  for (const f of fs.readdirSync(out)) if (f.startsWith(`${c.id}-`) && f.endsWith('.tmp')) fs.rmSync(path.join(out, f));
  fs.writeFileSync(path.join(out, `${c.id}.json`), JSON.stringify(r, null, 1));
});
