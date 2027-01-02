import { bareBeyond } from './cutout';
import type { Raster } from './raster';
import { areaOf, inRing } from './ring';
import type { Px } from './types';

/**
 * What is the plan, and what is just near it? On a clean white print, everything drawn falls into groups with paper
 * between them: the plan itself, a legend, a warning, screws, the frame of the board. The plan is the group that covers
 * most. Lines of text beside it are its legend, which is shown on its own, apart from the map. The rest turns white.
 */
export type Role = 'map' | 'legend' | 'out';
export type Part = {
  /** In pixels of the picture. */
  box: { x0: number; y0: number; x1: number; y1: number };
  role: Role;
  /** Lines of text in it. */
  rows?: number;
};
export type Parts = { parts: Part[]; /** Small grid over the picture: which part each cell belongs to, -1 = none. */ grid: Int16Array; gw: number; gh: number; cell: number;
  /** What belongs to no part (faint lines in the open) stays too. */ rest: boolean;
  /** The border the map is drawn in, in pixels of the picture: nothing beyond it is map. */ ring?: Px[] };

const WORK = 700, MARGIN = 0.025;

const darkness = (r: Raster, i: number) => 255 - Math.min(r.data[i], r.data[i + 1], r.data[i + 2]);

/** Finds the separate things drawn on a clean print, and what each is. `all`: a park sign, where everything belongs to the map unless it is plainly a legend. */
export function planParts(r: Raster, all = false): Parts {
  const cell = Math.max(1, Math.ceil(Math.max(r.w, r.h) / WORK)), gw = Math.ceil(r.w / cell), gh = Math.ceil(r.h / cell), n = gw * gh;
  const ink = new Uint8Array(n);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const d = darkness(r, (y * r.w + x) * 4), g = ((y / cell) | 0) * gw + ((x / cell) | 0);
    if (d > ink[g]) ink[g] = d;
  }
  // Faint smudges join nothing together; marks a little apart (dashes, letters of a word) do belong together.
  const D = Math.max(2, Math.round(Math.max(gw, gh) * 0.006)), grown = spread(ink.map((v) => (v > 90 ? 1 : 0)), gw, gh, D);
  const label = new Int32Array(n).fill(-1), groups: { cells: number; ink: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  const stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (!grown[s] || label[s] >= 0) continue;
    const id = groups.length, g = { cells: 0, ink: 0, x0: gw, y0: gh, x1: 0, y1: 0 };
    label[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % gw, y = (p - x) / gw;
      g.cells++; if (ink[p] > 90) g.ink++;
      if (x < g.x0) g.x0 = x; if (x > g.x1) g.x1 = x; if (y < g.y0) g.y0 = y; if (y > g.y1) g.y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < gw - 1 ? p + 1 : -1, p - gw, p + gw]) if (q >= 0 && q < n && grown[q] && label[q] < 0) { label[q] = id; stack.push(q); }
    }
    groups.push(g);
  }
  const none: Parts = { parts: [], grid: new Int16Array(n).fill(-1), gw, gh, cell, rest: all };
  if (!groups.length) return none;
  const area = (g: (typeof groups)[number]) => (g.x1 - g.x0) * (g.y1 - g.y0);
  // A thin strip along the edge of the photo is the board's frame, or the end of the picture, not a plan.
  const frame = (g: (typeof groups)[number]) => {
    const w = g.x1 - g.x0, h = g.y1 - g.y0, touches = g.x0 <= 1 || g.y0 <= 1 || g.x1 >= gw - 2 || g.y1 >= gh - 2;
    return touches && (Math.min(w / gw, h / gh) < 0.06 || g.ink < 0.05 * area(g));
  };
  const rank = groups.map((g, i) => ({ i, v: frame(g) ? 0 : area(g) * Math.sqrt(g.ink) })).sort((a, b) => b.v - a.v);
  const main = rank[0].i;
  // Everything the plan encloses is part of it: pillars, room numbers, symbols.
  const shut = enclosed(label, main, gw, gh);
  const into = groups.map((g, i) => {
    if (i === main) return main;
    let t = 0, m = 0;
    for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) if (label[y * gw + x] === i) { t++; if (shut[y * gw + x]) m++; }
    return m > 0.6 * t ? main : i;
  });
  const slot = new Map<number, number>(), parts: Part[] = [], M = groups[main], size = Math.max(M.x1 - M.x0, M.y1 - M.y0);
  const boxOf = (g: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: g.x0 * cell, y0: g.y0 * cell, x1: Math.min(r.w, (g.x1 + 1) * cell), y1: Math.min(r.h, (g.y1 + 1) * cell) });
  slot.set(main, 0); parts.push({ box: boxOf(M), role: 'map' });
  const least = Math.max(6, M.ink * 0.0008), loose = groups.map((_g, i) => i).filter((i) => i !== main && into[i] === i && groups[i].ink >= least && !frame(groups[i]));
  // Things close together belong together: the rows of a legend, with their symbols.
  const drawing = (g: (typeof groups)[number]) => area(g) > 0.12 * area(M) && Math.min(g.x1 - g.x0, g.y1 - g.y0) > 0.12 * size; // another floor, not a legend
  const near = 0.037 * Math.max(size, 0.5 * Math.max(gw, gh)), block = new Map<number, number>(loose.map((i) => [i, i]));
  const root = (i: number): number => { let k = i; while (block.get(k) !== k) k = block.get(k)!; return k; };
  // The nearest first, and never so that the box round them takes in a piece of the plan: a warning below it is no row of the legend beside it.
  const under = new Int32Array((gw + 1) * (gh + 1)), round = new Map(loose.map((i) => [i, { ...groups[i] }]));
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) under[(y + 1) * (gw + 1) + x + 1] = under[y * (gw + 1) + x + 1] + under[(y + 1) * (gw + 1) + x] - under[y * (gw + 1) + x] + (label[y * gw + x] === main ? 1 : 0);
  const covers = (g: { x0: number; y0: number; x1: number; y1: number }) => under[(g.y1 + 1) * (gw + 1) + g.x1 + 1] - under[g.y0 * (gw + 1) + g.x1 + 1] - under[(g.y1 + 1) * (gw + 1) + g.x0] + under[g.y0 * (gw + 1) + g.x0], whole = under[under.length - 1];
  const pairs: [number, number, number][] = [];
  for (const a of loose) for (const b of loose) {
    if (a >= b || drawing(groups[a]) || drawing(groups[b])) continue;
    const p = groups[a], q = groups[b], dx = Math.max(0, p.x0 - q.x1, q.x0 - p.x1), dy = Math.max(0, p.y0 - q.y1, q.y0 - p.y1);
    if (dx < near && dy < near) pairs.push([Math.hypot(dx, dy), a, b]);
  }
  for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) {
    const u = root(a), v = root(b);
    if (u === v) continue;
    const p = round.get(u)!, q = round.get(v)!, both = { ...p, x0: Math.min(p.x0, q.x0), y0: Math.min(p.y0, q.y0), x1: Math.max(p.x1, q.x1), y1: Math.max(p.y1, q.y1) };
    if (covers(both) > covers(p) + covers(q) + 0.02 * whole) continue;
    block.set(u, v); round.set(v, both);
  }
  const blocks = new Map<number, number[]>();
  for (const i of loose) { const k = root(i); blocks.set(k, [...(blocks.get(k) ?? []), i]); }
  for (const list of blocks.values()) {
    const b = { x0: gw, y0: gh, x1: 0, y1: 0 };
    for (const i of list) { const g = groups[i]; b.x0 = Math.min(b.x0, g.x0); b.y0 = Math.min(b.y0, g.y0); b.x1 = Math.max(b.x1, g.x1); b.y1 = Math.max(b.y1, g.y1); }
    const away = Math.max(0, M.x0 - b.x1, b.x0 - M.x1, M.y0 - b.y1, b.y0 - M.y1), wide = b.x1 - b.x0, on = away === 0 && b.y0 >= M.y0 && b.y1 <= M.y1;
    const { letters, rows, share } = readable(ink, gw, b, new Set(list), label), text = letters >= 5 && share > 0.5 && !list.some((i) => drawing(groups[i]));
    let role: Role = 'out';
    if (all) role = text && rows >= 4 && letters >= 25 && !on ? 'legend' : 'map';
    else if (text && away < 0.9 * size) role = rows >= 3 || (wide > 0.18 * size && !on) || away > 0.12 * size ? 'legend' : 'map'; // a legend, a warning or a title; or else the name of something nearby
    else if (on && Math.max(wide, b.y1 - b.y0) < 0.1 * size) role = 'map';
    const at = parts.length;
    for (const i of list) slot.set(i, at);
    parts.push({ box: boxOf(b), role, ...(text ? { rows } : {}) });
  }
  const grid = new Int16Array(n);
  const inside = 0; // faint lines within the plan are the plan's
  for (let p = 0; p < n; p++) grid[p] = label[p] < 0 ? (shut[p] ? inside : -1) : slot.get(into[label[p]]) ?? -1;
  return { parts, grid, gw, gh, cell, rest: all };
}

/** More of it printed than this, and it is a picture, not a list. */
const DRAWN = 0.34;

/**
 * The same for a map with a border of its own, such as the circle of a park connector's sign: what is inside is the map, and
 * so are the small things right outside ("To Pasir Ris Park", the scale, the north arrow). A legend is still looked for there;
 * warnings, web addresses and the title are left out.
 */
export function ringParts(r: Raster, ring: Px[]): Parts {
  const xs = ring.map((p) => p.x), ys = ring.map((p) => p.y), box = { x0: Math.max(0, Math.min(...xs)), y0: Math.max(0, Math.min(...ys)), x1: Math.min(r.w, Math.max(...xs)), y1: Math.min(r.h, Math.max(...ys)) }, mx = (box.x0 + box.x1) / 2, my = (box.y0 + box.y1) / 2;
  // Everything but the map, on its own.
  const rest: Raster = { w: r.w, h: r.h, data: r.data.slice() as Uint8ClampedArray }, wide = ring.map((p) => ({ x: mx + (p.x - mx) * 1.012, y: my + (p.y - my) * 1.012 }));
  bareBeyond(rest, wide);
  for (let i = 0; i < rest.data.length; i += 4) { if (rest.data[i + 3]) rest.data[i] = rest.data[i + 1] = rest.data[i + 2] = 255; rest.data[i + 3] = 255; }
  const p = planParts(rest, true), { cell, gw, gh } = p, grid = new Int16Array(p.grid.length), parts: Part[] = [{ box, role: 'map' }], id = p.parts.map((q) => { parts.push({ ...q, role: 'out' }); return parts.length - 1; });
  for (let i = 0; i < grid.length; i++) { const x = (i % gw) * cell, y = Math.floor(i / gw) * cell, near = [0, cell].some((u) => [0, cell].some((v) => inRing(ring, { x: x + u, y: y + v }))); grid[i] = near ? 0 : p.grid[i] < 0 ? -1 : id[p.grid[i]]; }
  // The legend: lists of short lines, with their symbols, right under or beside the map. Of several, the nearest; its columns go together.
  // A second map beside it, often cut off by the edge of the photo, has lettering too, but a legend is mostly paper.
  const printed = (b: Part['box']) => { let on = 0, all = 0; for (let y = Math.floor(b.y0); y < Math.min(r.h, b.y1); y += 2) for (let x = Math.floor(b.x0); x < Math.min(r.w, b.x1); x += 2) { all++; if (darkness(r, (y * r.w + x) * 4) > 50) on++; } return on / Math.max(1, all); };
  const lists = parts.filter((q, i) => i > 0 && (q.rows ?? 0) >= 3 && printed(q.box) < DRAWN && q.box.y0 > box.y0 + 0.5 * (box.y1 - box.y0) && areaOf(q.box) < 0.5 * areaOf(box)).sort((a, b) => a.box.y0 - b.box.y0), first = lists[0];
  if (first) {
    const f = first.box, tall = f.y1 - f.y0;
    for (const q of parts.slice(1)) {
      const b = q.box, both = Math.min(b.y1, f.y1) - Math.max(b.y0, f.y0), gap = Math.max(b.x0 - f.x1, f.x0 - b.x1), h = b.y1 - b.y0;
      if (q === first || (both > 0.6 * Math.min(h, tall) && h > 0.5 * tall && h < 2.6 * tall && gap < 0.35 * (box.x1 - box.x0) && areaOf(b) < 0.14 * areaOf(box) && b.x0 > 0.01 * r.w && printed(b) < DRAWN)) q.role = 'legend';
    }
  }
  const R_ = (box.x1 - box.x0 + box.y1 - box.y0) / 4;
  for (const q of parts.slice(1)) { const b = q.box; if (q.role === 'out' && b.x0 > mx - 1.5 * R_ && b.x1 < mx + 1.5 * R_ && b.y0 > my - 1.07 * R_ && b.y1 < my + 1.07 * R_ && b.x1 - b.x0 < 0.6 * R_ && b.y1 - b.y0 < 0.25 * R_) q.role = 'map'; }
  return { parts, grid, gw, gh, cell, rest: false, ring };
}

/** How many letters there are in a block, and on how many lines. Letters are small marks of much the same height, side by side. */
function readable(ink: Uint8Array, w: number, b: { x0: number; y0: number; x1: number; y1: number }, own: Set<number>, label: Int32Array): { letters: number; rows: number; /** Of all the ink there, how much is letters. */ share: number } {
  const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, seen = new Uint8Array(bw * bh), marks: { x: number; y: number; h: number; w: number; ink: number }[] = [], stack: number[] = [];
  const is = (q: number) => { const p = (b.y0 + Math.floor(q / bw)) * w + b.x0 + (q % bw); return ink[p] > 90 && own.has(label[p]); };
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || !is(s)) continue;
    let x0 = bw, x1 = 0, y0 = bh, y1 = 0, n = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const q = stack.pop()!, x = q % bw, y = (q - x) / bw;
      n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const t of [x > 0 ? q - 1 : -1, x < bw - 1 ? q + 1 : -1, q - bw, q + bw]) if (t >= 0 && t < seen.length && !seen[t] && is(t)) { seen[t] = 1; stack.push(t); }
    }
    marks.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, h: y1 - y0 + 1, w: x1 - x0 + 1, ink: n });
  }
  // Letters may run together into words, so a mark may be wide, but not tall.
  const fair = marks.filter((m) => m.h >= 4 && m.h <= 34 && m.w <= 30 * m.h).sort((p, q) => p.h - q.h), usual = fair[fair.length >> 1]?.h ?? 0;
  const line = fair.filter((m) => m.h > 0.6 * usual && m.h < 1.6 * usual).sort((p, q) => p.y - q.y);
  let rows = 0, letters = 0;
  for (let i = 0; i < line.length;) {
    let k = i, n = 0;
    while (k < line.length && line[k].y - line[i].y < 0.7 * usual) { n += Math.max(1, line[k].w / (0.9 * line[k].h)); k++; }
    if (n >= 3) { rows++; letters += n; }
    i = k;
  }
  const sum = (l: typeof marks) => l.reduce((t, m) => t + m.ink, 0);
  return { letters, rows, share: sum(fair) / Math.max(1, sum(marks)) };
}

/** Cells within a square of side 2R+1 of a set one. */
function spread(m: Uint8Array, w: number, h: number, R: number): Uint8Array {
  const pass = (src: Uint8Array, n: number, lines: number, sn: number, sl: number) => {
    const out = new Uint8Array(src.length);
    for (let j = 0; j < lines; j++) for (let i = 0, last = -1e9, at = j * sl; i < n + R; i++) {
      if (i < n && src[at + i * sn]) last = i;
      if (i - R >= 0 && i - last <= 2 * R) out[at + (i - R) * sn] = 1;
    }
    return out;
  };
  return pass(pass(m, w, h, 1, w), h, w, w, 1);
}

/** What cannot be reached from the edge of the picture without crossing group `id`, once its doorways are closed. */
function enclosed(label: Int32Array, id: number, w: number, h: number): Uint8Array {
  const R = Math.round(Math.max(w, h) * 0.012), pad = R + 2, W = w + 2 * pad, H = h + 2 * pad;
  const m = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (label[y * w + x] === id) m[(y + pad) * W + x + pad] = 1;
  const wall = spread(m, W, H, R), out = new Uint8Array(W * H), stack = [0];
  out[0] = 1;
  while (stack.length) {
    const p = stack.pop()!, x = p % W;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < W * H && !out[q] && !wall[q]) { out[q] = 1; stack.push(q); }
  }
  const back = spread(out, W, H, R), res = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) res[y * w + x] = back[(y + pad) * W + x + pad] ? 0 : 1;
  return res;
}

/** Which part is at this spot (the smallest box, if several overlap)? -1 = none. */
export function partAt(p: Parts, x: number, y: number): number {
  let best = -1, size = Infinity;
  p.parts.forEach(({ box: b }, i) => {
    const s = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && s < size) { size = s; best = i; }
  });
  return best;
}

/** The box around what is kept, with a little white round it. */
export function keptBox(p: Parts, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const k = p.parts.filter((q) => q.role === 'map').map((q) => q.box);
  if (!k.length) return null;
  const x0 = Math.min(...k.map((b) => b.x0)), y0 = Math.min(...k.map((b) => b.y0)), x1 = Math.max(...k.map((b) => b.x1)), y1 = Math.max(...k.map((b) => b.y1));
  const m = Math.round((p.ring ? 0.4 : 1) * MARGIN * Math.max(x1 - x0, y1 - y0));
  return { x0: Math.max(0, x0 - m), y0: Math.max(0, y0 - m), x1: Math.min(w, x1 + m), y1: Math.min(h, y1 + m) };
}

/** Whether a spot of the picture, itself `scale` times larger than the one the parts were found on, is to be seen on the map. */
export function shows(p: Parts, x: number, y: number, scale = 1, role: Role = 'map'): boolean {
  const c = p.cell * scale, g = p.grid[Math.min(p.gh - 1, (y / c) | 0) * p.gw + Math.min(p.gw - 1, (x / c) | 0)];
  return g < 0 ? role === 'map' && p.rest : p.parts[g].role === role;
}

/** The picture cut down to the map, everything else pure white. */
export function keepParts(r: Raster, p: Parts, box = keptBox(p, r.w, r.h)): Raster {
  if (!box) return r;
  const w = box.x1 - box.x0, h = box.y1 - box.y0, data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + box.x0, Y = y + box.y0;
    if (!shows(p, X, Y)) continue;
    const i = (y * w + x) * 4, q = (Y * r.w + X) * 4;
    data[i] = r.data[q]; data[i + 1] = r.data[q + 1]; data[i + 2] = r.data[q + 2];
  }
  return { w, h, data };
}

/** The legend's pieces, in the order they are read: where each comes from. */
export function legendPieces(p: Parts, scale = 1): { x: number; y: number; w: number; h: number; rows: number }[] {
  const L = p.parts.filter((q) => q.role === 'legend').sort(({ box: a }, { box: b }) => (Math.abs(a.y0 - b.y0) > 0.5 * Math.min(a.y1 - a.y0, b.y1 - b.y0) ? a.y0 - b.y0 : a.x0 - b.x0));
  return L.map(({ box: b, rows }) => ({ x: Math.floor(b.x0 * scale), y: Math.floor(b.y0 * scale), w: Math.ceil((b.x1 - b.x0) * scale), h: Math.ceil((b.y1 - b.y0) * scale), rows: rows ?? 9 }));
}

/**
 * The pieces one under the other. A warning in giant letters beside a list in small ones would leave the list too small to
 * read once all of it has to fit on a phone, so such a piece is shrunk to the width of the list.
 */
export function stackLegend(pieces: { r: Raster; rows: number }[]): Raster | null {
  if (!pieces.length) return null;
  const lists = pieces.filter((p) => p.rows >= 3).map((p) => p.r.w), most = lists.length ? Math.max(...lists) : Infinity;
  const fit = pieces.map(({ r }) => (r.w > most ? shrinkTo(r, Math.round(most)) : r)), w = Math.max(...fit.map((r) => r.w)), pad = Math.max(6, Math.round(w * 0.02)), h = fit.reduce((t, r) => t + r.h + pad, pad), out: Raster = { w: w + 2 * pad, h, data: new Uint8ClampedArray((w + 2 * pad) * h * 4).fill(255) };
  let at = pad;
  for (const r of fit) { for (let y = 0; y < r.h; y++) (out.data as Uint8ClampedArray).set(r.data.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((at + y) * out.w + pad) * 4); at += r.h + pad; }
  return out;
}
function shrinkTo(r: Raster, w: number): Raster {
  const k = r.w / w, h = Math.max(1, Math.round(r.h / k)), data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 0, b = 0, c = 0, n = 0;
    for (let Y = Math.floor(y * k); Y < Math.min(r.h, Math.ceil((y + 1) * k)); Y++) for (let X = Math.floor(x * k); X < Math.min(r.w, Math.ceil((x + 1) * k)); X++) { const i = (Y * r.w + X) * 4; a += r.data[i]; b += r.data[i + 1]; c += r.data[i + 2]; n++; }
    const o = (y * w + x) * 4;
    if (n) { data[o] = a / n; data[o + 1] = b / n; data[o + 2] = c / n; }
  }
  return { w, h, data };
}

/** Marks a rectangle as the legend, whatever it was before. */
export function markLegend(p: Parts, box: Part['box']): Parts {
  const grid = p.grid.slice(), at = p.parts.length;
  for (let y = Math.max(0, Math.floor(box.y0 / p.cell)); y <= Math.min(p.gh - 1, Math.floor(box.y1 / p.cell)); y++) for (let x = Math.max(0, Math.floor(box.x0 / p.cell)); x <= Math.min(p.gw - 1, Math.floor(box.x1 / p.cell)); x++) grid[y * p.gw + x] = at;
  return { ...p, grid, parts: [...p.parts.map((q) => (q.role === 'legend' && q.box.x0 >= box.x0 && q.box.x1 <= box.x1 && q.box.y0 >= box.y0 && q.box.y1 <= box.y1 ? { ...q, role: 'out' as Role } : q)), { box, role: 'legend' }] };
}

/**
 * Where on a wall the board is, in a photo already straightened: from the spot with most short lines both level and
 * upright (which is what a plan is made of; wood grain and railings run one way only) outwards over whatever it is printed on, up to that material's edge.
 */
export function findBoard(r: Raster, lines: { a: { x: number; y: number }; b: { x: number; y: number } }[], blank?: (p: number) => boolean): Part['box'] | null {
  const k = Math.max(1, Math.max(r.w, r.h) / 420), w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, st = Math.max(1, Math.round(k)), c = new Float32Array(n * 3), off = new Uint8Array(n);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    const X = Math.min(r.w - st, Math.floor(x * k)), Y = Math.min(r.h - st, Math.floor(y * k)), q = Y * r.w + X;
    if (blank?.(q)) { off[p] = 1; continue; }
    let a = 0, b = 0, d = 0;
    for (let j = 0; j < st; j++) for (let i = 0, o = (q + j * r.w) * 4; i < st; i++, o += 4) { a += r.data[o]; b += r.data[o + 1]; d += r.data[o + 2]; }
    c[p * 3] = a / st / st; c[p * 3 + 1] = b / st / st; c[p * 3 + 2] = d / st / st;
  }
  const level = new Float64Array((w + 1) * (h + 1)), up = new Float64Array((w + 1) * (h + 1)), side = Math.max(r.w, r.h);
  for (const { a, b } of lines) {
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y), x = Math.floor((a.x + b.x) / 2 / k), y = Math.floor((a.y + b.y) / 2 / k);
    if (Math.hypot(dx, dy) > 0.3 * side || Math.min(dx, dy) > 0.05 * Math.max(dx, dy) || x < 0 || y < 0 || x >= w || y >= h) continue;
    (dx > dy ? level : up)[(y + 1) * (w + 1) + x + 1]++;
  }
  for (const t of [level, up]) for (let y = 1; y <= h; y++) for (let x = 1, row = 0; x <= w; x++) { const p = y * (w + 1) + x; row += t[p]; t[p] = t[p - w - 1] + row; }
  const S = (t: Float64Array, a: number, b: number, d: number, e: number) => t[e * (w + 1) + d] - t[b * (w + 1) + d] - t[e * (w + 1) + a] + t[b * (w + 1) + a];
  const R = Math.round(Math.max(w, h) * 0.09);
  let bx = 0, by = 0, top = 0;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R);
    const v = Math.sqrt(S(level, x0, y0, x1, y1) * S(up, x0, y0, x1, y1)) * (1 - 0.35 * Math.hypot(x / w - 0.5, y / h - 0.5)); // people aim at it
    if (v > top) { top = v; bx = x; by = y; }
  }
  if (top < 3) return null;
  // The material: the commonest shade there (lettering is dark in many shades, paper light in one), and its usual colour.
  const by8 = new Map<number, number[]>();
  for (let y = Math.max(0, by - R); y < Math.min(h, by + R); y++) for (let x = Math.max(0, bx - R); x < Math.min(w, bx + R); x++) { const p = y * w + x; if (off[p]) continue; const v = (0.299 * c[p * 3] + 0.587 * c[p * 3 + 1] + 0.114 * c[p * 3 + 2]) >> 3; for (const q of [v, v + 1]) { const l = by8.get(q); if (l) l.push(p); else by8.set(q, [p]); } }
  const own8 = [...by8.values()].sort((a, b) => b.length - a.length)[0] ?? [], med = [0, 1, 2].map((q) => { const v = own8.map((p) => c[p * 3 + q]).sort((a, b) => a - b); return v[v.length >> 1] ?? 0; });
  const own = new Float32Array(n * 3), on = new Uint8Array(n), stack: number[] = [];
  const gap = (p: number, a: number, b: number, d: number) => Math.abs(c[p * 3] - a) + Math.abs(c[p * 3 + 1] - b) + Math.abs(c[p * 3 + 2] - d);
  const add = (p: number, a: number, b: number, d: number) => { on[p] = 1; own[p * 3] = a; own[p * 3 + 1] = b; own[p * 3 + 2] = d; stack.push(p); };
  for (let y = Math.max(0, by - R); y < Math.min(h, by + R); y++) for (let x = Math.max(0, bx - R); x < Math.min(w, bx + R); x++) { const p = y * w + x; if (!off[p] && gap(p, med[0], med[1], med[2]) < 36) add(p, c[p * 3], c[p * 3 + 1], c[p * 3 + 2]); }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, a = own[p * 3], b = own[p * 3 + 1], d = own[p * 3 + 2];
    // A thin line is stepped over, if the same material goes on behind it: walls must not hold this in. An edge is where it does not.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let t = 1; t <= 5; t++) {
      const X = x + dx * t, Y = (p - x) / w + dy * t, q = Y * w + X;
      if (X < 0 || Y < 0 || X >= w || Y >= h || off[q]) break;
      if (on[q]) { if (t === 1) break; continue; }
      if (gap(q, a, b, d) > (t === 1 ? 26 : 16) || gap(q, med[0], med[1], med[2]) > 170) continue; // light may drift across a board, but not jump
      add(q, a * 0.8 + c[q * 3] * 0.2, b * 0.8 + c[q * 3 + 1] * 0.2, d * 0.8 + c[q * 3 + 2] * 0.2);
      break;
    }
  }
  const col = new Float32Array(w), row = new Float32Array(h);
  for (let p = 0; p < n; p++) if (on[p]) { col[p % w]++; row[Math.floor(p / w)]++; }
  // Sides: outwards from the plan for as long as a good part of the line is still board.
  const reach = (v: Float32Array, at: number) => { const most = Math.max(...v), least = 0.3 * most; let a = at, b = at; for (let i = at, miss = 0; i >= 0 && miss < 4; i--) if (v[i] >= least) { a = i; miss = 0; } else miss++; for (let i = at, miss = 0; i < v.length && miss < 4; i++) if (v[i] >= least) { b = i; miss = 0; } else miss++; return [a, b + 1]; };
  const [x0, x1] = reach(col, bx), [y0, y1] = reach(row, by);
  // Nothing outside may look as much like a plan as what is on it. If something does, the photo shows little else than the
  // board, and this was one room or one floor of it.
  let rival = 0;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
    if (x > x0 - R * 0.6 && x < x1 + R * 0.6 && y > y0 - R * 0.6 && y < y1 + R * 0.6) continue;
    const a = Math.max(0, x - R), b = Math.max(0, y - R), d = Math.min(w, x + R), e = Math.min(h, y + R), v = Math.sqrt(S(level, a, b, d, e) * S(up, a, b, d, e));
    if (v > rival) rival = v;
  }
  // Nor may lines run on across its edge: then the edge is only where glare or shade begins.
  const m = 0.012 * Math.max(w, h), inn = (p: { x: number; y: number }, e: number) => p.x / k > x0 + e && p.x / k < x1 - e && p.y / k > y0 + e && p.y / k < y1 - e;
  const crossing = lines.filter(({ a, b }) => (inn(a, m) && !inn(b, -m)) || (inn(b, m) && !inn(a, -m))).length;
  if ((x1 - x0) * (y1 - y0) < 0.02 * n || rival > 0.72 * top || crossing > 2) return null;
  // A board's edge is a straight line in the photo. A side without one is where shade or glare begins: nothing is cut there.
  const near = 0.02 * Math.max(w, h), along = (at: number, upright: boolean, a: number, b: number) => lines.reduce((t, l) => {
    const p = upright ? [l.a.y, l.b.y, l.a.x, l.b.x] : [l.a.x, l.b.x, l.a.y, l.b.y], u = Math.min(p[0], p[1]) / k, v = Math.max(p[0], p[1]) / k;
    return Math.abs(p[2] / k - at) < near && Math.abs(p[3] / k - at) < near && v - u > 0.04 * (b - a) ? t + Math.max(0, Math.min(v, b) - Math.max(u, a)) : t;
  }, 0) > 0.25 * (b - a);
  const L = along(x0, true, y0, y1), T = along(y0, false, x0, x1), Q = along(x1, true, y0, y1), B = along(y1, false, x0, x1);
  if (!L && !T && !Q && !B) return null;
  return { x0: L ? x0 * k : 0, y0: T ? y0 * k : 0, x1: Q ? Math.min(r.w, x1 * k) : r.w, y1: B ? Math.min(r.h, y1 * k) : r.h };
}
