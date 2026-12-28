import { geoToPx, GeoRef, pxToGeo } from './georef';
import type { Raster } from './raster';
import type { ControlPoint, LatLng, Px } from './types';

/**
 * Road junctions as free pins.
 *
 * A real road junction that is also on the picture ties the two together, with nobody having to
 * stand on it. Once a map is roughly placed, each junction's roads are laid over the picture and
 * slid about nearby until they sit on the drawn ones. Every junction that settles clearly becomes a
 * pin, and the picture is then corrected locally between them (see GeoRef.bend), which takes out the
 * drawing's own errors: those are what limit accuracy on most signs, not GPS.
 */

/** Distance from every pixel to the nearest drawn road, capped, in pixels. */
export type RoadField = { w: number; h: number; d: Float32Array; /** Share of the picture that is road. */ share: number };

const CAP = 14, PERHAPS = 2.2;
/** Darker than this share of the paper's brightness is ink (lettering), not road: roads are printed in greys. */
const INK = 0.42;

function slide(v: Float32Array, w: number, h: number, R: number, max: boolean): Float32Array {
  const pass = (src: Float32Array, n: number, m: number, along: number, across: number) => {
    const out = new Float32Array(src.length);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      let b = src[j * across + i * along];
      for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) { const q = src[j * across + k * along]; if (max ? q > b : q < b) b = q; }
      out[j * across + i * along] = b;
    }
    return out;
  };
  return pass(pass(v, w, h, 1, w), h, w, w, 1);
}

/**
 * Roads on a map sign are grey bands: darker than the paper on both sides of them, but not as dark as
 * lettering, and with little colour. `extra` adds lines found some other way (a tapped
 * colour), as segments in raster pixels.
 */
export function roadField(r: Raster, extra: [Px, Px][] = []): RoadField {
  const { w, h } = r, n = w * h, lum = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = 0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2];
  const R = Math.max(4, Math.round(Math.max(w, h) * 0.008));
  const paper = slide(slide(lum, w, h, R, true), w, h, R, false); // what the picture would be without thin dark things
  const road = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const dip = paper[p] - lum[p], hue = Math.max(r.data[i], r.data[i + 1], r.data[i + 2]) - Math.min(r.data[i], r.data[i + 1], r.data[i + 2]);
    if (dip > 13 && lum[p] > INK * paper[p] && hue < 46) road[p] = 1;
  }
  // Lettering is dark with a grey rim. Street names are printed on their streets, so it is neither road nor
  // proof of no road: such spots count as "perhaps".
  const maybe = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (lum[p] < INK * paper[p] && paper[p] > 90) {
    const x = p % w, y = (p - x) / w;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { road[yy * w + xx] = 0; maybe[yy * w + xx] = 1; } }
  }
  for (const [a, b] of extra) {
    const len = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let t = 0; t <= len; t++) { const x = Math.round(a.x + ((b.x - a.x) * t) / len), y = Math.round(a.y + ((b.y - a.y) * t) / len); if (x >= 0 && y >= 0 && x < w && y < h) road[y * w + x] = 1; }
  }
  // Where much of the neighbourhood counts as road it is not roads but clutter (trees mirrored in the glass): it would fit anything.
  const W = w + 1, sat = new Int32Array(W * (h + 1)), half = Math.round(Math.max(w, h) * 0.02);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += road[y * w + x]; sat[(y + 1) * W + x + 1] = sat[y * W + x + 1] + row; } }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1), y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
    if (road[y * w + x] && sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0] > 0.42 * (x1 - x0) * (y1 - y0)) { road[y * w + x] = 0; maybe[y * w + x] = 1; }
  }
  // Specks of print are not roads: keep only pixels in groups of a fair size.
  const seen = new Uint8Array(n), least = Math.max(20, n * 0.00006);
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (!road[s] || seen[s]) continue;
    const blob = [s];
    seen[s] = 1;
    for (let i = 0; i < blob.length; i++) {
      const p = blob[i], x = p % w;
      for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) if (q >= 0 && q < n && road[q] && !seen[q]) { seen[q] = 1; blob.push(q); }
    }
    // A road goes somewhere; a letter or an icon does not.
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (const p of blob) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (blob.length < least || Math.hypot(x1 - x0, y1 - y0) < 0.024 * Math.max(w, h)) for (const p of blob) road[p] = 0; else count += blob.length;
  }
  const d = new Float32Array(n);
  for (let p = 0; p < n; p++) d[p] = road[p] ? 0 : CAP;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (x > 0) d[p] = Math.min(d[p], d[p - 1] + 1);
    if (y > 0) { d[p] = Math.min(d[p], d[p - w] + 1); if (x > 0) d[p] = Math.min(d[p], d[p - w - 1] + 1.414); if (x < w - 1) d[p] = Math.min(d[p], d[p - w + 1] + 1.414); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const p = y * w + x;
    if (x < w - 1) d[p] = Math.min(d[p], d[p + 1] + 1);
    if (y < h - 1) { d[p] = Math.min(d[p], d[p + w] + 1); if (x < w - 1) d[p] = Math.min(d[p], d[p + w + 1] + 1.414); if (x > 0) d[p] = Math.min(d[p], d[p + w - 1] + 1.414); }
  }
  for (let p = 0; p < n; p++) if (maybe[p]) d[p] = Math.min(d[p], PERHAPS);
  return { w, h, d, share: count / n };
}

/** Places where three or more stretches of road meet. Ways share the exact point, so equal coordinates are enough. */
export function junctionsOf(lines: LatLng[][]): LatLng[] {
  const key = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  const arms = new Map<string, { p: LatLng; to: Set<string> }>();
  const link = (a: LatLng, b: LatLng) => { const k = key(a), j = key(b); if (k === j) return; (arms.get(k) ?? arms.set(k, { p: a, to: new Set() }).get(k)!).to.add(j); };
  for (const l of lines) for (let i = 1; i < l.length; i++) { link(l[i - 1], l[i]); link(l[i], l[i - 1]); }
  return [...arms.values()].filter((a) => a.to.size >= 3).map((a) => a.p);
}

export type Tie = ControlPoint & { /** How far it moved from where the map had it, in map pixels. */ moved: number };

/**
 * Slides each junction's roads over the picture to where they fit best. `scale` = map pixels per
 * raster pixel; `reach` = how far to look, `R` = how much of the surroundings to use, both in raster pixels.
 */
export function matchJunctions(field: RoadField, ref: GeoRef, lines: LatLng[][], scale: number, reach: number, R: number): Tie[] {
  const { w, h, d } = field;
  const at = (g: LatLng): Px => { const p = geoToPx(ref, g); return { x: p.x / scale, y: p.y / scale }; };
  // Every road as points two pixels apart, in a coarse grid for quick look-up.
  const cell = R, grid = new Map<number, Px[]>(), id = (x: number, y: number) => Math.floor(y / cell) * 4096 + Math.floor(x / cell);
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = at(l[i - 1]), b = at(l[i]), len = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.max(1, Math.round(len / 2));
    if (Math.max(a.x, b.x) < 0 || Math.max(a.y, b.y) < 0 || Math.min(a.x, b.x) > w || Math.min(a.y, b.y) > h) continue;
    for (let t = 0; t < steps; t++) { const p = { x: a.x + ((b.x - a.x) * t) / steps, y: a.y + ((b.y - a.y) * t) / steps }; if (p.x < 0 || p.y < 0) continue; (grid.get(id(p.x, p.y)) ?? grid.set(id(p.x, p.y), []).get(id(p.x, p.y))!).push(p); }
  }
  const out: Tie[] = [], taken: Px[] = [], apart = Math.max(5, R * 0.16);
  for (const g of junctionsOf(lines)) {
    const c = at(g);
    if (c.x < 4 || c.y < 4 || c.x > w - 4 || c.y > h - 4 || taken.some((t) => Math.hypot(t.x - c.x, t.y - c.y) < apart)) continue;
    const pts: Px[] = [];
    for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) for (const p of grid.get(id(c.x + gx * cell, c.y + gy * cell)) ?? []) if (Math.hypot(p.x - c.x, p.y - c.y) <= R) pts.push(p);
    if (pts.length < R * 0.9) continue; // too little road here to tell one place from another
    if (pts.length > 110) { const k = pts.length / 110; for (let i = 0; i < 110; i++) pts[i] = pts[Math.floor(i * k)]; pts.length = 110; }
    const cost = (dx: number, dy: number) => {
      let t = 0;
      for (const p of pts) { const x = Math.round(p.x + dx), y = Math.round(p.y + dy); t += x < 0 || y < 0 || x >= w || y >= h ? 6 : Math.min(6, d[y * w + x]); }
      return t / pts.length;
    };
    let best = { c: Infinity, dx: 0, dy: 0 };
    const all: { c: number; dx: number; dy: number }[] = [];
    const look = (dx: number, dy: number) => {
      const m = Math.hypot(dx, dy);
      if (m > reach) return;
      const v = { c: cost(dx, dy) + (0.4 * m) / reach, dx, dy }; // all else equal, nearer is likelier
      all.push(v);
      if (v.c < best.c) best = v;
    };
    for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx += 2) look(dx, dy);
    const b0 = best;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) look(b0.dx + dx, b0.dy + dy);
    const rival = all.reduce((t, v) => (Math.hypot(v.dx - best.dx, v.dy - best.dy) > 6 ? Math.min(t, v.c) : t), Infinity);
    if (best.c > 2.4 || rival < best.c + 0.25) continue; // no good fit, or two places fit equally well
    taken.push(c);
    out.push({ id: `road${out.length}`, px: { x: (c.x + best.dx) * scale, y: (c.y + best.dy) * scale }, geo: g, moved: Math.hypot(best.dx, best.dy) * scale });
  }
  return out;
}

/** Throws out ties that disagree with their neighbours about which way the map is off. */
export function agreeing(ties: Tie[], ref: GeoRef, tolerance: number): Tie[] {
  const off = ties.map((t) => { const p = geoToPx(ref, t.geo); return { x: t.px.x - p.x, y: t.px.y - p.y }; });
  const mid = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1];
  return ties.filter((t, i) => {
    const near = ties.map((u, j) => ({ j, d: Math.hypot(u.px.x - t.px.x, u.px.y - t.px.y) })).filter((v) => v.j !== i).sort((a, b) => a.d - b.d).slice(0, 6);
    if (near.length < 3) return false;
    return Math.hypot(off[i].x - mid(near.map((v) => off[v.j].x)), off[i].y - mid(near.map((v) => off[v.j].y))) <= tolerance;
  });
}

/**
 * Finds where the whole road network fits the picture, starting from a rough placement: tries turning, scaling and
 * shifting it, and keeps the placement whose roads lie closest to drawn ones. `slack` = how far the start may be off,
 * in raster pixels. Returns the best few placements, each as three made-up pins, with how well it fits compared with chance.
 */
export function settleRoads(field: RoadField, start: GeoRef, lines: LatLng[][], scale: number, slack: number): { pins: ControlPoint[]; /** 0 = no better than chance, 1 = every road on a drawn one. */ match: number }[] {
  const { w, h, d } = field;
  const P: Px[] = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = geoToPx(start, l[i - 1]), b = geoToPx(start, l[i]), len = Math.hypot(b.x - a.x, b.y - a.y) / scale, steps = Math.max(1, Math.round(len / 4));
    for (let t = 0; t < steps; t++) P.push({ x: (a.x + ((b.x - a.x) * t) / steps) / scale, y: (a.y + ((b.y - a.y) * t) / steps) / scale });
  }
  const near = P.filter((p) => p.x > -slack && p.y > -slack && p.x < w + slack && p.y < h + slack);
  if (near.length < 80) return [];
  const pick = (m: number) => { const k = Math.max(1, near.length / m); return Array.from({ length: Math.floor(near.length / k) }, (_, i) => near[Math.floor(i * k)]); };
  let mean = 0;
  for (let i = 0; i < d.length; i += 7) mean += d[i];
  mean /= Math.ceil(d.length / 7); // what a point thrown down at random would score
  const cx = w / 2, cy = h / 2;
  type V = { k: number; r: number; x: number; y: number };
  const cost = (v: V, pts: Px[]) => {
    const c = v.k * Math.cos(v.r), s = v.k * Math.sin(v.r);
    let t = 0, n = 0;
    for (const p of pts) {
      const x = Math.round(c * (p.x - cx) - s * (p.y - cy) + cx + v.x), y = Math.round(s * (p.x - cx) + c * (p.y - cy) + cy + v.y);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      t += d[y * w + x]; n++;
    }
    return n < pts.length * 0.35 ? Infinity : t / n;
  };
  const few = pick(200), many = pick(900), found: (V & { c: number })[] = [];
  const step = 7, span = Math.ceil(slack / step);
  for (let ri = -4; ri <= 4; ri++) for (let ki = -3; ki <= 3; ki++) {
    let best: (V & { c: number }) | null = null;
    for (let yi = -span; yi <= span; yi++) for (let xi = -span; xi <= span; xi++) {
      const v = { k: 1.045 ** ki, r: ri * 0.045, x: xi * step, y: yi * step }, c = cost(v, few);
      if (!best || c < best.c) best = { ...v, c };
    }
    if (best) found.push(best);
  }
  found.sort((a, b) => a.c - b.c);
  const wins: (V & { c: number })[] = [];
  for (const f of found.slice(0, 10)) {
    const v = { ...f, c: cost(f, many) };
    for (let q = 1; q > 0.05; ) {
      let better = false;
      for (const t of [{ k: v.k * (1 + 0.03 * q) }, { k: v.k / (1 + 0.03 * q) }, { r: v.r + 0.03 * q }, { r: v.r - 0.03 * q }, { x: v.x + 6 * q }, { x: v.x - 6 * q }, { y: v.y + 6 * q }, { y: v.y - 6 * q }]) {
        const u = { ...v, ...t }; u.c = cost(u, many);
        if (u.c < v.c - 1e-6) { Object.assign(v, u); better = true; }
      }
      if (!better) q /= 2;
    }
    if (isFinite(v.c)) wins.push(v);
  }
  wins.sort((a, b) => a.c - b.c);
  const spots = farApart(lines.flat().filter((g) => { const p = geoToPx(start, g); return p.x > 0 && p.y > 0 && p.x < w * scale && p.y < h * scale; }), start);
  if (!spots) return [];
  const span2 = Math.hypot(w, h) / 2, out: { v: V; pins: ControlPoint[]; match: number }[] = [];
  for (const v of wins) {
    // The same answer reached from another start is not a second answer.
    if (out.some((o) => Math.hypot(o.v.x - v.x, o.v.y - v.y) + span2 * (Math.abs(o.v.r - v.r) + Math.abs(o.v.k - v.k)) < 10)) continue;
    const c = v.k * Math.cos(v.r), s = v.k * Math.sin(v.r);
    const pins = spots.map((g, i) => { const p = geoToPx(start, g), x = p.x / scale - cx, y = p.y / scale - cy; return { id: `auto${i}`, geo: g, px: { x: (c * x - s * y + cx + v.x) * scale, y: (s * x + c * y + cy + v.y) * scale } }; });
    out.push({ v, pins, match: Math.max(0, 1 - v.c / mean) });
    if (out.length === 4) break;
  }
  return out;
}

/** Three of the points, as far from each other as can be had cheaply. */
function farApart(gs: LatLng[], ref: GeoRef): LatLng[] | null {
  if (gs.length < 3) return null;
  const P = gs.map((g) => geoToPx(ref, g)), far = (from: Px[]) => { let b = 0, bd = -1; P.forEach((p, i) => { const m = Math.min(...from.map((q) => Math.hypot(p.x - q.x, p.y - q.y))); if (m > bd) { bd = m; b = i; } }); return b; };
  const a = far([P[0]]), b = far([P[a]]), c = far([P[a], P[b]]);
  return [gs[a], gs[b], gs[c]];
}

export type RoadFit = { ref: GeoRef; ties: Tie[]; match: number; /** What rebuilds `ref`: see MapDoc.roads. */ pins: ControlPoint[]; reach: number; noise: number };

/**
 * The whole job: settle the network as one piece, then let it bend, from large neighbourhoods (hard to fool, coarse)
 * down to small ones (exact, easily fooled, but by then nearly right). `scale` = map pixels per raster pixel.
 */
export function pinRoads(field: RoadField, start: GeoRef, lines: LatLng[][], scale: number, slack: number, straight: (pins: ControlPoint[]) => GeoRef | null, bend: (ties: ControlPoint[], reach: number, noise: number) => GeoRef | null): RoadFit | null {
  const side = Math.max(field.w, field.h);
  type Try = RoadFit;
  const LEVELS = [[0.17, 0.02, 0.2], [0.11, 0.014, 0.15], [0.07, 0.01, 0.12], [0.055, 0.008, 0.11]];
  const go = (t: Try, [R, reach, soft]: number[]): Try => {
    const got = agreeing(matchJunctions(field, t.ref, lines, scale, Math.max(4, Math.round(reach * side)), Math.round(R * side)), t.ref, Math.max(3, 0.006 * side) * scale);
    const width = soft * side * scale, noise = 0.003 * side * scale, next = got.length >= 8 ? bend(got, width, noise) : null;
    return next ? { ...t, ref: next, ties: got, pins: got.map(({ id, px, geo }) => ({ id, px, geo })), reach: width, noise } : t;
  };
  // Two placements can fit about equally well as a whole. The right one is where the junctions, each asked by itself, agree.
  let best: Try | null = null;
  for (const whole of settleRoads(field, start, lines, scale, slack)) {
    const ref = straight(whole.pins);
    if (!ref) continue;
    const t = go(go({ ref, ties: [], match: whole.match, pins: whole.pins, reach: 0, noise: 0 }, LEVELS[0]), LEVELS[1]);
    if (!best || t.ties.length * t.match > best.ties.length * best.match) best = t;
  }
  if (best?.ties.length) for (const l of LEVELS.slice(2)) best = go(best, l);
  return best;
}

/**
 * A first placement from one pin alone (a sign's "You are here", say), with neither north nor scale known: every
 * direction and a wide range of scales are tried about the pin. Best few first, as rough placements to give to pinRoads.
 */
export function roughFromPin(field: RoadField, pin: ControlPoint, lines: LatLng[][], scale: number, make: (north: number, metersPerPx: number) => GeoRef | null, range: [number, number], north?: number, quick = false): (GeoRef & { score: number })[] {
  const { w, h, d } = field, side = Math.max(w, h);
  let mean = 0;
  for (let i = 0; i < d.length; i += 7) mean += d[i];
  mean /= Math.ceil(d.length / 7);
  const at = { x: pin.px.x / scale, y: pin.px.y / scale };
  const base = make(-Math.PI / 2, 1); // north up, one metre to the pixel, pinned at the pin
  if (!base) return [];
  // All roads as points every 8 m round the pin.
  const P: Px[] = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = geoToPx(base, l[i - 1]), b = geoToPx(base, l[i]), n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 8));
    for (let t = 0; t < n; t++) P.push({ x: a.x + ((b.x - a.x) * t) / n - pin.px.x, y: a.y + ((b.y - a.y) * t) / n - pin.px.y });
  }
  type Try = { s: number; turn: number; m: number; x: number; y: number };
  /** How well the roads fit, turned by `turn`, at `m` metres per raster pixel, with the pin shifted by x, y. */
  const score = (turn: number, m: number, ox: number, oy: number, near: Px[], skip: number) => {
    const c = Math.cos(turn) / m, s = Math.sin(turn) / m;
    let t = 0, n = 0;
    for (let i = 0; i < near.length; i += skip) {
      const p = near[Math.floor(i)], x = Math.round(at.x + ox + c * p.x - s * p.y), y = Math.round(at.y + oy + s * p.x + c * p.y);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      t += d[y * w + x]; n++;
    }
    // Length of road on the picture, in picture widths: a handful of roads can be laid on anything.
    return (1 - t / Math.max(1, n) / mean) * Math.min(1, (n * skip * 8) / m / side / 5);
  };
  const within = (m: number) => { const reach = 1.2 * side * m; return P.filter((p) => Math.abs(p.x) < reach && Math.abs(p.y) < reach); };
  const tries: Try[] = [];
  const steps = Math.ceil(Math.log(range[1] / range[0]) / Math.log(1.07));
  for (let k = 0; k <= steps; k++) {
    const m = (range[0] * 1.07 ** k) / side, near = within(m), skip = Math.max(1, near.length / (quick ? 220 : 600));
    for (let r = 0; r < 72; r++) {
      const turn = (r * Math.PI) / 36;
      if (north !== undefined && Math.abs(Math.atan2(Math.sin(turn - Math.PI / 2 - north), Math.cos(turn - Math.PI / 2 - north))) > 0.15) continue;
      tries.push({ s: score(turn, m, 0, 0, near, skip), turn, m, x: 0, y: 0 });
    }
  }
  // The first look is coarse, and the right answer may be a step away from its best: polish many before choosing a few.
  tries.sort((a, b) => b.s - a.s);
  const polished = tries.slice(0, quick ? 14 : 70).map((t) => {
    const near = within(t.m * 1.1), skip = Math.max(1, near.length / (quick ? 260 : 500)), v = { ...t, s: score(t.turn, t.m, 0, 0, near, skip) }, far = 0.035 * side;
    for (let q = 1; q > 0.2; ) {
      let better = false;
      for (const u of [{ turn: v.turn + 0.04 * q }, { turn: v.turn - 0.04 * q }, { m: v.m * (1 + 0.035 * q) }, { m: v.m / (1 + 0.035 * q) }, { x: v.x + 8 * q }, { x: v.x - 8 * q }, { y: v.y + 8 * q }, { y: v.y - 8 * q }]) {
        const n = { ...v, ...u };
        if (Math.hypot(n.x, n.y) > far) continue;
        n.s = score(n.turn, n.m, n.x, n.y, near, skip);
        if (n.s > v.s + 1e-6) { Object.assign(v, n); better = true; }
      }
      if (!better) q /= 2;
    }
    return v;
  }).sort((a, b) => b.s - a.s);
  const out: Try[] = [];
  for (const t of polished) if (out.length < 7 && !out.some((o) => Math.abs(Math.log(o.m / t.m)) < 0.06 && Math.abs(Math.atan2(Math.sin(o.turn - t.turn), Math.cos(o.turn - t.turn))) < 0.1)) out.push(t);
  return out.map((t) => { const ref = make(t.turn - Math.PI / 2, t.m / scale); return ref && { ...ref, tx: ref.tx + t.x * scale, ty: ref.ty + t.y * scale, score: t.s }; }).filter((r) => !!r);
}

/**
 * The other way round: how much of what is *drawn* as road has a real road under it, beyond chance, 0..1. A few real
 * roads can be laid along drawn ones almost anywhere; that the drawn ones are then all accounted for is much rarer.
 */
export function explained(field: RoadField, ref: GeoRef, lines: LatLng[][], scale: number): number {
  const { w, h, d } = field, near = new Uint8Array(w * h), R = Math.max(3, Math.round(Math.max(w, h) * 0.006));
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = geoToPx(ref, l[i - 1]), b = geoToPx(ref, l[i]), n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / scale / 2));
    if (n > 4000) continue;
    for (let t = 0; t <= n; t++) {
      const x = Math.round((a.x + ((b.x - a.x) * t) / n) / scale), y = Math.round((a.y + ((b.y - a.y) * t) / n) / scale);
      if (x < -R || y < -R || x >= w + R || y >= h + R) continue;
      for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++) near.fill(1, yy * w + Math.max(0, x - R), yy * w + Math.min(w - 1, x + R) + 1);
    }
  }
  let road = 0, hit = 0, any = 0;
  for (let p = 0; p < near.length; p++) { any += near[p]; if (d[p] === 0) { road++; hit += near[p]; } }
  const chance = any / near.length, got = hit / Math.max(1, road);
  return Math.max(0, (got - chance) / Math.max(0.05, 1 - chance));
}

/** This many junctions agreeing is proof by itself: wrong placements never got any to agree. */
export const SURE_TIES = 10;
/**
 * With too few junctions to go by (a sign with only a few big roads), the fit as a whole must be good and clearly better
 * than every other answer, and account for the drawn roads (120 deliberate attempts to fool it reached 0.11; right ones 0.38).
 */
export const SURE_MATCH = 0.42, SURE_LEAD = 0.07, SURE_EXPLAINED = 0.22;

/**
 * Places a map by its roads. From `known` (a rough placement) if there is one; otherwise from a single pin, trying every
 * direction and scale. Returns null rather than a guess when nothing clearly fits.
 */
export function placeByRoads(r: Raster | RoadField, scale: number, lines: LatLng[][], known: GeoRef | null, pin: ControlPoint | null, make: (pin: ControlPoint, north: number, metersPerPx: number) => GeoRef | null,
  straight: (pins: ControlPoint[]) => GeoRef | null, bend: (ties: ControlPoint[], reach: number, noise: number) => GeoRef | null, range: [number, number] = [300, 9000], north?: number): RoadFit | null {
  if (!lines.length) return null;
  const field = 'd' in r ? r : roadField(r), side = Math.max(field.w, field.h);
  const starts = [...(known ? [{ ref: known, slack: 0.07 * side }] : []), ...(pin ? roughFromPin(field, pin, lines, scale, (n, m) => make(pin, n, m), range, north).map((ref) => ({ ref, slack: 0.035 * side })) : [])];
  const worth = (f: RoadFit) => f.match * (1 + Math.min(20, f.ties.length) / 10);
  const fits = starts.map((s) => pinRoads(field, s.ref, lines, scale, s.slack, straight, bend)).filter((f): f is RoadFit => !!f).sort((a, b) => worth(b) - worth(a));
  const best = fits[0];
  if (!best) return null;
  if (best.ties.length >= SURE_TIES) return best;
  if (explained(field, best.ref, lines, scale) < SURE_EXPLAINED) return null;
  // Is there a different answer that is nearly as good? Then neither is to be trusted.
  const spots = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => pxToGeo(best.ref, { x: x * field.w * scale, y: y * field.h * scale }));
  const apart = (f: RoadFit) => Math.max(...spots.map((g) => { const a = geoToPx(best.ref, g), b = geoToPx(f.ref, g); return Math.hypot(a.x - b.x, a.y - b.y); })) / (side * scale);
  const rival = Math.max(0, ...fits.slice(1).filter((f) => apart(f) > 0.08).map((f) => f.match));
  return best.match >= SURE_MATCH && best.match - rival >= SURE_LEAD ? best : null;
}
