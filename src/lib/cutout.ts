import type { Raster } from './raster';
import type { Px } from './types';

/**
 * Tells a board from the trees, grass and street behind it, whatever its outline: the paper is the largest plain, pale
 * area in the photo, and what is around it is not flat. Not for straightening: only so that the surroundings are not taken
 * for print. Null if the board fills the photo, or cannot be told apart safely.
 */
export function boardOutline(r: Raster): Px[] | null {
  const k = Math.max(1, Math.max(r.w, r.h) / 700), w = Math.floor(r.w / k), h = Math.floor(r.h / k), n = w * h, c = new Float32Array(n * 3), lum = new Float32Array(n);
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p++) {
    let a = 0, b = 0, d = 0, m = 0;
    for (let v = Math.floor(y * k); v < Math.min(r.h, (y + 1) * k); v++) for (let u = Math.floor(x * k); u < Math.min(r.w, (x + 1) * k); u++) { const i = (v * r.w + u) * 4; a += r.data[i]; b += r.data[i + 1]; d += r.data[i + 2]; m++; }
    c[p * 3] = a / m; c[p * 3 + 1] = b / m; c[p * 3 + 2] = d / m; lum[p] = (a + 2 * b + d) / 4 / m;
  }
  const bright = Array.from({ length: Math.floor(n / 23) }, (_, i) => lum[i * 23]).sort((a, b) => a - b), top = bright[Math.floor(bright.length * 0.9)];
  const flat = new Uint8Array(n), paper = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x, g = Math.abs(lum[p + 1] - lum[p - 1]) + Math.abs(lum[p + w] - lum[p - w]);
    if (g < 14) flat[p] = 1;
    const hi = Math.max(c[p * 3], c[p * 3 + 1], c[p * 3 + 2]), lo = Math.min(c[p * 3], c[p * 3 + 1], c[p * 3 + 2]);
    if (flat[p] && hi - lo < 12 + 0.12 * hi && lum[p] > 0.6 * top) paper[p] = 1;
  }
  const biggest = (m: Uint8Array) => {
    const id = new Int32Array(n), q = new Int32Array(n); let best = 0, size = 0, made = 0;
    for (let s = 0; s < n; s++) if (m[s] && !id[s]) {
      let a = 0, b = 0; id[s] = ++made; q[b++] = s;
      while (a < b) { const p = q[a++], x = p % w; for (const t of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w < n ? p + w : -1]) if (t >= 0 && m[t] && !id[t]) { id[t] = made; q[b++] = t; } }
      if (b > size) { size = b; best = made; }
    }
    return { size, m: id.map((v) => (v === best ? 1 : 0)) as unknown as Uint8Array };
  };
  const swell = (m: Uint8Array, R: number, want = 1) => { const pass = (s: Uint8Array, N: number, M: number, a: number, b: number) => { const o = new Uint8Array(n); for (let j = 0; j < M; j++) for (let i = 0, l = -1e9; i < N + R; i++) { if (i < N && s[j * b + i * a] === want) l = i; const t = i - R; if (t >= 0 && l >= t - R) o[j * b + t * a] = 1; } return o; }; const one = pass(m, w, h, 1, w); return want ? pass(one, h, w, w, 1) : (() => { const inv = one, o = new Uint8Array(n); for (let x = 0; x < w; x++) for (let y = 0, l = -1e9; y < h + R; y++) { if (y < h && inv[y * w + x]) l = y; const t = y - R; if (t >= 0 && l >= t - R) o[t * w + x] = 1; } return o; })(); };
  const less = (m: Uint8Array, R: number) => swell(m, R, 0).map((v) => (v ? 0 : 1)) as Uint8Array;
  const filled = (m: Uint8Array) => { const out = new Uint8Array(n).fill(1), q = new Int32Array(n); let e = 0; const go = (p: number) => { if (out[p] && !m[p]) { out[p] = 0; q[e++] = p; } }; for (let x = 0; x < w; x++) { go(x); go(n - 1 - x); } for (let y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); } for (let i = 0; i < e; i++) { const p = q[i], x = p % w; if (x) go(p - 1); if (x < w - 1) go(p + 1); if (p >= w) go(p - w); if (p + w < n) go(p + w); } return out; };
  // The paper itself, without thin bridges to anything pale behind it; then what is printed on it.
  const sheet = biggest(less(paper, 1));
  if (sheet.size < 0.12 * n) return null;
  const board = less(biggest(swell(less(filled(swell(sheet.m, 3)), 6), 6)).m, 1);
  let inside = 0, rough = 0, out = 0;
  for (let p = 0; p < n; p++) if (board[p]) inside++; else { out++; if (!flat[p]) rough++; }
  // Print cut off by mistake is flat; leaves, grass and streets are not.
  if (inside < 0.2 * n || rough < 0.08 * n || rough < 0.42 * out) return null;
  // Round it once.
  let s = 0; while (!board[s]) s++;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && board[y * w + x] === 1, D = [[1, 0], [0, 1], [-1, 0], [0, -1]], x0 = s % w, y0 = (s / w) | 0, line: Px[] = [];
  let x = x0, y = y0, d = 0;
  do {
    line.push({ x, y }); x += D[d][0]; y += D[d][1];
    const left = d === 0 ? on(x, y - 1) : d === 1 ? on(x, y) : d === 2 ? on(x - 1, y) : on(x - 1, y - 1), right = d === 0 ? on(x, y) : d === 1 ? on(x - 1, y) : d === 2 ? on(x - 1, y - 1) : on(x, y - 1);
    if (left) d = (d + 3) % 4; else if (!right) d = (d + 1) % 4;
  } while ((x !== x0 || y !== y0) && line.length < 4 * n);
  // Boards have no bites taken out of them: what looks like one is print that reaches the rim, and belongs to it.
  const pts = [...line].sort((a, b) => a.x - b.x || a.y - b.y), turn = (a: Px, b: Px, e: Px) => (b.x - a.x) * (e.y - a.y) - (b.y - a.y) * (e.x - a.x);
  const side = (l: Px[]) => { const o: Px[] = []; for (const q of l) { while (o.length > 1 && turn(o[o.length - 2], o[o.length - 1], q) <= 0) o.pop(); o.push(q); } return o.slice(0, -1); };
  const hull = [...side(pts), ...side(pts.reverse())], area = Math.abs(hull.reduce((t, p, i) => { const q = hull[(i + 1) % hull.length]; return t + p.x * q.y - q.x * p.y; }, 0)) / 2;
  if (inside < 0.88 * area) return null;
  return hull.map((p) => ({ x: (p.x * r.w) / w, y: (p.y * r.h) / h }));
}

/** Makes everything beyond a shape see-through. `g`, `x0`, `y0`: from the shape's pixels to these. */
export function bareBeyond(r: Raster, shape: Px[], g = 1, x0 = 0, y0 = 0): Raster {
  const p = shape.map((q) => ({ x: (q.x - x0) * g, y: (q.y - y0) * g }));
  for (let y = 0; y < r.h; y++) {
    const Y = y + 0.5, xs: number[] = [];
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; if (a.y > Y !== b.y > Y) xs.push(a.x + ((Y - a.y) / (b.y - a.y)) * (b.x - a.x)); });
    xs.sort((a, b) => a - b);
    let from = 0;
    for (let i = 0; i <= xs.length; i += 2) { const to = i < xs.length ? Math.max(0, Math.min(r.w, Math.round(xs[i]))) : r.w; for (let x = from; x < to; x++) r.data[(y * r.w + x) * 4 + 3] = 0; if (i + 1 < xs.length) from = Math.max(0, Math.min(r.w, Math.round(xs[i + 1]))); }
  }
  return r;
}
