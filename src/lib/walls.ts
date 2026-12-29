import { Raster, simplify } from './raster';
import type { Px } from './types';

/**
 * A floor plan redrawn in two values only: walls and lettering black, everything else white. What is what gets decided on a
 * small copy. Walls are then drawn anew, as true straight lines; lettering and curves come from the full picture, so
 * they stay as sharp as the photo.
 *
 * Kept: lines that run on, solid pillars, and lettering, coloured lettering too. Left out: symbols, coloured routes, and the
 * hatching of stairs and escalators, of which only the frame stays. The outer wall is closed all the way round, also
 * across doors and glass.
 */
export type Stroke = { a: Px; b: Px; /** Half its thickness. */ r: number };
export type Walls = {
  /** Small copy: 1 where the picture's own dark pixels are kept. */ keep: Float32Array;
  /** How dark they have to be, there. */ least: Float32Array;
  /** Lines drawn anew, in pixels of the picture. */ strokes: Stroke[];
  w: number; h: number;
  /** Pixels of the picture to one of the small copy. */ k: number;
  /** The outer wall, in pixels of the picture. */ rim: Px[][];
  /** Share of the picture inside it. */ inside: number;
};
type Grid = { w: number; h: number };
const WORK = 1600;

/** Marks made wider by R on all sides, or, with `on` = 0, narrower. A square, so that right angles stay sharp. */
function grow(m: Uint8Array, { w, h }: Grid, R: number, on = 1): Uint8Array {
  if (R < 1) return m;
  const pass = (src: Uint8Array, n: number, rows: number, step: number, hop: number) => {
    const out = new Uint8Array(src.length).fill(1 - on);
    for (let j = 0; j < rows; j++) for (let i = 0, last = -1e9, at = j * hop; i < n + R; i++) {
      if (i < n && src[at + i * step] === on) last = i;
      if (i >= R && i - last <= 2 * R) out[at + (i - R) * step] = on;
    }
    return out;
  };
  return pass(pass(m, w, h, 1, w), h, w, w, 1);
}
const close = (m: Uint8Array, g: Grid, R: number) => grow(grow(m, g, R), g, R, 0);
const open = (m: Uint8Array, g: Grid, R: number) => grow(grow(m, g, R, 0), g, R);

type Blob = { at: number; n: number; x0: number; y0: number; x1: number; y1: number };
/** Connected marks, diagonals included. */
function blobs(m: Uint8Array, { w, h }: Grid): { label: Int32Array; list: Blob[] } {
  const label = new Int32Array(w * h).fill(-1), list: Blob[] = [], stack: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || label[s] >= 0) continue;
    const id = list.length, b: Blob = { at: s, n: 0, x0: w, y0: h, x1: 0, y1: 0 };
    label[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      b.n++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const q = v * w + u; if (m[q] && label[q] < 0) { label[q] = id; stack.push(q); } }
    }
    list.push(b);
  }
  return { label, list };
}

/** The ground the building covers, for one width of gap that counts as closed. */
function covered(ink: Uint8Array, veil: Uint8Array, g: Grid, R: number, thin: number): { m: Uint8Array; n: number } {
  // A margin, so that closing works at the edge of the picture too.
  const P = R + 2, W = g.w + 2 * P, H = g.h + 2 * P, big = new Uint8Array(W * H), cloth = new Uint8Array(W * H);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const p = y * g.w + x, q = (y + P) * W + P + x; if (ink[p]) big[q] = 1; else if (veil[p]) cloth[q] = 1; }
  const flood = (stop: Uint8Array) => {
    const shut = close(stop, { w: W, h: H }, R), o = new Uint8Array(W * H), stack = [0];
    o[0] = 1;
    while (stack.length) { const p = stack.pop()!, x = p % W; for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < o.length && !o[q] && !shut[q]) { o[q] = 1; stack.push(q); } }
    return o;
  };
  const open1 = flood(big), out = open1.map((v) => 1 - v);
  if (veil.some((v) => v)) {
    // A label may hide the wall just where it closes a room. Such a room counts if hardly any of its edge is label;
    // otherwise it is the open space between two wings, with a label across.
    const both = big.map((v, p) => v || cloth[p]), open2 = flood(both), more = open1.map((v, p) => (v && !open2[p] && !cloth[p] ? 1 : 0)), { label: L, list } = blobs(more, { w: W, h: H });
    const edge = list.map(() => [0, 0]);
    for (let p = W; p < more.length - W; p++) if (more[p]) for (const q of [p - 1, p + 1, p - W, p + W]) if (!more[q]) { edge[L[p]][0]++; if (cloth[q]) edge[L[p]][1]++; }
    for (let p = 0; p < out.length; p++) if (more[p] && edge[L[p]][1] < 0.14 * edge[L[p]][0] && list[L[p]].n > 4 * R * R) out[p] = 1;
  }
  // Lines that stick out or stand alone outside are not the building.
  const body = open(out, { w: W, h: H }, thin), { label, list } = blobs(body, { w: W, h: H });
  const main = list.reduce((a, b, i) => (b.n > (list[a]?.n ?? 0) ? i : a), 0), m = new Uint8Array(g.w * g.h);
  let n = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const l = label[(y + P) * W + x + P]; if (l >= 0 && list[l].n > 0.04 * list[main].n) { m[y * g.w + x] = 1; n++; } }
  return { m, n };
}

/** The edge of each filled area, as closed lines through the middle of its outermost pixels. */
function edges(m: Uint8Array, { w, h }: Grid): Px[][] {
  const seen = new Uint8Array(w * h), out: Px[][] = [], D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], has = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!has(x, y) || has(x, y - 1) || has(x - 1, y) || seen[y * w + x]) continue;
    // Is it the outside of its area, and not the rim of a hole? Areas here have none.
    const line: Px[] = [];
    let X = x, Y = y, d = 0;
    for (let n = 0; n < 8 * (w + h) * 4; n++) {
      line.push({ x: X, y: Y }); seen[Y * w + X] = 1;
      let t = 0;
      for (; t < 8; t++) { const e = (d + 5 + t) % 8; if (has(X + D[e][0], Y + D[e][1])) { d = e; X += D[e][0]; Y += D[e][1]; break; } }
      if (t === 8 || (X === x && Y === y)) break;
    }
    if (line.length > 40) out.push(line);
  }
  return out;
}
/** A closed line with fewer corners. */
function tidy(line: Px[], eps: number): Px[] {
  let far = 0, d = 0;
  line.forEach((q, i) => { const e = Math.hypot(q.x - line[0].x, q.y - line[0].y); if (e > d) { d = e; far = i; } });
  return [...simplify(line.slice(0, far + 1), eps).slice(0, -1), ...simplify([...line.slice(far), line[0]], eps).slice(0, -1)];
}

/** Edges that are nearly level or upright made exactly so, and the corners between them put where they cross. */
function squareUp(line: Px[], least: number): Px[] {
  type Side = { a: Px; b: Px; way: 'h' | 'v' | null; at: number };
  const n = line.length;
  let side: Side[] = line.map((a, i) => { const b = line[(i + 1) % n], dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y), way = dy < 0.13 * dx || (dx >= least && dy <= 1.5) ? 'h' as const : dx < 0.13 * dy || (dy >= least && dx <= 1.5) ? 'v' as const : null; return { a, b, way, at: way === 'h' ? (a.y + b.y) / 2 : (a.x + b.x) / 2 }; });
  // A short slanting piece between two square ones is a corner that was cut.
  side = side.filter((s, i) => s.way || Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > least || !side[(i + side.length - 1) % side.length].way || !side[(i + 1) % side.length].way);
  const out: Px[] = [];
  side.forEach((s, i) => {
    const t = side[(i + 1) % side.length];
    if (s.way && t.way && s.way !== t.way) out.push(s.way === 'h' ? { x: t.at, y: s.at } : { x: s.at, y: t.at });
    else if (s.way && s.way === t.way) { const mid = s.way === 'h' ? (s.b.x + t.a.x) / 2 : (s.b.y + t.a.y) / 2; if (Math.abs(s.at - t.at) < 1.2) { t.at = s.at; return; } out.push(...(s.way === 'h' ? [{ x: mid, y: s.at }, { x: mid, y: t.at }] : [{ x: s.at, y: mid }, { x: t.at, y: mid }])); }
    else if (s.way) out.push(s.way === 'h' ? { x: t.a.x, y: s.at } : { x: s.at, y: t.a.y });
    else if (t.way) out.push(t.way === 'h' ? { x: s.b.x, y: t.at } : { x: t.at, y: s.b.y });
    else out.push(s.b);
  });
  return out.length > 3 ? out : line;
}

/** Straight stretches of wall, longest first, each as one line; what they cover is taken out of `wall`. */
function straighten(wall: Uint8Array, g: Grid, E: number, thick: number): Stroke[] {
  const { w, h } = g, need = Math.max(8, Math.round(0.013 * E)), out: Stroke[] = [], n = w * h, TURNS = 24, cap = 6 * need;
  // For every pixel, the way in which the ink runs on furthest.
  const way = new Int8Array(n).fill(-1), len = new Float32Array(n);
  const fat = grow(wall, g, 1);
  const steps = Array.from({ length: TURNS }, (_, t) => { const c = Math.cos((t * Math.PI) / TURNS), s = Math.sin((t * Math.PI) / TURNS); return Array.from({ length: cap + 1 }, (_, i) => [Math.round(i * c), Math.round(i * s)] as const); });
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    if (!wall[p]) continue;
    for (const t of ORDER) {
      if (len[p] >= 2 * need && t % 12) break; // plainly level or upright
      // A thin slanting line is a staircase of pixels: it may step aside by one.
      const on = t % 12 ? fat : wall;
      let l = 1;
      for (const s of [1, -1]) for (let i = 1; i <= cap; i++) { const X = x + s * steps[t][i][0], Y = y + s * steps[t][i][1]; if (X < 0 || Y < 0 || X >= w || Y >= h || !on[Y * w + X]) break; l++; }
      if (t % 12) l = l < 2.2 * need ? 0 : l * 0.8; // level and upright come first; a door's swing is not a wall
      if (l > len[p]) { len[p] = l; way[p] = t; }
    }
    if (len[p] < need) way[p] = -1;
  }
  const seen = new Uint8Array(n), stack: number[] = [];
  for (let s = 0; s < n; s++) {
    if (way[s] < 0 || seen[s]) continue;
    const t0 = way[s], px: number[] = [];
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      px.push(p);
      for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) { const q = v * w + u; if (seen[q] || way[q] < 0) continue; const d = Math.abs(way[q] - t0); if (Math.min(d, TURNS - d) <= 1) { seen[q] = 1; stack.push(q); } }
    }
    if (px.length < need) continue;
    let mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
    for (const p of px) { mx += p % w; my += Math.floor(p / w); }
    mx /= px.length; my /= px.length;
    for (const p of px) { const x = (p % w) - mx, y = Math.floor(p / w) - my; xx += x * x; xy += x * y; yy += y * y; }
    const r = 0.5 * Math.atan2(2 * xy, xx - yy), c = Math.cos(r), d = Math.sin(r);
    let lo = Infinity, hi = -Infinity, off = 0;
    const cols = new Set<number>();
    for (const p of px) { const x = (p % w) - mx, y = Math.floor(p / w) - my, a = c * x + d * y, b = c * y - d * x; if (a < lo) lo = a; if (a > hi) hi = a; off += b * b; cols.add(Math.round(a)); }
    const long = hi - lo + 1, wide = px.length / cols.size;
    // Bent, or a filled shape: stays as it is in the picture.
    if (long < need || Math.sqrt(off / px.length) > 0.3 * wide + 0.75 || long < 2.5 * wide) continue;
    const half = Math.max(0.7, Math.min(wide, 3 * thick) / 2);
    // As good as level or upright: exactly so, if that moves the ends by less than a pixel.
    let C = c, S = d;
    if (Math.abs(S) * long < 1.6) { C = Math.sign(C) || 1; S = 0; } else if (Math.abs(C) * long < 1.6) { C = 0; S = Math.sign(S) || 1; }
    out.push({ a: { x: mx + C * lo, y: my + S * lo }, b: { x: mx + C * hi, y: my + S * hi }, r: half });
    const cover = Math.ceil(half + 1.2);
    for (const p of px) for (let v = -cover; v <= cover; v++) for (let u = -cover; u <= cover; u++) {
      const X = (p % w) + u, Y = Math.floor(p / w) + v;
      if (X < 0 || Y < 0 || X >= w || Y >= h || way[Y * w + X] >= 0 && way[Y * w + X] !== t0) continue;
      if (Math.abs(c * (Y - my) - d * (X - mx)) <= half + 1.2) wall[Y * w + X] = 0;
    }
  }
  return out;
}
const ORDER = [0, 12, 6, 18, 3, 9, 15, 21, 1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 16, 17, 19, 20, 22, 23];

/** Decides what is wall. Null when there is no plan to be seen: nothing closed, or next to nothing. */
export function findWalls(r: Raster): Walls | null {
  const k = Math.max(1, Math.max(r.w, r.h) / WORK), w = Math.floor(r.w / k), h = Math.floor(r.h / k), g = { w, h }, n = w * h, E = Math.max(w, h), step = Math.max(1, Math.round(k));
  const ink = new Uint8Array(n), hue = new Uint8Array(n), dark = new Uint8Array(n), any = new Uint8Array(n);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let a = 0, b = 0, c = 0;
    const X = Math.min(r.w - step, Math.floor(x * k)), Y = Math.min(r.h - step, Math.floor(y * k));
    for (let j = 0; j < step; j++) for (let i = 0, o = ((Y + j) * r.w + X) * 4; i < step; i++, o += 4) { a += r.data[o]; b += r.data[o + 1]; c += r.data[o + 2]; }
    a /= step * step; b /= step * step; c /= step * step;
    dark[p] = depth(a, b, c);
    if (isHue(a, b, c)) hue[p] = 1; else if (dark[p] > DARK) ink[p] = 1;
  }
  // How thick a wall is: the usual length of a run of ink across it.
  const runs: number[] = [];
  for (let y = 0; y < h; y += 3) for (let x = 0, t = 0; x <= w; x++) if (x < w && ink[y * w + x]) t++; else { if (t) runs.push(t); t = 0; }
  runs.sort((a, b) => a - b);
  const thick = Math.max(1, runs[Math.floor(runs.length * 0.4)] ?? 1);
  // Only walls are followed under labels and through pale stretches, not lettering.
  const lone = blobs(ink, g), firm = lone.list.map((b, i) => { const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1; return isWall(b, lone.label, i, ink, g, E, thick) || (Math.max(bw, bh) > 0.012 * E && (b.n < 0.3 * bw * bh || Math.min(bw, bh) <= 1.8 * thick)); }), base = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (lone.label[p] >= 0 && firm[lone.label[p]]) base[p] = 1;
  const under = seeThrough(ink, base, hue, dark, g, E);

  const first = blobs(under, g), wall = new Uint8Array(n), hold = first.list.map((b, i) => isWall(b, first.label, i, under, g, E, thick));
  for (let p = 0; p < n; p++) if (first.label[p] >= 0 && hold[first.label[p]]) wall[p] = 1;

  // Hatching: lines so close together that they run into one when the gaps are filled.
  const r1 = Math.max(2, Math.round(E * 0.0034)), r2 = Math.max(3, Math.round(E * 0.0055)), core = open(close(wall, g, r1), g, r2), hatch = blobs(core, g), fill = new Uint8Array(n);
  const solid = hatch.list.map((b) => {
    let t = 0, m = 0, deep = 0, top = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const p = y * w + x; if (core[p]) { m++; t += under[p]; deep += dark[p]; if (dark[p] > top) top = dark[p]; } }
    return t > 0.85 * m && deep / m > (Math.min(b.x1 - b.x0, b.y1 - b.y0) < 0.012 * E ? 0.84 : 0.93) * top; // evenly black: a pillar or a thick wall
  });
  for (let p = 0; p < n; p++) if (hatch.label[p] >= 0 && !solid[hatch.label[p]]) fill[p] = 1;
  // Of stairs and the like only the frame is drawn, where they fill one.
  // The outer wall is judged with them in it: they often stand against it.
  const outer = wall.map((v, p) => v || fill[p]), inner = grow(fill, g, Math.max(1, Math.round(thick * 0.6)), 0), boxed = new Set<number>(), frames: Stroke[] = [];
  hatch.list.forEach((b, i) => { if (solid[i]) return; const f = frameRound(b, hatch.label, i, w, thick); if (f.length) boxed.add(i); frames.push(...f); });
  for (let p = 0; p < n; p++) if (fill[p]) wall[p] = boxed.has(hatch.label[p]) || inner[p] ? 0 : 1;
  for (const f of frames) mark(wall, g, f, f.r);

  // The outer wall. The narrowest gap that has to be closed for the building to hold together is the right one.
  const thin = Math.max(2, Math.round(thick * 0.9)), most = covered(outer, hue, g, Math.round(E * 0.022), thin);
  let body = most;
  for (const f of [0.003, 0.005, 0.0075, 0.01, 0.014, 0.018]) { const c = covered(outer, hue, g, Math.max(2, Math.round(E * f)), thin); if (c.n > 0.955 * most.n) { body = c; break; } }
  if (body.n < 0.08 * n) return null;
  // A small room whose wall has a wider gap still belongs to it: closed in on nearly all sides, unlike a corner between wings.
  {
    const more = most.m.map((v, p) => (v && !body.m[p] ? 1 : 0)), { label, list } = blobs(more, g), rim = list.map(() => [0, 0]), wide = grow(outer, g, 2);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (more[p] && !(more[p - 1] && more[p + 1] && more[p - w] && more[p + w])) { rim[label[p]][0]++; if (wide[p] || hue[p]) rim[label[p]][1]++; } }
    for (let p = 0; p < n; p++) if (more[p] && list[label[p]].n > (0.014 * E) ** 2 && rim[label[p]][1] > 0.92 * rim[label[p]][0]) body.m[p] = 1;
    body = { m: close(body.m, g, 1), n: body.n };
  }
  const T = Math.max(2, thick * 1.35), rim = edges(grow(body.m, g, Math.max(1, Math.floor(T / 2)), 0), g).map((l) => squareUp(tidy(l, Math.max(1.3, 0.0013 * E)), Math.max(5, 0.0125 * E)));
  for (let p = 0; p < n; p++) if (!body.m[p]) wall[p] = 0;
  const strokes = rim.flatMap((l) => l.map((a, i) => ({ a, b: l[(i + 1) % l.length], r: T / 2 })));
  // The outer wall is drawn; the picture's own is not needed beside it.
  const near = new Uint8Array(n);
  for (const s of strokes) mark(near, g, s, s.r + 1.3);
  for (let p = 0; p < n; p++) if (near[p]) wall[p] = 0;
  const whole = wall.slice(), found = straighten(wall, g, E, thick);
  // Lines are followed to where the ink ends, so that they meet the wall they run into.
  for (const l of found) for (const [p, q] of [[l.a, l.b], [l.b, l.a]]) {
    const L = Math.hypot(p.x - q.x, p.y - q.y) || 1, ux = (p.x - q.x) / L, uy = (p.y - q.y) / L;
    let miss = 0, i = 1, good = 0;
    for (; i < 0.02 * E && miss < 3; i++) {
      const x = Math.round(p.x + i * ux), y = Math.round(p.y + i * uy);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) break;
      const o = y * w + x;
      if (near[o]) { good = i + Math.ceil(T); break; }
      const slant = Math.min(Math.abs(ux), Math.abs(uy)) > 0.05, side = Math.abs(ux) > Math.abs(uy) ? w : 1;
      if (whole[o] || (slant && (whole[o + side] || whole[o - side]))) { good = i; miss = 0; } else miss++;
    }
    p.x += good * ux; p.y += good * uy;
  }
  strokes.push(...found.map((s) => ({ ...s, r: Math.max(0.75, s.r) })));
  // Crumbs along the lines, and the swing of doors.
  const rest = blobs(wall, g), stay = rest.list.map((b) => { const long = Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1, short = Math.min(b.x1 - b.x0, b.y1 - b.y0) + 1; if (long > 0.026 * E) return true;
    if (short >= 0.0065 * E && long < 2 * short && isBox(b, wall, g)) return true;
    return (short > 1.7 * thick && short >= 0.004 * E && b.n > 0.78 * (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1)); });
  for (let p = 0; p < n; p++) if (wall[p] && !stay[rest.label[p]]) wall[p] = 0;

  // Lettering, whatever its colour.
  for (let p = 0; p < n; p++) any[p] = (hue[p] && dark[p] > 45) || (ink[p] && !(first.label[p] >= 0 && hold[first.label[p]])) ? 1 : 0;
  const marks = blobs(any, g), words = lettering(marks, any, hue, dark, g, E), least = new Float32Array(n).fill(DARK), text = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (any[p] && words[marks.label[p]]) { text[p] = 1; least[p] = words[marks.label[p]]; }
  labels(hue, dark, g, E, text, least);
  const keep = grow(wall, g, 1), page = grow(text, g, 1);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!page[p]) continue; keep[p] = 1; if (!text[p]) { let v = 0; for (const q of [p - 1, p + 1, p - w, p + w, p - w - 1, p - w + 1, p + w - 1, p + w + 1]) if (text[q] && (v === 0 || Math.abs(least[q]) > Math.abs(v))) v = least[q]; if (v < 0) keep[p] = 0; else if (v) least[p] = v; } }
  const up = (q: Px) => ({ x: (q.x + 0.5) * k - 0.5, y: (q.y + 0.5) * k - 0.5 });
  return { keep: Float32Array.from(keep), least, w, h, k, inside: body.n / n, rim: rim.map((l) => l.map(up)), strokes: strokes.map((s) => ({ a: up(s.a), b: up(s.b), r: s.r * k })) };
}

/** The sides of the box a filled area makes, however it is turned; none if it makes none. */
function frameRound(b: Blob, label: Int32Array, id: number, w: number, thick: number): Stroke[] {
  let best: { t: number; x0: number; x1: number; y0: number; y1: number; area: number } | null = null;
  for (let t = 0; t < 30; t++) {
    const c = Math.cos((t * Math.PI) / 60), s = Math.sin((t * Math.PI) / 60);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (label[y * w + x] === id) { const u = c * x + s * y, v = c * y - s * x; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
    const area = (x1 - x0 + 1) * (y1 - y0 + 1) * (t ? 1.03 : 1);
    if (!best || area < best.area) best = { t, x0, x1, y0, y1, area };
  }
  if (!best || b.n < 0.84 * best.area) return [];
  const c = Math.cos((best.t * Math.PI) / 60), s = Math.sin((best.t * Math.PI) / 60), at = (u: number, v: number) => ({ x: c * u - s * v, y: s * u + c * v }), q = [at(best.x0, best.y0), at(best.x1, best.y0), at(best.x1, best.y1), at(best.x0, best.y1)];
  return q.map((a, i) => ({ a, b: q[(i + 1) % 4], r: thick / 2 }));
}

/** Is the ink of this piece the outline of a box: a hollow pillar? */
function isBox(b: Blob, m: Uint8Array, { w, h }: Grid): boolean {
  let on = 0, all = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
    if (x !== b.x0 && x !== b.x1 && y !== b.y0 && y !== b.y1) continue;
    const p = y * w + x;
    all++;
    if (m[p] || (x > 0 && m[p - 1]) || (x < w - 1 && m[p + 1]) || (y > 0 && m[p - w]) || (y < h - 1 && m[p + w])) on++;
  }
  return on > 0.88 * all;
}

/** Marks the pixels within R of a line. */
function mark(m: Uint8Array, { w, h }: Grid, { a, b }: Stroke, R: number) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
  for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - R)); y <= Math.min(h - 1, Math.ceil(Math.max(a.y, b.y) + R)); y++) for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - R)); x <= Math.min(w - 1, Math.ceil(Math.max(a.x, b.x) + R)); x++) {
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    if (Math.hypot(a.x + t * dx - x, a.y + t * dy - y) <= R) m[y * w + x] = 1;
  }
}

/** Walls hidden by something coloured, or paling for a stretch: a wall that runs into it goes on until it meets another, or comes out as a wall. */
function seeThrough(all: Uint8Array, ink: Uint8Array, hue: Uint8Array, dark: Uint8Array, g: Grid, E: number): Uint8Array {
  const { w, h } = g, out = all.slice(), lead = Math.max(6, Math.round(0.016 * E)), far = Math.round(0.12 * E), ends: number[][] = [], hit = new Uint8Array(w * h);
  for (let y = 3; y < h - 3; y++) for (let x = 3, p = y * w + x; x < w - 3; x++, p++) {
    if (!ink[p]) continue;
    for (const [d, dx, dy] of [[1, 1, 0], [-1, -1, 0], [w, 0, 1], [-w, 0, -1]]) {
      // Ink up to here, then something that is not paper.
      if (ink[p + d] || !(hue[p + d] || dark[p + d] > 4)) continue;
      let l = 0;
      while (l < lead && x - l * dx >= 0 && y - l * dy >= 0 && x - l * dx < w && y - l * dy < h && (ink[p - l * d] || hue[p - l * d] || dark[p - l * d] > 60)) l++;
      if (l < lead) continue;
      const line: number[] = [];
      let q = p + d, miss = 0, met = false, colour = 0;
      for (let i = 1; i < far; i++, q += d) { const X = x + i * dx, Y = y + i * dy; if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) break; if (ink[q]) { met = true; break; } if (hue[q]) colour++; miss = hue[q] || dark[q] > 4 ? 0 : miss + 1; if (miss > 5) break; line.push(q); }
      if (colour < 3 && !(met && line.length < 0.05 * E)) continue;
      if (met) for (const u of line) out[u] = 1; else { ends.push([d, ...line]); for (const u of line) hit[u] |= Math.abs(d) === 1 ? 1 : 2; }
    }
  }
  // A corner under the label: two walls that meet there.
  for (const [d, ...line] of ends) { const cross = Math.abs(d) === 1 ? 2 : 1, i = line.findIndex((u) => hit[u] & cross); if (i >= 0) for (const u of line.slice(0, i + 1)) out[u] = 1; }
  return out;
}

/** White print on a coloured label: the label goes, the print stays, in black. Such pixels are marked by a level below zero: LIGHTER than that is print. */
function labels(hue: Uint8Array, dark: Uint8Array, g: Grid, E: number, text: Uint8Array, least: Float32Array) {
  const { w } = g, { label, list } = blobs(hue, g);
  list.forEach((b, id) => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    if (bh < 0.009 * E || bh < 7 || bw < 1.2 * bh || b.n < 0.4 * bw * bh) return;
    // Row by row, what lies between the label's first and last pixel is on the label.
    const inside: number[] = [], own: number[] = [];
    for (let y = b.y0 + 1; y < b.y1; y++) { let a = -1, z = -1, n = 0; for (let x = b.x0; x <= b.x1; x++) if (label[y * w + x] === id) { if (a < 0) a = x; z = x; n++; } if (n < 0.35 * bw) continue; for (let x = a + 1; x < z; x++) inside.push(y * w + x); }
    for (const p of inside) if (label[p] === id) own.push(dark[p]);
    own.sort((p, q) => p - q);
    const top = own[Math.floor(own.length * 0.7)] ?? 0, mid = 0.62 * top, print = inside.filter((p) => dark[p] < mid);
    if (inside.length < 0.6 * bw * bh) return;
    for (const p of inside) { text[p] = 0; least[p] = DARK; }
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (label[y * w + x] === id) text[y * w + x] = 0;
    if (print.length > 0.05 * inside.length && print.length < 0.6 * inside.length) for (const p of print) { text[p] = 1; least[p] = -mid; }
  });
}

/** One short straight stroke: a piece of a dashed line, unless it stands among letters. */
function isDash(b: Blob, label: Int32Array, id: number, w: number): boolean {
  let mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
  const each = (f: (x: number, y: number) => void) => { for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (label[y * w + x] === id) f(x, y); };
  each((x, y) => { mx += x; my += y; });
  mx /= b.n; my /= b.n;
  each((x, y) => { xx += (x - mx) ** 2; xy += (x - mx) * (y - my); yy += (y - my) ** 2; });
  const m = (xx + yy) / 2, e = Math.sqrt(((xx - yy) / 2) ** 2 + xy * xy), long = Math.sqrt((12 * (m + e)) / b.n), short = Math.sqrt((12 * Math.max(0, m - e)) / b.n);
  return long > 1.7 * short && b.n > 0.75 * long * short;
}

/** Which marks are letters or figures, and how dark their strokes have to be; 0 for those that are not. */
function lettering({ label, list }: { label: Int32Array; list: Blob[] }, any: Uint8Array, hue: Uint8Array, dark: Uint8Array, { w }: Grid, E: number): number[] {
  const tall = list.map((b) => b.y1 - b.y0 + 1), wide = list.map((b) => b.x1 - b.x0 + 1), like = list.map((b, i) => tall[i] >= 0.0038 * E && tall[i] >= 4 && Math.max(tall[i], wide[i]) < 0.075 * E && tall[i] < 0.05 * E && b.n >= 7 && b.n < 0.93 * tall[i] * wide[i]);
  const dash = list.map((b, i) => like[i] && isDash(b, label, i, w)), dot = list.map((b, i) => b.n > 0.78 * tall[i] * wide[i]);
  // Letters come in company of about their own height; one that stands alone has to be a good size.
  const cell = Math.max(8, Math.round(0.05 * E)), at = new Map<number, number[]>(), key = (b: Blob) => Math.floor(b.y0 / cell) * 4096 + Math.floor(b.x0 / cell);
  list.forEach((b, i) => { if (like[i]) { const q = key(b); at.set(q, [...(at.get(q) ?? []), i]); } });
  const red = list.map((b) => hue[b.at] === 1);
  return list.map((b, i) => {
    if (!like[i]) return 0;
    let friend = !red[i] && !dash[i] && !dot[i] && (tall[i] > 0.0125 * E && wide[i] < 1.6 * tall[i] || wide[i] > 1.8 * tall[i]); // a figure, or letters that have run together
    for (let v = -1; v <= 1 && !friend; v++) for (let u = -1; u <= 1 && !friend; u++) for (const j of at.get(key(b) + v * 4096 + u) ?? []) {
      if (j === i || Math.max(tall[i], tall[j]) > 1.7 * Math.min(tall[i], tall[j])) continue;
      if (dash[j] || (dot[j] && dot[i])) continue;
      const c = list[j], gap = Math.max(0, b.x0 - c.x1, c.x0 - b.x1), drop = Math.abs(b.y1 - c.y1);
      if (gap < 0.9 * tall[i] && drop < 0.5 * tall[i]) { friend = true; break; }
    }
    // A row of print too small to come apart, as long as it is not one of a row of dashes.
    if (!friend && !red[i] && wide[i] > 3 * tall[i] && !list.some((c, j) => j !== i && like[j] && dash[j] && Math.abs(c.y0 - b.y0) < tall[i] && Math.abs(wide[j] - wide[i]) < 0.35 * wide[i] && Math.min(Math.abs(c.x0 - b.x1), Math.abs(b.x0 - c.x1)) < 1.5 * wide[i])) friend = true;
    if (!friend) return 0;
    let top = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) { const p = y * w + x; if (label[p] === i && any[p] && dark[p] > top) top = dark[p]; }
    return Math.max(40, 0.58 * top);
  });
}
const DARK = 85;
const depth = (a: number, b: number, c: number) => 255 - (0.299 * a + 0.587 * b + 0.114 * c);
const isHue = (a: number, b: number, c: number) => { const top = Math.max(a, b, c), low = Math.min(a, b, c); return top - low > 60 && top - low > 0.3 * top; };

/** A piece of ink on its own: a wall if it runs on, or a pillar; not if it is a letter or a symbol. */
function isWall(b: Blob, label: Int32Array, id: number, ink: Uint8Array, { w, h }: Grid, E: number, thick: number): boolean {
  const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1, long = Math.max(bw, bh), short = Math.min(bw, bh);
  if (long > 0.06 * E) return true;
  if (long < 3) return false;
  if (b.n > 0.8 * bw * bh && short > 1.5 * thick && long < 1.8 * short) return short >= 0.004 * E; // a pillar
  if (short >= 0.006 * E && long < 0.022 * E && long < 1.5 * short && b.n < 0.75 * bw * bh && b.n < 3.4 * thick * (bw + bh) && isBox(b, ink, { w, h })) return true; // a hollow one
  if (long < 0.014 * E) return false;
  // Straight strokes no bolder than a wall. Letters are bolder, or made of shorter strokes.
  let straight = 0;
  const need = 0.014 * E;
  for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
    if (label[y * w + x] !== id) continue;
    let best = 0;
    for (let t = 0; t < 12 && best < need; t++) {
      const dx = Math.cos((t * Math.PI) / 12), dy = Math.sin((t * Math.PI) / 12);
      let l = 1;
      for (const s of [1, -1]) for (let i = 1; i < need; i++) { const X = Math.round(x + s * i * dx), Y = Math.round(y + s * i * dy); if (X < b.x0 || X > b.x1 || Y < b.y0 || Y > b.y1 || !ink[Y * w + X]) break; l++; }
      best = Math.max(best, l);
    }
    if (best >= need) straight++;
  }
  return straight > 0.8 * b.n && b.n / long < 2.6 * thick;
}

/** How much larger the drawing is made, so that hard edges look smooth: small photos gain, large ones have enough. */
export const drawnLarger = (w: number, h: number) => Math.max(1, Math.min(3, Math.floor(2600 / Math.max(w, h))));

/** The drawing, `s` times the picture's size, a strip at a time: rows y0 to y1 of it. */
export function inkStrip(r: Raster, f: Walls, s: number, y0: number, y1: number): Uint8ClampedArray {
  const W = r.w * s, out = new Uint8ClampedArray(W * (y1 - y0) * 4).fill(255), d = r.data;
  const lum = (x: number, y: number) => { const i = (y * r.w + x) * 4; return depth(d[i], d[i + 1], d[i + 2]); };
  for (let y = y0; y < y1; y++) {
    const py = (y + 0.5) / s - 0.5, wy = Math.min(f.h - 1.001, Math.max(0, (py + 0.5) / f.k - 0.5)), b = wy | 0, t = wy - b, Y = Math.min(r.h - 2, Math.max(0, Math.floor(py))), v = Math.min(1, Math.max(0, py - Y));
    for (let x = 0; x < W; x++) {
      const px = (x + 0.5) / s - 0.5, wx = Math.min(f.w - 1.001, Math.max(0, (px + 0.5) / f.k - 0.5)), a = wx | 0, u = wx - a, i = b * f.w + a, m = f.keep;
      if (!m[i] && !m[i + 1] && !m[i + f.w] && !m[i + f.w + 1]) continue;
      if ((m[i] * (1 - u) + m[i + 1] * u) * (1 - t) + (m[i + f.w] * (1 - u) + m[i + f.w + 1] * u) * t <= 0.5) continue;
      const X = Math.min(r.w - 2, Math.max(0, Math.floor(px))), q = Math.min(1, Math.max(0, px - X));
      const level = f.least[(t > 0.5 ? b + 1 : b) * f.w + (u > 0.5 ? a + 1 : a)], v0 = (lum(X, Y) * (1 - q) + lum(X + 1, Y) * q) * (1 - v) + (lum(X, Y + 1) * (1 - q) + lum(X + 1, Y + 1) * q) * v;
      if (level < 0 ? v0 < -level : v0 > level) { const o = ((y - y0) * W + x) * 4; out[o] = out[o + 1] = out[o + 2] = 0; }
    }
  }
  for (const l of f.strokes) {
    const R = Math.max(0.75, l.r * s), ax = (l.a.x + 0.5) * s - 0.5, ay = (l.a.y + 0.5) * s - 0.5, bx = (l.b.x + 0.5) * s - 0.5, by = (l.b.y + 0.5) * s - 0.5, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    // Square ends that reach half a thickness further, so that corners close.
    for (let y = Math.max(y0, Math.floor(Math.min(ay, by) - 1.5 * R)); y < Math.min(y1, Math.ceil(Math.max(ay, by) + 1.5 * R) + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - 1.5 * R)); x < Math.min(W, Math.ceil(Math.max(ax, bx) + 1.5 * R) + 1); x++) {
      const p = (x - ax) * ux + (y - ay) * uy, q = (y - ay) * ux - (x - ax) * uy;
      if (p >= -R && p <= L + R && q >= -R && q <= R) { const o = ((y - y0) * W + x) * 4; out[o] = out[o + 1] = out[o + 2] = 0; }
    }
  }
  return out;
}
