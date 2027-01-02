import { slide } from './raster';
import { inkAt, Inks, labOf } from './parkColours';
import type { Raster } from './raster';

/**
 * One colour for each printed area. Print has an edge; stains, shade and fading have none. So the areas are told apart by
 * the edges in the photo, each decides by majority which of the map's inks it is, and is then filled with that.
 * `ink`: for every pixel the number of its ink, NONE where it is unclear, WALL on an edge. `mark`: 1 where something is written on it, 2 where there may be a faint thin line.
 */
export type Fill = { w: number; h: number; ink: Uint8Array; mark: Uint8Array };
export const NONE = 255, WALL = 254;
type Seen = { id: number; size: number; c: number[] };

export function fillAreas(photo: Raster, clean: Raster, inks: Inks): Fill {
  const { w, h, data: d } = photo, n = w * h, R = Math.max(2, Math.round(Math.max(w, h) / 380)), lab = [0, 1, 2].map(() => new Float32Array(n));
  for (let p = 0, i = 0; p < n; p++, i += 4) { const c = labOf(d[i], d[i + 1], d[i + 2]); for (let k = 0; k < 3; k++) lab[k][p] = c[k]; }
  // Lettering and fine lines taken away: dark ones first, then white ones.
  const L = lab[0], close = slide(slide(L, w, h, R, true), w, h, R, false), open = slide(slide(L, w, h, R, false), w, h, R, true), mark = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (close[p] - L[p] > 17 || L[p] - open[p] > 17) mark[p] = 1;
  const near = slide(Float32Array.from(mark), w, h, 1, true);
  // Smoothed over what is not lettering.
  const soft = lab.map((v) => {
    const o = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, m = 0; for (let Y = Math.max(0, y - 1); Y <= Math.min(h - 1, y + 1); Y++) for (let X = Math.max(0, x - 1); X <= Math.min(w - 1, x + 1); X++) { const q = Y * w + X; if (!near[q]) { s += v[q]; m++; } } o[y * w + x] = m ? s / m : v[y * w + x]; }
    return o;
  });
  const wall = new Uint8Array(n), step = (p: number, q: number) => Math.hypot(soft[0][p] - soft[0][q], soft[1][p] - soft[1][q], soft[2][p] - soft[2][q]);
  for (let y = 2; y < h - 2; y++) for (let x = 2, p = y * w + 2; x < w - 2; x++, p++) if (near[p] || Math.max(step(p - 2, p + 2), step(p - 2 * w, p + 2 * w)) > EDGE) wall[p] = 1;
  // Areas between the edges, and their vote.
  const area = new Int32Array(n).fill(-1), queue = new Int32Array(n), won: number[] = [], seen: Seen[] = [], guess = new Map<number, number>(), least = Math.max(40, n / 25000);
  for (let s = 0; s < n; s++) {
    if (area[s] >= 0 || wall[s]) continue;
    const id = won.length, votes = new Map<number, number>(); const c = [0, 0, 0]; let end = 1, all = 0; queue[0] = s; area[s] = id;
    for (let q = 0; q < end; q++) {
      const p = queue[q], x = p % w;
      const k = inkAt(clean, inks, p); votes.set(k, (votes.get(k) ?? 0) + 1); all++;
      for (let i = 0; i < 3; i++) c[i] += soft[i][p];
      if (x > 0 && area[p - 1] < 0 && !wall[p - 1]) { area[p - 1] = id; queue[end++] = p - 1; }
      if (x < w - 1 && area[p + 1] < 0 && !wall[p + 1]) { area[p + 1] = id; queue[end++] = p + 1; }
      if (p >= w && area[p - w] < 0 && !wall[p - w]) { area[p - w] = id; queue[end++] = p - w; }
      if (p < n - w && area[p + w] < 0 && !wall[p + w]) { area[p + w] = id; queue[end++] = p + w; }
    }
    // Shades that belong to no ink do not vote, but they do count.
    let best = NONE, top = 0, named = 0;
    for (const [k, v] of votes) if (k !== NONE && inks.list[k].name && inks.list[k].name !== 'black') { named += v; if (v > top) { top = v; best = k; } }
    seen.push({ id, size: end, c: c.map((v) => v / end) });
    won.push(end >= least && top > 0.55 * named && top > 0.4 * all ? best : NONE);
    if (won[id] === NONE) continue;
    // Where an edge has a gap, two areas run into one, and the smaller would be painted over. A large piece of it in an ink
    // of its own, with an edge nearly all round, is an area by itself. A reflection has no edge.
    for (const [k, v] of votes) {
      if (k === best || k === NONE || !inks.list[k].name || inks.list[k].name === 'black' || v < Math.max(8 * least, 0.02 * end)) continue;
      const mine = queue.slice(0, end).filter((p) => inkAt(clean, inks, p) === k), rest = new Set(mine);
      for (const p0 of mine) {
        if (!rest.delete(p0)) continue;
        const piece = [p0]; let walls = 0, open = 0;
        for (let q = 0; q < piece.length; q++) { const p = piece[q]; for (const o of [p - 1, p + 1, p - w, p + w]) if (wall[o]) walls++; else if (rest.delete(o)) piece.push(o); else if (area[o] === id && inkAt(clean, inks, o) !== k) open++; }
        if (piece.length < 8 * least || walls < 3 * open) continue;
        const own = won.length, mid = [0, 0, 0];
        for (const p of piece) { area[p] = own; for (let i = 0; i < 3; i++) mid[i] += soft[i][p]; }
        won.push(k); seen.push({ id: own, size: piece.length, c: mid.map((t) => t / piece.length) });
      }
    }
  }
  // Whoever could not decide goes with the area that looks most like it on the photo, if one does.
  const sure = seen.filter((a) => a.size >= least && won[a.id] !== NONE), like = (a: Seen, b: Seen) => Math.hypot(0.7 * (a.c[0] - b.c[0]), a.c[1] - b.c[1], a.c[2] - b.c[2]);
  for (const a of seen) {
    if (won[a.id] !== NONE || a.size < least / 2) continue;
    const near = sure.map((b) => ({ b, d: like(a, b) + 60 * (least / b.size) })).sort((p, q) => p.d - q.d)[0];
    if (near && near.d < ALIKE) guess.set(a.id, won[near.b.id]);
  }
  for (const [id, k] of guess) won[id] = k;
  const ink = new Uint8Array(n);
  for (let p = 0; p < n; p++) ink[p] = area[p] < 0 ? WALL : won[area[p]];
  // Under lettering lies what lies round it, if that is one colour.
  const done = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    if (!near[s] || done[s]) continue;
    const round = new Map<number, number>(); let end = 1, all = 0; queue[0] = s; done[s] = 1;
    for (let q = 0; q < end; q++) {
      const p = queue[q], x = p % w;
      for (const o of [x > 0 ? p - 1 : p, x < w - 1 ? p + 1 : p, p >= w ? p - w : p, p < n - w ? p + w : p]) {
        if (near[o]) { if (!done[o]) { done[o] = 1; queue[end++] = o; } } else if (ink[o] !== WALL) { round.set(ink[o], (round.get(ink[o]) ?? 0) + 1); all++; }
      }
    }
    const [k, v] = [...round].sort((a, b) => b[1] - a[1])[0] ?? [NONE, 0], to = v > 0.9 * all ? k : NONE;
    for (let q = 0; q < end; q++) ink[queue[q]] = to;
  }
  const some = Uint8Array.from(slide(near, w, h, 1, true));
  for (let p = 0; p < n; p++) if (!some[p] && (close[p] - L[p] > FAINT || L[p] - open[p] > FAINT)) some[p] = 2;
  return { w, h, ink, mark: some };
}
/** How alike, in CIELAB, two areas of a photo have to be to count as one ink. */
const ALIKE = 9;
/** How sharp a change of colour has to be, over four pixels, to be the edge of something printed. */
const EDGE = 8;
/** A thin line this much darker or paler than its surroundings may be print, however faint. */
const FAINT = 5;
