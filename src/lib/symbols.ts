import type { Raster } from './raster';
import type { Px } from './types';
import type { Stroke } from './walls';

/**
 * Floor plans use the same few symbols everywhere: a door is a leaf with a quarter circle, stairs and escalators are lines at an even
 * distance, a lift or shaft is a box with a cross. Knowing what to look for, they can be measured even where a photo shows them as a
 * smudge, and then drawn anew, sharp at any size.
 *
 * Only measured, never made up: how many steps there are, how wide a door is and which way it turns are all read off the
 * photo. A symbol the photo does not settle is left as it is.
 */
export type Mark = { kind: 'door' | 'steps' | 'shaft'; /** What to draw, in pixels of the picture. */ strokes: Stroke[]; /** How far to the sides of the strokes the photo is wiped clean first. */ wipe: number };
type Dark = { w: number; h: number; /** Pixels here to one of the picture. */ q: number; v: Float32Array; /** How far to the side of a line it is blank again. */ gap: number; /** 1 where the ground is coloured. */ hue: Uint8Array; /** Is there much print close by? Lines close together only occur there. */ busy: (x: number, y: number) => boolean; /** Darkness at a spot, in between pixels too. */ at: (x: number, y: number) => number };
const FINE = 2000;
/** Lines further apart than this many pixels of the photo are clear enough as they are. */
const APART = 4.6;

/** How dark the picture is, on a copy fine enough to measure small symbols on. Coloured print and coloured floors count as blank, black lines on them do not. */
function darkness(r: Raster, walls: Stroke[]): Dark {
  const q = Math.min(3, FINE / Math.max(r.w, r.h)), w = Math.round(r.w * q), h = Math.round(r.h * q), v = new Float32Array(w * h), d = r.data, one = new Float32Array(r.w * r.h), hue = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < one.length; p++, i += 4) one[p] = 1 - Math.max(d[i], d[i + 1], d[i + 2]) / 255;
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) { const i = (Math.min(r.h - 1, Math.floor(y / q)) * r.w + Math.min(r.w - 1, Math.floor(x / q))) * 4; if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 34) { const R = Math.ceil(1.5 * q); for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v += R) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u += R) hue[v * w + u] = 1; } }
  const n = Math.max(1, Math.round(1 / q));
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    if (n > 1) { let t = 0, c = 0; const X = Math.floor(x / q), Y = Math.floor(y / q); for (let j = Y; j < Math.min(r.h, Y + n); j++) for (let i = X; i < Math.min(r.w, X + n); i++) { t += one[j * r.w + i]; c++; } v[p] = t / c; continue; }
    const fx = Math.max(0, Math.min(r.w - 1.001, (x + 0.5) / q - 0.5)), fy = Math.max(0, Math.min(r.h - 1.001, (y + 0.5) / q - 0.5)), X = fx | 0, Y = fy | 0, a = fx - X, b = fy - Y, o = Y * r.w + X;
    v[p] = (one[o] * (1 - a) + one[o + 1] * a) * (1 - b) + (one[o + r.w] * (1 - a) + one[o + r.w + 1] * a) * b;
  }
  const at = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0;
    const X = x | 0, Y = y | 0, a = x - X, b = y - Y, o = Y * w + X;
    return (v[o] * (1 - a) + v[o + 1] * a) * (1 - b) + (v[o + w] * (1 - a) + v[o + w + 1] * a) * b;
  };
  const S = Math.max(4, Math.round(3 * q)), bw = Math.ceil(w / S), bh = Math.ceil(h / S), part = new Float32Array(bw * bh), full = new Uint8Array(bw * bh);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) part[((y / S) | 0) * bw + ((x / S) | 0)] += v[p] / (S * S);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (part[y * bw + x] > 0.27) { let n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (y + j >= 0 && y + j < bh && x + i >= 0 && x + i < bw && part[(y + j) * bw + x + i] > 0.2) n++; if (n >= 5) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (y + j >= 0 && y + j < bh && x + i >= 0 && x + i < bw) full[(y + j) * bw + x + i] = 1; }
  const busy = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && full[((y / S) | 0) * bw + ((x / S) | 0)] === 1;
  const thick = walls.map((l) => l.r).sort((a, b) => a - b)[walls.length >> 1] ?? 0.7;
  return { w, h, q, v, hue, busy, at, gap: Math.max(1.6 * Math.max(1, q), (thick + 0.9) * q) };
}

/** The ways walls run, in radians from 0 to a quarter turn, commonest first. */
function axes(strokes: Stroke[], share = 0.02): number[] {
  const bin = new Float32Array(90);
  for (const { a, b } of strokes) { const L = Math.hypot(b.x - a.x, b.y - a.y); let t = Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI) % 90; if (t < 0) t += 90; bin[t] += L; }
  const total = bin.reduce((a, b) => a + b, 0), out: number[] = [];
  for (let i = 0; i < 5; i++) {
    let best = -1, most = 0;
    for (let t = 0; t < 90; t++) { const v = bin[t] + 0.5 * (bin[(t + 1) % 90] + bin[(t + 89) % 90]); if (v > most) { most = v; best = t; } }
    if (best < 0 || (i > 0 && most < share * total)) break;
    out.push((best * Math.PI) / 180);
    for (let t = -3; t <= 3; t++) bin[(best + t + 90) % 90] = 0;
  }
  return out.length ? out : [0];
}

type Door = { x: number; y: number; r: number; /** Along the wall, from the hinge. */ c: number; s: number; /** Which side it opens to. */ e: 1 | -1; score: number };
const LEAF = [0.25, 0.4, 0.55, 0.7, 0.85];

/** How much a door of this size and stance looks like the picture there: the poorest parts count most. */
function likeDoor(g: Dark, o: Omit<Door, 'score'>, strict = false): number {
  const { x, y, r, c, s, e } = o, gap = Math.max(g.gap, 0.22 * r);
  let sum = 0, bad = 0;
  // The curve: dark on it, light on both sides of it. The middle is looked at first; most spots are ruled out there.
  const n = Math.max(9, 2 * Math.round(r / (2.4 * Math.max(1, g.q))) + 1), h = n >> 1, may = strict ? 0 : Math.max(1, Math.floor(0.13 * n));
  for (let k = 0; k < n; k++) {
    const i = h + (k & 1 ? 1 : -1) * ((k + 1) >> 1), f = ((i + 0.5) / n) * (Math.PI / 2), u = Math.cos(f), v = Math.sin(f) * e, dx = u * c - v * s, dy = u * s + v * c;
    const on = g.at(x + r * dx, y + r * dy), inn = g.at(x + (r - gap) * dx, y + (r - gap) * dy), out = g.at(x + (r + gap) * dx, y + (r + gap) * dy);
    // Where it ends, the other half of a double door may touch it from outside.
    const z = i < 0.22 * n ? on - inn : on - 0.5 * inn - 0.5 * out;
    if (z < (strict ? 0.2 : 0.12) && ++bad > may) return 0;
    sum += Math.min(0.6, z);
  }
  bad = Math.min(bad, 1);
  let leaf = 0, blank = 0;
  const lx = -e * s, ly = e * c;
  for (const t of LEAF) {
    const on = g.at(x + t * r * lx, y + t * r * ly), side = g.at(x + t * r * lx + gap * c, y + t * r * ly + gap * s);
    if (on - side < 0.1 && ++bad > 2) return 0;
    leaf += Math.min(0.6, on - side);
  }
  // A leaf ends where the curve meets it, and the corner of the square round it is empty: otherwise it is a box or a room.
  const tip = g.at(x + (r + 1.3 * gap) * lx, y + (r + 1.3 * gap) * ly);
  if (tip > 0.35) return 0;
  for (let m = Math.min(0.95, 0.7071 + (1.1 * gap) / (1.414 * r)); m < 1.16; m += Math.min(0.07, 1 / r)) if (g.at(x + m * r * (c + lx), y + m * r * (s + ly)) > 0.3) return 0;
  // Nothing drawn in the swing itself.
  for (const [a, b] of [[0.35, 0.35], [0.6, 0.3], [0.3, 0.6], [0.5, 0.5]]) blank += g.at(x + r * (a * c - b * e * s), y + r * (a * s + b * e * c));
  if (blank > 1.1) return 0;
  // The hinge and the other jamb are on something.
  const hinge = Math.max(g.at(x, y), g.at(x - gap * c, y - gap * s)), jamb = Math.max(g.at(x + r * c, y + r * s), g.at(x + (r + gap) * c, y + (r + gap) * s));
  if (hinge < 0.3 || jamb < 0.25) return 0;
  return (sum / n) * 0.6 + (leaf / 5) * 0.4 - 0.12 * blank;
}

/** The wall a door is in goes on past the hinge or the jamb. In the digit 4 it does not, nor at a pillar that stands alone. */
function goesOn(g: Dark, { x, y, r, c, s }: Omit<Door, 'score'>): boolean {
  return [-1, 1].some((way) => { for (let k = 0.25; k < 1.0; k += 0.1) { const t = way < 0 ? -k * r : r + k * r; if (![-1, 0, 1].some((o) => g.at(x + t * c - o * g.q * s, y + t * s + o * g.q * c) > 0.25)) return false; } return true; });
}

/**
 * Is it a curve? A few pixels across, a quarter circle and the corner of a pillar or a room look alike. So the ink is asked which
 * of the two paths, from the jamb to the tip of the leaf, it follows better: round, or straight with a corner in it.
 */
function round(g: Dark, { x, y, r, c, s, e }: Door, sure = 0.03): boolean {
  const at = (u: number, v: number) => g.at(x + r * (u * c - v * e * s), y + r * (u * s + v * e * c)), N = 24;
  let arc = 0;
  for (let i = 0; i < N; i++) { const f = ((i + 0.5) / N) * (Math.PI / 2); arc += at(Math.cos(f), Math.sin(f)) / N; }
  // Corners of all shapes: square and smaller than the door, square and as large, and cut off on one side.
  for (let a = 0.68; a <= 1.02; a += 0.06) for (let b = 0.68; b <= 1.02; b += 0.06) {
    if (Math.abs(Math.hypot(a, b) - 1.17) < 0.045 && Math.abs(a - b) < 0.1) continue; // so close to round that it says nothing
    let t = 0;
    for (let i = 0; i < N; i++) { const k = (i + 0.5) / N; t += (k < 0.5 ? at(a, 2 * k * b) : at((2 - 2 * k) * a, b)) / N; }
    if (t > arc - sure) return false;
  }
  return true;
}

/** Doors, looked for along the walls: a door that is on none is a digit, a pillar or a piece of furniture. */
function doors(g: Dark, walls: Stroke[], E: number): Door[] {
  const lo = Math.max(4.2 * g.q, 0.0055 * E), hi = 0.032 * E, found: Door[] = [], sizes: number[] = [], q = g.q, main = axes(walls, 0.12);
  for (let r = lo; r <= hi; r *= 1.1) sizes.push(r);
  const seen = new Set<number>();
  for (const l of walls) {
    const ax = (l.a.x + 0.5) * q - 0.5, ay = (l.a.y + 0.5) * q - 0.5, bx = (l.b.x + 0.5) * q - 0.5, by = (l.b.y + 0.5) * q - 0.5, L = Math.hypot(bx - ax, by - ay);
    if (L < 1) continue;
    // A short piece of wall says little about the way it runs, unless the whole building runs that way.
    let turn = Math.atan2(by - ay, bx - ax);
    const m = main.map((t) => t + Math.round((turn - t) / (Math.PI / 2)) * (Math.PI / 2)).sort((a, b) => Math.abs(a - turn) - Math.abs(b - turn))[0], off = Math.abs(m - turn);
    if (off < (L < 12 * q + lo ? 0.2 : 0.08)) turn = m; else if (L < 30 * q) continue;
    const odd = off >= 0.08 && turn !== m;
    const ux = Math.cos(turn), uy = Math.sin(turn), wide = Math.ceil(l.r * q + 1);
    for (let o = -wide; o <= wide; o++) for (let t = -hi; t <= L + hi; t++) {
      const x = ax + t * ux - o * uy, y = ay + t * uy + o * ux;
      if (g.at(x, y) < 0.3) continue;
      // Where two walls overlap, once is enough.
      const key = (Math.round(y) * g.w + Math.round(x)) * 48 + ((Math.round((turn * 24) / Math.PI) % 48) + 48) % 48;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const way of [1, -1]) {
        const c = ux * way, s = uy * way;
        for (const e of [1, -1] as const) {
          // The leaf leaves from here.
          if (g.at(x - e * s * lo * 0.6, y + e * c * lo * 0.6) < 0.25) continue;
          // It ends at the curve, so it is as long as the door is wide.
          let long = lo * 0.6;
          while (long < 1.4 * hi && g.at(x - e * s * long, y + e * c * long) > 0.14) long++;
          if (long > 1.35 * hi) continue;
          for (const r of sizes) {
            if (r < 0.7 * long - 1 || r > 1.12 * long + 1) continue;
            // Hinge or jamb is on this wall, not both off its end.
            if (t < -2 && t + way * r < -2 || t > L + 2 && t + way * r > L + 2) continue;
            const m = 0.7071 * r;
            if (g.at(x + m * (c - e * s), y + m * (s + e * c)) < 0.25) continue;
            const v = likeDoor(g, { x, y, r, c, s, e }, odd);
            if (v > (odd ? 0.25 : Math.abs(Math.sin(2 * (turn - main[0]))) > 0.1 ? 0.24 : 0.155)) found.push({ x, y, r, c, s, e, score: v });
          }
        }
      }
    }
  }
  const kept: Door[] = [], middle = (d: Door) => ({ x: d.x + 0.45 * d.r * (d.c - d.e * d.s), y: d.y + 0.45 * d.r * (d.s + d.e * d.c) });
  const settleOn = (list: Door[], strict: boolean) => {
    for (const f of list.sort((a, b) => b.score - a.score)) {
      const m = middle(f);
      if (kept.some((o) => { const n = middle(o); return Math.hypot(n.x - m.x, n.y - m.y) < 0.55 * Math.max(o.r, f.r); })) continue;
      let b = f;
      for (let step = 1; step > 0.15; step /= 2) for (let better = true; better;) {
        better = false;
        for (const [u, v, w] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 0, -1], [-1, 0, 1], [0, 1, -1], [0, -1, 1]]) { const o = { ...b, x: b.x + u * step, y: b.y + v * step, r: b.r + w * step }, z = likeDoor(g, o, strict); if (z > b.score + 1e-4) { b = { ...o, score: z }; better = true; } }
      }
      kept.push(b);
    }
  };
  settleOn(found, false);
  // Two that mirror each other are a double door, and need no further proof. Any other has to be round; at an odd angle, plainly so.
  const paired = (d: Door) => kept.some((o) => o !== d && Math.abs(o.r - d.r) < 0.2 * d.r && o.c * d.c + o.s * d.s < -0.98 && o.e === -d.e && Math.hypot(d.x + 2 * d.r * d.c - o.x, d.y + 2 * d.r * d.s - o.y) < 0.35 * d.r), odd = (d: Door) => !main.some((t) => Math.abs(Math.sin(2 * (Math.atan2(d.s, d.c) - t))) < 0.1), fine = kept.filter((d) => paired(d) || (odd(d) ? goesOn(g, d) && round(g, d, 0.07) : round(g, d)));
  kept.splice(0, kept.length, ...fine);
  // Doors of one plan are much of a size: one far larger has to be beyond doubt.
  const usual = kept.map((d) => d.r).sort((a, b) => a - b)[kept.length >> 1];
  for (let i = kept.length - 1; i >= 0; i--) if (kept[i].r > 1.9 * usual && kept[i].score < 0.42) kept.splice(i, 1);
  // A faint wall may have been missed. Knowing how large the doors are here, those can be told without one.
  if (kept.length >= 4) {
    const more: Door[] = [], some = sizes.filter((r) => r > 0.8 * usual && r < 1.25 * usual);
    for (let k = 0; k < 4; k++) {
      const c = Math.cos(main[0] + (k * Math.PI) / 2), s = Math.sin(main[0] + (k * Math.PI) / 2);
      for (let y = 2; y < g.h - 2; y++) for (let x = 2, p = y * g.w + 2; x < g.w - 2; x++, p++) {
        if (g.v[p] < 0.35 || (g.q > 1.4 && (x + y) & 1)) continue;
        for (const e of [1, -1] as const) {
          if (g.at(x - 0.5 * e * s * usual, y + 0.5 * e * c * usual) < 0.3 || g.at(x - 0.75 * e * s * usual, y + 0.75 * e * c * usual) < 0.25 || g.at(x + 0.5 * usual * (c - e * s), y + 0.5 * usual * (s + e * c)) > 0.5) continue;
          let long = 0.6 * usual;
          while (long < 1.8 * usual && g.at(x - e * s * long, y + e * c * long) > 0.14) long++;
          if (long > 1.7 * usual) continue;
          for (const r of some) { if (r < 0.7 * long - 1 || r > 1.12 * long + 1) continue; if (g.at(x + 0.7071 * r * (c - e * s), y + 0.7071 * r * (s + e * c)) < 0.3) continue; const v = likeDoor(g, { x, y, r, c, s, e }, true); if (v > 0.33 && goesOn(g, { x, y, r, c, s, e })) more.push({ x, y, r, c, s, e, score: v }); }
        }
      }
    }
    const had = kept.length;
    settleOn(more, true);
    for (let i = kept.length - 1; i >= had; i--) if (!round(g, kept[i])) kept.splice(i, 1);
  }
  // Half of a double door: the other half is its mirror image, and may be fainter.
  for (const d of kept.slice()) {
    let b: Door | null = null;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -1; k <= 1; k++) { const o = { x: d.x + (2 * d.r + i) * d.c - j * d.s, y: d.y + (2 * d.r + i) * d.s + j * d.c, r: d.r + k, c: -d.c, s: -d.s, e: -d.e as 1 | -1 }, z = likeDoor(g, o); if (z > (b?.score ?? 0.1)) b = { ...o, score: z }; }
    if (b) { const m = middle(b); if (!kept.some((o) => { const n = middle(o); return Math.hypot(n.x - m.x, n.y - m.y) < 0.55 * d.r; })) kept.push(b); }
  }
  return kept;
}

type Steps = { t: number; /** Across the lines, and from where to where along them. */ rows: { v: number; a: number; b: number }[]; gap: number; thick: number };

/** Lines at an even distance, running along `t`. */
function steps(g: Dark, t: number, E: number): Steps[] {
  // The picture turned so that the lines lie level.
  const c = Math.cos(t), s = Math.sin(t), cx = g.w / 2, cy = g.h / 2, W = Math.ceil(Math.abs(g.w * c) + Math.abs(g.h * s)), H = Math.ceil(Math.abs(g.w * s) + Math.abs(g.h * c)), B = Math.max(4, Math.round(1.7 * g.q)), cols = Math.floor(W / B);
  const least = Math.max(3, 1.9 * g.q), most = Math.min(0.0125 * E, APART * Math.max(1, g.q));
  const P = new Float32Array(cols * H), rough = new Float32Array(cols * H);
  for (let y = 0; y < H; y++) for (let i = 0; i < cols; i++) {
    let a = 0, b = 0;
    const um = (i + 0.5) * B - W / 2, vm = y + 0.5 - H / 2;
    if (!g.busy(cx + um * c - vm * s, cy + um * s + vm * c)) continue;
    for (let j = 0; j < B; j++) { const u = i * B + j + 0.5 - W / 2, v = y + 0.5 - H / 2, z = g.at(cx + u * c - v * s, cy + u * s + v * c); a += z; b += z * z; }
    P[y * cols + i] = a / B; rough[y * cols + i] = b / B - (a / B) ** 2;
  }
  type Run = { i: number; at: number[]; gap: number; set: number };
  const runs: Run[][] = [];
  for (let i = 0; i < cols; i++) {
    const f = (y: number) => 0.25 * P[(y - 1) * cols + i] + 0.5 * P[y * cols + i] + 0.25 * P[(y + 1) * cols + i], peak: number[] = [];
    // Tops with a dip between them.
    let top = -1, tv = 0, dip = 1;
    for (let y = 1; y < H - 1; y++) {
      const z = f(y);
      if (top < 0) { if (z < dip) dip = z; if (z > dip + 0.07) { top = y; tv = z; } }
      else if (z > tv) { top = y; tv = z; } else if (z < tv - 0.07) { const l = f(Math.max(1, top - 1)), n = f(Math.min(H - 2, top + 1)), den = l - 2 * tv + n; peak.push(top + (den < -1e-6 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - n)) / den)) : 0)); top = -1; dip = z; }
    }
    const mine: Run[] = [];
    for (let a = 0; a < peak.length - 3;) {
      let b = a + 1, gap = peak[b] - peak[a];
      if (gap >= least && gap <= most) while (b + 1 < peak.length && Math.abs(peak[b + 1] - peak[b] - gap) < 0.27 * gap) { b++; gap = (peak[b] - peak[a]) / (b - a); }
      if (b - a >= 3) { mine.push({ i, at: peak.slice(a, b + 1), gap, set: -1 }); a = b; } else a++;
    }
    runs.push(mine);
  }
  // Runs side by side that see the same lines are one flight.
  const sets: Run[][] = [];
  for (let i = 0; i < cols; i++) for (const r of runs[i]) {
    for (let j = i - 1; j >= Math.max(0, i - 2) && r.set < 0; j--) for (const o of runs[j]) {
      const same = r.at.filter((v) => o.at.some((w) => Math.abs(v - w) < 0.25 * o.gap)).length;
      if (same >= 3 && same >= 0.6 * Math.min(r.at.length, o.at.length) && Math.abs(r.gap - o.gap) < 0.2 * o.gap) { r.set = o.set; break; }
    }
    if (r.set < 0) { r.set = sets.length; sets.push([]); }
    sets[r.set].push(r);
  }
  const out: Steps[] = [];
  for (const set of sets) {
    if (set.length < 3) continue;

    const gap = set.map((r) => r.gap).sort((a, b) => a - b)[set.length >> 1];
    // Each line: where the runs saw it, in how many of them, from where to where.
    const seen: { v: number; n: number; a: number; b: number }[] = [];
    for (const r of set) for (const v of r.at) { const l = seen.find((o) => Math.abs(o.v - v) < 0.4 * gap); if (l) { l.v += (v - l.v) / ++l.n; l.a = Math.min(l.a, r.i); l.b = Math.max(l.b, r.i); } else seen.push({ v, n: 1, a: r.i, b: r.i }); }
    let rows = seen.filter((l) => l.n >= 3 && l.n >= 0.6 * (l.b - l.a + 1)).sort((a, b) => a.v - b.v);
    if (rows.length < 4) continue;
    // An even distance, or it is something else.
    const n = rows.map((l) => Math.round((l.v - rows[0].v) / gap)), N = n.length, mn = n.reduce((a, b) => a + b, 0) / N, mv = rows.reduce((a, l) => a + l.v, 0) / N, sl = n.reduce((a, b, i) => a + (b - mn) * (rows[i].v - mv), 0) / n.reduce((a, b) => a + (b - mn) ** 2, 0), rms = Math.sqrt(n.reduce((a, b, i) => a + (mv + sl * (b - mn) - rows[i].v) ** 2, 0) / N);
    if (!(rms < 0.16 * gap) || new Set(n).size < N || n[N - 1] > 1.35 * (N - 1)) continue;
    rows = rows.map((l, i) => ({ ...l, v: mv + sl * (n[i] - mn) }));
    if ((Math.max(...rows.map((l) => l.b)) - Math.min(...rows.map((l) => l.a)) + 1) * B < 1.6 * gap) continue;
    // Lines are even along their length; rows of lettering are not.
    let wild = 0, count = 0, ink = 0, low = 0;
    for (const l of rows) for (let i = l.a; i <= l.b; i++) { const o = Math.min(H - 1, Math.max(0, Math.round(l.v))) * cols + i, z = Math.min(H - 1, Math.round(l.v + sl / 2)) * cols + i; wild += Math.sqrt(Math.max(0, rough[o])); ink += P[o]; low += P[z]; count++; }
    if (wild / count > 0.2 * (ink / count) + 0.03) continue;
    const thick = Math.max(0.24, Math.min(0.42, 0.24 + 0.25 * (low / Math.max(ink, 1e-6)))) * sl;
    out.push({ t, gap: sl, thick, rows: rows.map((l) => ({ v: l.v + 0.5 - H / 2, a: l.a * B - W / 2, b: (l.b + 1) * B - W / 2 })) });
  }
  return out;
}

/**
 * Lines so close that they are hardly apart on the photo. One by one they cannot be placed, but all together they have a beat: which
 * even distance, and from where, explains the light and dark across the whole flight best.
 */
function flights(g: Dark, t: number, E: number): Steps[] {
  const c = Math.cos(t), s = Math.sin(t), cx = g.w / 2, cy = g.h / 2, W = Math.ceil(Math.abs(g.w * c) + Math.abs(g.h * s)), H = Math.ceil(Math.abs(g.w * s) + Math.abs(g.h * c)), px = Math.max(1, g.q), B = Math.round(3 * px), cols = Math.floor(W / B), L = Math.round(13 * px), hop = Math.max(2, Math.round(2 * px)), lines = Math.floor(H / hop);
  const P = new Float32Array(cols * H), sum = new Float32Array(cols * (H + 1));
  for (let i = 0; i < cols; i++) for (let y = 0; y < H; y++) {
    let a = 0;
    const um = (i + 0.5) * B - W / 2, vm = y + 0.5 - H / 2;
    if (g.busy(cx + um * c - vm * s, cy + um * s + vm * c)) for (let j = 0; j < B; j++) { const u = i * B + j + 0.5 - W / 2, v = y + 0.5 - H / 2; a += g.at(cx + u * c - v * s, cy + u * s + v * c); }
    P[y * cols + i] = a / B; sum[(y + 1) * cols + i] = sum[y * cols + i] + a / B;
  }
  const beats: number[] = [];
  for (let p = 2.07 * px; p <= Math.min(3.7 * px, 0.0125 * E); p *= 1.025) beats.push(p);
  const waves = beats.map((p) => ({ c: Float32Array.from({ length: L }, (_, i) => Math.cos((2 * Math.PI * (i - (L - 1) / 2)) / p)), s: Float32Array.from({ length: L }, (_, i) => Math.sin((2 * Math.PI * (i - (L - 1) / 2)) / p)) }));
  // Which beat each small stretch has, if any.
  const beat = new Int16Array(cols * lines).fill(-1), turn = new Float32Array(cols * lines), z = new Float32Array(L);
  for (let i = 0; i < cols; i++) for (let j = 0; j < lines; j++) {
    const y = j * hop; if (y + L >= H) break;
    const m = (sum[(y + L) * cols + i] - sum[y * cols + i]) / L;
    if (m < 0.4) continue;
    // Take out what changes slowly: a flight may be darker at one end.
    let e = 0, sl = 0, den = 0;
    for (let k = 0; k < L; k++) { const d = k - (L - 1) / 2; sl += d * P[(y + k) * cols + i]; den += d * d; }
    sl /= den;
    for (let k = 0; k < L; k++) { z[k] = P[(y + k) * cols + i] - m - sl * (k - (L - 1) / 2); e += z[k] * z[k]; }
    if (e / L < 0.0009) continue;
    let best = 0.45;
    for (let b = 0; b < beats.length; b++) {
      const w = waves[b]; let a = 0, d = 0;
      for (let k = 0; k < L; k++) { a += z[k] * w.c[k]; d += z[k] * w.s[k]; }
      const f = ((a * a + d * d) * 2) / L / e;
      if (f > best) { best = f; beat[j * cols + i] = b; turn[j * cols + i] = Math.atan2(d, a); }
    }
  }
  // Stretches next to each other that keep time together are one flight.
  const seen = new Uint8Array(cols * lines), out: Steps[] = [], off = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
  for (let q = 0; q < beat.length; q++) {
    if (beat[q] < 0 || seen[q]) continue;
    const cells: number[] = [], stack = [q]; seen[q] = 1;
    while (stack.length) {
      const o = stack.pop()!, i = o % cols, j = (o - i) / cols; cells.push(o);
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 2], [0, -2], [2, 0], [-2, 0]]) {
        const I = i + u, J = j + v, n = J * cols + I;
        if (I < 0 || J < 0 || I >= cols || J >= lines || seen[n] || beat[n] < 0 || Math.abs(beat[n] - beat[o]) > 2) continue;
        const p = (beats[beat[n]] + beats[beat[o]]) / 2;
        if (off(turn[n] - turn[o] + (2 * Math.PI * v * hop) / p) < 1) { seen[n] = 1; stack.push(n); }
      }
    }
    if (cells.length < 5) continue;
    let i0 = cols, i1 = 0, j0 = lines, j1 = 0;
    for (const o of cells) { const i = o % cols, j = (o - i) / cols; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    if ((i1 - i0 + 1) * B < 5 * px) continue;
    const y0 = j0 * hop, y1 = j1 * hop + L, n = y1 - y0, mean = new Float32Array(n);
    for (let y = 0; y < n; y++) { for (let i = i0; i <= i1; i++) mean[y] += P[(y0 + y) * cols + i]; mean[y] /= i1 - i0 + 1; }
    // The even distance and the start that suit the whole of it.
    const p0 = beats[cells.map((o) => beat[o]).sort((a, b) => a - b)[cells.length >> 1]], M = mean.reduce((a, b) => a + b, 0) / n;
    let top = 0, gap = p0, from = 0;
    for (let p = p0 * 0.93; p < p0 * 1.07; p += (0.12 * p0 * p0) / n) { let a = 0, d = 0; for (let y = 0; y < n; y++) { const w = (2 * Math.PI * y) / p; a += (mean[y] - M) * Math.cos(w); d += (mean[y] - M) * Math.sin(w); } const f = Math.hypot(a, d); if (f > top) { top = f; gap = p; from = (Math.atan2(d, a) / (2 * Math.PI)) * p; } }
    const at = (y: number) => { const v = Math.max(0, Math.min(n - 1.001, y)), k = v | 0; return mean[k] * (1 - v + k) + mean[k + 1] * (v - k); }, rows: number[] = [], swing = (2 * top) / n;
    for (let v = ((from % gap) + gap) % gap; v < n; v += gap) rows.push(v);
    // Only as far as there is something printed.
    while (rows.length && at(rows[0]) < 0.5 * M + 0.1) rows.shift();
    while (rows.length && at(rows[rows.length - 1]) < 0.5 * M + 0.1) rows.pop();
    if (rows.length < 4 || swing < 0.025) continue;
    const a = i0 * B - W / 2, b = (i1 + 1) * B - W / 2;
    out.push({ t, gap, thick: 0.4 * gap, rows: rows.map((v) => ({ v: v + y0 + 0.5 - H / 2, a, b })) });
  }
  return out;
}

/** How well lines drawn like this lie on dark, with light between them: 0 where they do not. */
function onLines(g: Dark, f: Steps): number {
  const c = Math.cos(f.t), s = Math.sin(f.t), cx = g.w / 2, cy = g.h / 2, at = (u: number, v: number) => g.at(cx + u * c - v * s - 0.5, cy + u * s + v * c - 0.5);
  let yes = 0, all = 0, sum = 0, ink = 0;
  for (let i = 0; i < f.rows.length - 1; i++) {
    const p = f.rows[i], q = f.rows[i + 1], a = Math.max(p.a, q.a), b = Math.min(p.b, q.b), n = Math.max(3, Math.min(12, Math.round((b - a) / (2 * g.q))));
    if (q.v - p.v > 1.5 * f.gap || b - a < 2) continue;
    for (let k = 0; k < n; k++) { const u = a + ((k + 0.5) / n) * (b - a), on = (at(u, p.v) + at(u, q.v)) / 2, d = on - at(u, (p.v + q.v) / 2); all++; ink += on; sum += d; if (d > 0.03) yes++; }
  }
  return all < 6 || ink < 0.5 * all || yes < 0.78 * all || sum / all < (f.gap > 4.5 * Math.max(1, g.q) ? 0.16 : 0.07) ? 0 : (sum / all) * Math.sqrt(all) * (yes / all);
}

/** A flight turned a little, about its own middle. */
function turned(g: Dark, f: Steps, by: number): Steps {
  const n = f.rows.length, U = f.rows.reduce((a, l) => a + (l.a + l.b) / 2, 0) / n, V = (f.rows[0].v + f.rows[n - 1].v) / 2, c = Math.cos(f.t), s = Math.sin(f.t), X = U * c - V * s, Y = U * s + V * c, t = f.t + by, C = Math.cos(t), S = Math.sin(t), u = X * C + Y * S - U, v = Y * C - X * S - V;
  return { ...f, t, rows: f.rows.map((l) => ({ v: l.v + v, a: l.a + u, b: l.b + u })) };
}

/** A flight followed to its true ends: turned to lie on its lines, more lines where there are more, each as long as it is printed. */
function followed(g: Dark, f0: Steps): Steps {
  let f = f0, best = onLines(g, f);
  for (const by of [0.026, -0.026, 0.013, -0.013, 0.006, -0.006]) for (;;) { const o = turned(g, f, by), z = onLines(g, o); if (z <= best * 1.02) break; f = o; best = z; if (Math.abs(f.t - f0.t) > 0.1) break; }
  const c = Math.cos(f.t), s = Math.sin(f.t), cx = g.w / 2, cy = g.h / 2, at = (u: number, v: number) => g.at(cx + u * c - v * s - 0.5, cy + u * s + v * c - 0.5), step = Math.max(1, g.q), half = f.gap / 2;
  // How much darker the line is than what is beside it, here.
  const lies = (u: number, v: number) => at(u, v) - (at(u, v - half) + at(u, v + half)) / 2, share = (l: { v: number; a: number; b: number }) => { let y = 0, n = 0, t = 0; for (let u = l.a + step / 2; u < l.b; u += step) { const d = lies(u, l.v); n++; t += d; if (d > 0.03) y++; } return n && t / n > 0.05 ? y / n : 0; };
  const rows = f.rows.map((l) => ({ ...l }));
  const deep = (l: { v: number; a: number; b: number }) => { let t = 0, n = 0; for (let u = l.a + step / 2; u < l.b; u += step) { t += at(u, l.v); n++; } return n ? t / n : 0; }, usual = f.rows.reduce((a, l) => a + deep(l), 0) / f.rows.length;
  for (const way of [1, -1]) for (let k = 0; k < 60; k++) {
    const e = way > 0 ? rows[rows.length - 1] : rows[0];
    let next: typeof e | null = null, most = 0.7, far = 1;
    for (const d of [0, 0.08, -0.08, 0.16, -0.16]) { const o = { ...e, v: e.v + way * f.gap * (1 + d) }, y = share(o) - Math.abs(d) * 0.5; if (y > most) { most = y; next = o; } }
    // Close lines fade out and come back, as they fall between the photo's pixels: look past the fade, as long as it is as dark there.
    for (let n = 2; !next && n < 6; n++) { const o = { ...e, v: e.v + way * f.gap * n }; if (deep({ ...o, v: o.v - way * f.gap }) < 0.6 * usual) break; if (share(o) > 0.7) { next = o; far = n; } }
    if (!next) break;
    for (let n = 1; n <= far; n++) { const o = { ...next, v: e.v + ((next.v - e.v) * n) / far }; if (way > 0) rows.push(o); else rows.unshift(o); }
  }
  for (const l of rows) for (const way of [1, -1]) {
    let end = way > 0 ? l.b : l.a, miss = 0;
    // Back from a guess that went too far, then on for as long as there is a line.
    while (Math.abs(l.b - l.a) > 3 * step && miss < 4 * step && lies(end - way * step / 2, l.v) < 0.03) { end -= way * step; miss += step; }
    if (!miss) for (let u = end + way * step, gone = 0; gone < 2; u += way * step) { if (lies(u, l.v) > 0.04) { end = u; gone = 0; } else gone++; }
    if (way > 0) l.b = end; else l.a = end;
  }
  // The last line often is a wall that runs on: no line is much longer than the one next to it.
  const mid = rows.length >> 1;
  for (let i = mid + 1; i < rows.length; i++) { rows[i].a = Math.max(rows[i].a, rows[i - 1].a - 1.3 * f.gap); rows[i].b = Math.min(rows[i].b, rows[i - 1].b + 1.3 * f.gap); }
  for (let i = mid - 1; i >= 0; i--) { rows[i].a = Math.max(rows[i].a, rows[i + 1].a - 1.3 * f.gap); rows[i].b = Math.min(rows[i].b, rows[i + 1].b + 1.3 * f.gap); }
  // Flights have straight sides: ends that nearly agree, agree.
  for (const k of ['a', 'b'] as const) { const m = rows.map((l) => l[k]).sort((a, b) => a - b)[rows.length >> 1]; for (const l of rows) if (Math.abs(l[k] - m) < 2.5 * f.gap) l[k] = m; }
  return { ...f, rows: rows.filter((l) => l.b - l.a > 2 * step) };
}

/** Lines that run straight across a flight: a rail, or the wall between two. */
function rails(g: Dark, f: Steps): { u: number; v0: number; v1: number; r: number }[] {
  const c = Math.cos(f.t), s = Math.sin(f.t), cx = g.w / 2, cy = g.h / 2, at = (u: number, v: number) => g.at(cx + u * c - v * s - 0.5, cy + u * s + v * c - 0.5), n = f.rows.length, a = Math.min(...f.rows.map((l) => l.a)), b = Math.max(...f.rows.map((l) => l.b)), out: ReturnType<typeof rails> = [];
  const v0 = f.rows[0].v, v1 = f.rows[n - 1].v, dark: number[] = [];
  for (let u = Math.floor(a - f.gap); u <= b + f.gap; u++) { const z = f.rows.slice(1).map((l, i) => at(u, (l.v + f.rows[i].v) / 2)).sort((p, q) => p - q); dark.push(z[Math.floor(0.2 * z.length)]); }
  const mid = dark.slice().sort((p, q) => p - q)[dark.length >> 1];
  for (let i = 1; i < dark.length - 1; i++) {
    if (dark[i] < 0.55 || dark[i] < mid + 0.16 || dark[i] < dark[i - 1] || dark[i] <= dark[i + 1]) continue;
    let l = i, r = i; const low = (dark[i] + mid) / 2;
    while (l > 0 && dark[l - 1] > low) l--;
    while (r < dark.length - 1 && dark[r + 1] > low) r++;
    if (r - l > Math.max(4 * Math.max(1, g.q), 0.25 * (b - a))) continue; // not a rail but whatever comes next
    out.push({ u: Math.floor(a - f.gap) + (l + r) / 2, v0: v0 - f.gap / 2, v1: v1 + f.gap / 2, r: Math.max(0.6, (r - l + 1) / 2 - 0.3) });
  }
  return out;
}

/** Boxes with a cross in them. */
function shafts(g: Dark, ways: number[], E: number): { x: number; y: number; a: number; b: number; c: number; s: number; score: number }[] {
  const far = 0.035 * E, near = Math.max(3 * g.q, 0.003 * E), found: ReturnType<typeof shafts> = [];
  for (const t of ways) {
    const c = Math.cos(t), s = Math.sin(t);
    // From the middle of a cross, straight out: blank, then the side of the box.
    const side = (x: number, y: number, dx: number, dy: number) => { let low = g.at(x, y) - 0.12; for (let i = 1; i < far; i++) { const z = g.at(x + i * dx, y + i * dy); if (z < low) low = z; else if (low < 0.55 && z > low + 0.28 && z > 0.4) { while (i < far && g.at(x + (i + 1) * dx, y + (i + 1) * dy) > z) i++; return i; } } return 0; };
    for (let y = 2; y < g.h - 2; y++) for (let x = 2, p = y * g.w + 2; x < g.w - 2; x++, p++) {
      if (g.v[p] < 0.45 || g.v[p] < g.v[p - 1] || g.v[p] < g.v[p + 1] || g.v[p] < g.v[p - g.w] || g.v[p] < g.v[p + g.w]) continue;
      const r = side(x, y, c, s); if (r < near) continue;
      const l = side(x, y, -c, -s); if (Math.abs(l - r) > 0.25 * (l + r) * 0.5 + 1) continue;
      const d = side(x, y, -s, c); if (d < near) continue;
      const u = side(x, y, s, -c); if (Math.abs(u - d) > 0.25 * (u + d) * 0.5 + 1) continue;
      const X = x + ((r - l) / 2) * c - ((d - u) / 2) * s, Y = y + ((r - l) / 2) * s + ((d - u) / 2) * c, a = (l + r) / 2, b = (u + d) / 2;
      if (a > 3 * b || b > 3 * a) continue;
      const on = (m: number, n: number) => { const px = X + m * a * c - n * b * s, py = Y + m * a * s + n * b * c; return Math.max(g.at(px, py), g.at(px + 1, py), g.at(px - 1, py), g.at(px, py + 1), g.at(px, py - 1)); };
      let ok = 0, all = 0, clear = 0, ink = 0, gone = 0;
      for (const k of [0.25, 0.4, 0.55, 0.7, 0.85]) for (const [i, j] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const z = on(i * k, j * k); all++; ink += z; if (z > 0.35) ok++; }
      for (const k of [-0.75, -0.4, 0, 0.4, 0.75]) for (const [i, j] of [[1, k], [-1, k], [k, 1], [k, -1]]) { all++; if (on(i, j) > 0.35) ok++; }
      // Blank between the arms.
      const arms = [[0.55, 0], [0.7, 0], [0.7, 0.15], [0.7, -0.15]].flatMap(([i, j]) => [[i, j], [-i, j], [j, i], [j, -i]]);
      for (const [i, j] of arms) { const z = g.at(X + i * a * c - j * b * s, Y + i * a * s + j * b * c); gone += z / arms.length; if (z < 0.6 * (ink / 20)) clear += 1 / arms.length; }
      if (ok >= 0.9 * all && clear > 0.7 && gone < 0.5 * (ink / 20)) found.push({ x: X, y: Y, a, b, c, s, score: ok / all + clear });
    }
  }
  found.sort((p, q) => q.score - p.score);
  return found.filter((f, i) => !found.slice(0, i).some((o) => Math.hypot(o.x - f.x, o.y - f.y) < 0.8 * Math.min(o.a, o.b)));
}

/** Every standard symbol the picture shows clearly enough to measure. `walls`: its straight walls, which tell the ways things run. */
export async function findMarks(r: Raster, walls: Stroke[], pause: () => Promise<void> = async () => {}): Promise<Mark[]> {
  const g = darkness(r, walls), E = Math.max(g.w, g.h), ways = axes(walls), q = g.q, out: Mark[] = [], back = (x: number, y: number): Px => ({ x: (x + 0.5) / q - 0.5, y: (y + 0.5) / q - 0.5 });
  // Thin lines are drawn all alike: as thick as they mostly are.
  const pen = Math.max(0.55, 0.00075 * Math.max(r.w, r.h));
  const taken: { x: number; y: number; r: number }[] = [];
  for (const f of shafts(g, axes(walls, 0.12), E)) {
    const at = (i: number, j: number) => back(f.x + i * f.a * f.c - j * f.b * f.s, f.y + i * f.a * f.s + j * f.b * f.c), k = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    taken.push({ ...back(f.x, f.y), r: Math.min(f.a, f.b) / q });
    out.push({ kind: 'shaft', wipe: Math.max(1.5, 1.6 / q), strokes: [...k.map((a, i) => ({ a, b: k[(i + 1) % 4], r: pen })), { a: k[0], b: k[2], r: pen }, { a: k[1], b: k[3], r: pen }] });
  }
  const crossed = taken.slice(0, out.length);
  await pause();
  const rows: Steps[] = [];
  for (const t of ways.flatMap((t) => [t, t + Math.PI / 2])) { rows.push(...steps(g, t, E)); await pause(); rows.push(...flights(g, t, E)); await pause(); }
  const lined = rows.map((f) => ({ f, score: onLines(g, f) })).filter((o) => o.score > 0).sort((a, b) => b.score - a.score);
  for (const { f: seen } of lined) {
    const f = followed(g, seen);
    if (f.rows.length < 6 || f.rows[0].b - f.rows[0].a < 2.2 * f.gap || !onLines(g, f)) continue;
    const c = Math.cos(f.t), s = Math.sin(f.t), put = (u: number, v: number) => back(g.w / 2 + u * c - v * s - 0.5, g.h / 2 + u * s + v * c - 0.5), half = f.thick / 2 / q, m = 0.5 * f.gap;
    // The same steps seen twice: the clearer reading counts.
    const spots = f.rows.flatMap((l) => [0.15, 0.5, 0.85].map((k) => ({ ...put(l.a + k * (l.b - l.a), l.v), r: (0.9 * f.gap) / q })));
    if (spots.filter((p) => taken.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < Math.max(o.r, p.r))).length > 0.2 * spots.length) continue;
    taken.push(...f.rows.flatMap((l) => { const n = Math.max(1, Math.round((l.b - l.a) / f.gap)); return Array.from({ length: n + 1 }, (_, k) => ({ ...put(l.a + (k / n) * (l.b - l.a), l.v), r: (0.9 * f.gap) / q })); }));
    // On a coloured floor nothing can be wiped clean: it stays as it is.
    let hue = 0, all = 0;
    for (const l of f.rows) for (let k = 0.05; k < 1; k += 0.1) { const u = l.a + k * (l.b - l.a), v = l.v + f.gap / 2, X = Math.round(g.w / 2 + u * c - v * s), Y = Math.round(g.h / 2 + u * s + v * c); all++; if (X >= 0 && Y >= 0 && X < g.w && Y < g.h && g.hue[Y * g.w + X]) hue++; }
    if (hue > 0.35 * all) continue;
    out.push({ kind: 'steps', wipe: m / q, strokes: f.rows.map((l) => ({ a: put(l.a, l.v), b: put(l.b, l.v), r: half })) });
    const across = rails(g, f);
    if (across.length) out.push({ kind: 'steps', wipe: 0, strokes: across.map((l) => ({ a: put(l.u, l.v0), b: put(l.u, l.v1), r: l.r / q })) });
  }
  await pause();
  for (const d of doors(g, walls, E)) {
    const spot = back(d.x + 0.4 * d.r * (d.c - d.e * d.s), d.y + 0.4 * d.r * (d.s + d.e * d.c));
    if (crossed.some((o) => Math.hypot(o.x - spot.x, o.y - spot.y) < o.r)) continue;
    let hue = 0;
    for (const [a, b] of [[0.3, 0.3], [0.5, 0.5], [0.6, 0.25], [0.25, 0.6]]) { const X = Math.round(d.x + d.r * (a * d.c - b * d.e * d.s)), Y = Math.round(d.y + d.r * (a * d.s + b * d.e * d.c)); if (X >= 0 && Y >= 0 && X < g.w && Y < g.h && g.hue[Y * g.w + X]) hue++; }
    const ring = Array.from({ length: 13 }, (_, i) => { const f = (i / 12) * (Math.PI / 2), u = Math.cos(f) * d.r, v = Math.sin(f) * d.r * d.e; return back(d.x + u * d.c - v * d.s, d.y + u * d.s + v * d.c); });
    out.push({ kind: 'door', wipe: hue > 1 ? 0 : Math.min(g.gap / q + 0.4, (0.45 * d.r) / q), strokes: [...ring.slice(1).map((b, i) => ({ a: ring[i], b, r: pen })), { a: back(d.x, d.y), b: ring[12], r: pen }] });
  }
  return out;
}
