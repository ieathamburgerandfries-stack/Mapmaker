import { Ellipse, fitEllipse, offEllipse } from './homography';
import type { Raster } from './raster';
import type { Px } from './types';

/** An ellipse as the corners of a polygon. */
export const ringOf = (e: Ellipse, n = 120): Px[] => Array.from({ length: n }, (_, i) => { const t = (i / n) * 2 * Math.PI, u = e.a * Math.cos(t), v = e.b * Math.sin(t), c = Math.cos(e.angle), s = Math.sin(e.angle); return { x: e.cx + u * c - v * s, y: e.cy + u * s + v * c }; });

export const inRing = (ring: Px[], p: Px): boolean => { let on = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on; } return on; };
export const areaOf = (b: { x0: number; y0: number; x1: number; y1: number }) => (b.x1 - b.x0) * (b.y1 - b.y0);

/**
 * The circle a map is drawn in: a thin dark line all the way round, or the edge where everything printed ends. Found from
 * where the square lines of its bits meet, then followed all round. Null when the map is not in a circle. `r`: straightened,
 * so that the circle is nearly round; cleaned or not.
 */
export function findRing(r: Raster): Ellipse | null {
  const k = Math.max(1, Math.max(r.w, r.h) / 900), w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, side = Math.min(w, h), g = new Float32Array(n);
  // The darkest channel, each cell its darkest bit: a line a pixel wide must not fade.
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let v = 255;
    for (let Y = Math.floor(y * k); Y < Math.min(r.h, Math.ceil((y + 1) * k)); Y++) for (let X = Math.floor(x * k); X < Math.min(r.w, Math.ceil((x + 1) * k)); X++) { const i = (Y * r.w + X) * 4; v = Math.min(v, 0.5 * Math.min(r.data[i], r.data[i + 1], r.data[i + 2]) + 0.5 * r.data[i + 1]); }
    g[p] = v;
  }
  // Thin and dark: lighter three cells away on both sides, across some direction.
  const D: [number, number][] = Array.from({ length: 12 }, (_, i) => [Math.cos((i / 12) * Math.PI), Math.sin((i / 12) * Math.PI)]), at = (x: number, y: number) => g[Math.round(y) * w + Math.round(x)], mark = new Uint8Array(n);
  for (let y = 5; y < h - 5; y++) for (let x = 5; x < w - 5; x++) {
    const v = g[y * w + x];
    let top = 0, ux = 0, uy = 0;
    for (const [dx, dy] of D) { const d = Math.min(at(x - 3 * dx, y - 3 * dy), at(x + 3 * dx, y + 3 * dy), at(x - 4 * dx, y - 4 * dy) + 6, at(x + 4 * dx, y + 4 * dy) + 6) - v; if (d > top) { top = d; ux = dx; uy = dy; } }
    if (top > 7 && v <= at(x + ux, y + uy) && v <= at(x - ux, y - uy)) mark[y * w + x] = 1;
  }
  // Which way the line runs there, from its bits close by. Lettering runs no way in particular.
  const thin: { x: number; y: number; ux: number; uy: number }[] = [], R0 = 9;
  for (let y = R0; y < h - R0; y++) for (let x = R0; x < w - R0; x++) {
    if (!mark[y * w + x]) continue;
    let m = 0, mx = 0, my = 0, xx = 0, xy = 0, yy = 0;
    for (let v = -R0; v <= R0; v++) for (let u = -R0; u <= R0; u++) if (mark[(y + v) * w + x + u] && u * u + v * v <= R0 * R0) { m++; mx += u; my += v; xx += u * u; xy += u * v; yy += v * v; }
    if (m < R0) continue;
    mx /= m; my /= m; xx = xx / m - mx * mx; xy = xy / m - mx * my; yy = yy / m - my * my;
    const mid = (xx + yy) / 2, e = Math.hypot((xx - yy) / 2, xy);
    if (mid - e > 2.2 || mid + e < 14) continue;
    const a = 0.5 * Math.atan2(2 * xy, xx - yy);
    thin.push({ x, y, ux: -Math.sin(a), uy: Math.cos(a) });
  }
  if (thin.length < 150) return null;
  // Votes for the middle, in cells of 4.
  const c = 4, vw = Math.ceil(w / c), vh = Math.ceil(h / c), votes = new Float32Array(vw * vh), step = Math.max(1, Math.floor(thin.length / 40000));
  for (let i = 0; i < thin.length; i += step) { const t = thin[i]; for (let R = 0.22 * side; R < 0.56 * side; R += c) for (const s of [-1, 1]) { const X = Math.floor((t.x + s * R * t.ux) / c), Y = Math.floor((t.y + s * R * t.uy) / c); if (X >= 0 && Y >= 0 && X < vw && Y < vh) votes[Y * vw + X]++; } }
  const smooth = votes.map((_, p) => { const x = p % vw, y = (p - x) / vw; let t = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) if (x + u >= 0 && y + v >= 0 && x + u < vw && y + v < vh) t += votes[(y + v) * vw + x + u]; return t; });
  const tops = Array.from(smooth.keys()).sort((a, b) => smooth[b] - smooth[a]), mids: Px[] = [];
  for (const p of tops) { const q = { x: ((p % vw) + 0.5) * c, y: (Math.floor(p / vw) + 0.5) * c }; if (mids.every((m) => Math.hypot(m.x - q.x, m.y - q.y) > 0.05 * side)) mids.push(q); if (mids.length > 7) break; }
  let best: { e: Ellipse; round: number } | null = null;
  const TURN = 360;
  /** Share of the way round where the line is seen on this ellipse. */
  const seen = (e: Ellipse, slack: number, list?: Px[]) => {
    let on = 0, all = 0;
    for (const p of ringOf(e, TURN)) {
      const dx = p.x - e.cx, dy = p.y - e.cy, L = Math.hypot(dx, dy); let hit: Px | null = null;
      if (p.x < 5 || p.y < 5 || p.x > w - 6 || p.y > h - 6) { all += 0.5; continue; }
      all++;
      for (let d = 0; d <= slack && !hit; d++) for (const s of d ? [-d, d] : [0]) { const x = Math.round(p.x + (dx / L) * s), y = Math.round(p.y + (dy / L) * s); if (x >= 0 && y >= 0 && x < w && y < h && mark[y * w + x]) { hit = { x, y }; break; } }
      if (hit) { on++; list?.push(hit); }
    }
    return all > 0.6 * TURN ? on / all : -1;
  };
  for (const m of mids) {
    const rs = new Float32Array(Math.ceil(0.6 * side) + 4);
    for (const t of thin) { const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy); if (d < rs.length - 2 && Math.abs(dx * t.ux + dy * t.uy) > 0.985 * d) rs[Math.round(d)] += 1 / Math.max(20, d); }
    const sum = rs.map((_, i) => (rs[i - 2] ?? 0) + (rs[i - 1] ?? 0) + rs[i] + (rs[i + 1] ?? 0) + (rs[i + 2] ?? 0));
    const rads = Array.from(sum.keys()).filter((i) => i > 0.22 * side).sort((a, b) => sum[b] - sum[a]).slice(0, 3);
    for (const R of rads) {
      let e: Ellipse | null = { cx: m.x, cy: m.y, a: R, b: R, angle: 0 };
      for (const slack of [0.03, 0.018, 0.01, 0.006]) {
        const list: Px[] = []; seen(e, Math.max(2, slack * R), list);
        if (list.length < 60) { e = null; break; }
        let f: Ellipse | null = fitEllipse(list);
        for (let i = 0; i < 3 && f; i++) { const o = list.map((p) => offEllipse(f!, p)).sort((a, b) => a - b)[list.length >> 1]; f = fitEllipse(list.filter((p) => offEllipse(f!, p) < Math.max(1, 2.5 * o))); }
        if (!f || f.b < 0.8 * f.a || Math.abs(f.a / R - 1) > 0.25) { e = null; break; }
        e = f;
      }
      if (!e) continue;
      // How often print is met by chance on such a round, a little further in or out.
      const by = [-0.09, -0.06, 0.06].map((q) => seen({ ...e!, a: e!.a * (1 + q), b: e!.b * (1 + q) }, 1.5)), round = seen(e, 1.5) - 0.8 * Math.max(...by);
      if (!best || round > best.round) best = { e, round };
    }
  }
  // By chance a circle meets thin print here and there, but not most of the way round.
  if (!best || best.round < 0.3) return null;
  const { e } = best;
  // A border: what is printed inside stops there. Across a red circle on a larger map ("you are here"), it goes on.
  const paper = Array.from(g.filter((_, i) => i % 17 === 0)).sort((a, b) => a - b)[Math.floor(n / 17 / 1.7)], most = (x: number, y: number) => { const l: number[] = []; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const X = Math.round(x) + u, Y = Math.round(y) + v; if (X >= 0 && Y >= 0 && X < w && Y < h) l.push(g[Y * w + X]); } return l.length ? l.sort((a, b) => a - b)[l.length >> 1] : -1; };
  let printed = 0, on = 0;
  for (const p of ringOf(e, TURN)) {
    const at = (q: number) => most(e.cx + (p.x - e.cx) * q, e.cy + (p.y - e.cy) * q), a = at(0.965), b = at(1.035);
    if (a < 0 || b < 0) continue;
    for (const [u, v] of [[a, b], [b, a]]) if (u < 0.88 * paper) { printed++; if (Math.abs(u - v) < 14) on++; }
  }
  if (on > 0.28 * printed) return null;
  return { cx: (e.cx + 0.5) * k, cy: (e.cy + 0.5) * k, a: e.a * k, b: e.b * k, angle: e.angle };
}

/**
 * For a map with no border of its own: a shape round its largest drawn area, with few corners. Only a start, to be put
 * right by hand: what lies beside it (a legend, a title) is told from the map by the paper between them.
 */
export function roughShape(r: Raster): Px[] | null {
  const k = Math.max(r.w, r.h) / 220, w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, full = new Float32Array(n), st = Math.max(1, Math.floor(k / 3));
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let on = 0, all = 0;
    for (let Y = Math.floor(y * k); Y < (y + 1) * k && Y < r.h; Y += st) for (let X = Math.floor(x * k); X < (x + 1) * k && X < r.w; X += st) { const i = (Y * r.w + X) * 4, a = r.data[i], b = r.data[i + 1], c = r.data[i + 2]; all++; if (Math.max(a, b, c) - Math.min(a, b, c) > 38 || Math.max(a, b, c) < 150) on++; }
    full[p] = on / all;
  }
  // Solidly printed, and what is close to that; the frame of the board is thin and drops out.
  const near = (R: number, test: (v: number) => boolean, m: ArrayLike<number>) => { const o = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0, c = 0; for (let v = Math.max(0, y - R); v <= Math.min(h - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(w - 1, x + R); u++) { t += m[v * w + u]; c++; } if (test(t / c)) o[y * w + x] = 1; } return o; };
  const solid = near(2, (v) => v > 0.45, full), wide = near(3, (v) => v > 0, solid), seen = new Uint8Array(n);
  let best: number[] = [];
  for (let s = 0; s < n; s++) { if (!wide[s] || seen[s]) continue; const all = [s]; seen[s] = 1; for (let i = 0; i < all.length; i++) { const p = all[i], x = p % w; for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < n && wide[q] && !seen[q]) { seen[q] = 1; all.push(q); } } if (all.length > best.length) best = all; }
  if (best.length < 0.06 * n) return null;
  const pts = best.map((p) => ({ x: p % w, y: Math.floor(p / w) })).sort((a, b) => a.x - b.x || a.y - b.y), turn = (a: Px, b: Px, c: Px) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), half = (l: Px[]) => { const o: Px[] = []; for (const q of l) { while (o.length > 1 && turn(o[o.length - 2], o[o.length - 1], q) <= 0) o.pop(); o.push(q); } o.pop(); return o; };
  const hull = [...half(pts), ...half([...pts].reverse())];
  // Fewer corners: the one that matters least goes, until eight are left.
  while (hull.length > 8) { let at = 0, least = Infinity; hull.forEach((p, i) => { const t = Math.abs(turn(hull[(i + hull.length - 1) % hull.length], p, hull[(i + 1) % hull.length])); if (t < least) { least = t; at = i; } }); hull.splice(at, 1); }
  const mx = hull.reduce((t, p) => t + p.x, 0) / hull.length, my = hull.reduce((t, p) => t + p.y, 0) / hull.length, out = 0.03 * Math.max(w, h);
  return hull.map((p) => { const d = Math.hypot(p.x - mx, p.y - my) || 1; return { x: Math.max(0, Math.min(r.w, (p.x + 0.5 + ((p.x - mx) / d) * out) * k)), y: Math.max(0, Math.min(r.h, (p.y + 0.5 + ((p.y - my) / d) * out) * k)) }; });
}
