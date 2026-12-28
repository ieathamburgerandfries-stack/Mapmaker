import type { Raster } from './raster';

/**
 * What is the plan, and what is just near it? On a clean white print, everything drawn falls into groups with paper
 * between them: the plan itself, a title, a legend, a second floor, the frame of the board. The plan is the group that
 * covers most; the rest turns white, unless the user taps it back.
 */
export type Part = {
  /** In pixels of the picture. */
  box: { x0: number; y0: number; x1: number; y1: number };
  keep: boolean;
};
export type Parts = { parts: Part[]; /** Small grid over the picture: which part each cell belongs to, -1 = none. */ grid: Int16Array; gw: number; gh: number; cell: number;
  /** What belongs to no part (faint lines in the open) stays too. */ rest: boolean };

const WORK = 700, MARGIN = 0.025;

const darkness = (r: Raster, i: number) => 255 - Math.min(r.data[i], r.data[i + 1], r.data[i + 2]);

/** Finds the separate things drawn on a clean print, and marks the plan among them. `all`: start with everything kept (a park sign's legend is useful). */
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
  const slot = new Map<number, number>(), parts: Part[] = [];
  const least = Math.max(6, groups[main].ink * 0.0015);
  for (const { i } of rank) {
    if (into[i] !== i || (i !== main && groups[i].ink < least)) continue;
    const g = groups[i];
    slot.set(i, parts.length);
    parts.push({
      box: { x0: g.x0 * cell, y0: g.y0 * cell, x1: Math.min(r.w, (g.x1 + 1) * cell), y1: Math.min(r.h, (g.y1 + 1) * cell) },
      keep: i === main || (all && !frame(g)),
    });
  }
  const grid = new Int16Array(n);
  const inside = slot.get(main)!; // faint lines within the plan are the plan's
  for (let p = 0; p < n; p++) grid[p] = label[p] < 0 ? (shut[p] ? inside : -1) : slot.get(into[label[p]]) ?? -1;
  return { parts, grid, gw, gh, cell, rest: all };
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
  const k = p.parts.filter((q) => q.keep).map((q) => q.box);
  if (!k.length) return null;
  const x0 = Math.min(...k.map((b) => b.x0)), y0 = Math.min(...k.map((b) => b.y0)), x1 = Math.max(...k.map((b) => b.x1)), y1 = Math.max(...k.map((b) => b.y1));
  const m = Math.round(MARGIN * Math.max(x1 - x0, y1 - y0));
  return { x0: Math.max(0, x0 - m), y0: Math.max(0, y0 - m), x1: Math.min(w, x1 + m), y1: Math.min(h, y1 + m) };
}

/** The picture cut down to the kept parts, everything else pure white. */
export function keepParts(r: Raster, p: Parts, box = keptBox(p, r.w, r.h)): Raster {
  if (!box) return r;
  const w = box.x1 - box.x0, h = box.y1 - box.y0, data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + box.x0, Y = y + box.y0, g = p.grid[((Y / p.cell) | 0) * p.gw + ((X / p.cell) | 0)];
    if (g < 0 ? !p.rest : !p.parts[g].keep) continue;
    const i = (y * w + x) * 4, q = (Y * r.w + X) * 4;
    data[i] = r.data[q]; data[i + 1] = r.data[q + 1]; data[i + 2] = r.data[q + 2];
  }
  return { w, h, data };
}
