import type { PathEdge, PathNode, Px } from './types';

/** RGBA pixels, row by row. */
export type Raster = { w: number; h: number; data: Uint8Array | Uint8ClampedArray };
/** One byte per pixel: 1 = set. */
export type Mask = { w: number; h: number; data: Uint8Array };
export type RGB = [number, number, number];

// ---- Colour ----------------------------------------------------------------

/**
 * The colour of the path under a finger. Of everything drawn within `radius`, it takes what runs on beyond the finger as a
 * band: names printed along a path are short, and lawns, water and paper are broad. Failing that, whatever stands out.
 */
export function pathColour(r: Raster, x: number, y: number, radius: number): RGB {
  const { w, h, data } = r, side = Math.max(w, h), cx = Math.round(x), cy = Math.round(y), R = Math.round(0.11 * side), D = 2 * R + 1, kinds: { c: number[]; n: number; near: number; from: [number, number][] }[] = [];
  const x0 = cx - R, y0 = cy - R, inside = (u: number, v: number) => u >= 0 && v >= 0 && u < w && v < h;
  for (let v = -radius; v <= radius; v++) for (let u = -radius; u <= radius; u++) {
    const away = Math.hypot(u, v);
    if (away > radius || !inside(cx + u, cy + v)) continue;
    const i = ((cy + v) * w + cx + u) * 4, k = kinds.find((q) => Math.abs(q.c[0] / q.n - data[i]) + Math.abs(q.c[1] / q.n - data[i + 1]) + Math.abs(q.c[2] / q.n - data[i + 2]) < 60);
    if (k) { k.c[0] += data[i]; k.c[1] += data[i + 1]; k.c[2] += data[i + 2]; k.n++; k.near = Math.min(k.near, away); k.from.push([u + R, v + R]); } else kinds.push({ c: [data[i], data[i + 1], data[i + 2]], n: 1, near: away, from: [[u + R, v + R]] });
  }
  let best: { c: RGB; v: number } | null = null;
  for (const k of kinds) {
    if (k.n < 6) continue;
    const c = k.c.map((q) => q / k.n) as unknown as RGB, seen = new Uint8Array(D * D), todo: number[] = [];
    const like = (u: number, v: number) => { if (!inside(x0 + u, y0 + v)) return false; const i = ((y0 + v) * w + x0 + u) * 4; return Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]) < 75; };
    for (const [u, v] of k.from) if (like(u, v) && !seen[v * D + u]) { seen[v * D + u] = 1; todo.push(v * D + u); }
    let far = 0;
    for (let q = 0; q < todo.length; q++) {
      const p = todo[q], u = p % D, v = (p - u) / D;
      far = Math.max(far, Math.hypot(u - R, v - R));
      for (const [a, b] of [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]]) if (a >= 0 && b >= 0 && a < D && b < D && !seen[b * D + a] && like(a, b)) { seen[b * D + a] = 1; todo.push(b * D + a); }
    }
    // Its area over its length: how broad it is.
    const broad = todo.length / Math.max(1, far) / side;
    if (far < 0.06 * side || broad > 0.085) continue;
    // Blue is a river, white mostly the paper showing between letters: only where there is nothing better.
    const last = c[2] > c[0] + 50 && c[2] > c[1] + 12 || Math.min(...c) > 235 ? 0.35 : 1;
    const v = last * (1 - (0.6 * k.near) / radius) * Math.min(1, far / (0.1 * side)) * (1 - 5 * Math.max(0, broad - 0.03));
    if (!best || v > best.v) best = { c: [Math.round(c[0]), Math.round(c[1]), Math.round(c[2])], v };
  }
  return best?.c ?? sampleColour(r, x, y, radius);
}

/**
 * The colour of the line under a tap. A walkway on a map is often only a few pixels wide and a
 * finger is not, so an average would mostly pick up the ground beside it. Instead, look for the
 * pixel within the finger's reach (`radius`) that stands out most as a line: one that differs from
 * what lies on both of two opposite sides. Nearer to the tap counts for more. With no line about
 * (a broad path, or a lawn), it is just the commonest colour there.
 */
export function sampleColour(r: Raster, x: number, y: number, radius = 5): RGB {
  const at = (xx: number, yy: number): RGB => {
    const i = (Math.max(0, Math.min(r.h - 1, yy)) * r.w + Math.max(0, Math.min(r.w - 1, xx))) * 4;
    return [r.data[i], r.data[i + 1], r.data[i + 2]];
  };
  const diff = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const cx = Math.round(x), cy = Math.round(y), patch: RGB[] = [];
  for (let yy = cy - radius; yy <= cy + radius; yy++) for (let xx = cx - radius; xx <= cx + radius; xx++)
    if (Math.hypot(xx - cx, yy - cy) <= radius && xx >= 0 && yy >= 0 && xx < r.w && yy < r.h) patch.push(at(xx, yy));
  if (!patch.length) return at(cx, cy);
  const common = [0, 1, 2].map((c) => patch.map((q) => q[c]).sort((p, q) => p - q)[patch.length >> 1]) as unknown as RGB;
  const ground = ycc(...common);
  let best = 0, bx = cx, by = cy;
  for (let yy = cy - radius; yy <= cy + radius; yy++) for (let xx = cx - radius; xx <= cx + radius; xx++) {
    const away = Math.hypot(xx - cx, yy - cy);
    if (away > radius || xx < 0 || yy < 0 || xx >= r.w || yy >= r.h) continue;
    const c = at(xx, yy);
    let ridge = 0;
    for (const step of [3, 5, 8]) for (const [dx, dy] of [[1, 0], [0, 1], [0.7, 0.7], [0.7, -0.7]]) {
      const ox = Math.round(dx * step), oy = Math.round(dy * step);
      ridge = Math.max(ridge, Math.min(diff(c, at(xx + ox, yy + oy)), diff(c, at(xx - ox, yy - oy))));
    }
    // Routes are drawn in colour, lettering in black or white: so go by hue, where the pixel has one.
    const [, cb, cr] = ycc(...c), hue = Math.hypot(cb, cr) < 12 ? 0 : 2.5 * Math.hypot(cb - ground[1], cr - ground[2]);
    ridge = (ridge < 32 ? 0 : 0.4 * ridge + 0.6 * hue) * (1 - (0.4 * away) / (radius + 1));
    if (ridge > best) { best = ridge; bx = xx; by = yy; }
  }
  if (best < 20) return common;
  // Average the line's own pixels around there, to steady the colour against print grain.
  const core = at(bx, by), sum = [0, 0, 0];
  let n = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const c = at(bx + dx, by + dy);
    if (diff(c, core) < 30) { sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2]; n++; }
  }
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

/**
 * Evens out lighting: shade from a tree, a dim evening, one side brighter than
 * the other. The picture is divided into a coarse grid; the brightest tones in
 * each cell are taken to be the map's paper, and every pixel is scaled so the
 * paper comes out equally bright, and white, everywhere. Sharp reflections (a building or
 * branches mirrored in the glass) are not removed: a single photo cannot tell
 * them from print.
 */
/**
 * True for a white-on-black print rather than black-on-white: mostly dark, and with lines lighter than what is around them.
 * Darkness alone would take bare metal, or a white sign at dusk, for a black board.
 */
export function isDark(r: Raster): boolean {
  let dark = 0, n = 0;
  for (let i = 0; i < r.data.length; i += 40, n++) if (0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2] < 110) dark++;
  if (dark <= n * 0.55) return false;
  const k = Math.max(1, Math.round(Math.max(r.w, r.h) / 1000)), d = 4, w = Math.floor(r.w / k), h = Math.floor(r.h / k);
  const lum = (x: number, y: number) => { const i = (y * r.w + x) * k * 4; return 0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2]; };
  let light = 0, black = 0;
  for (let y = d; y < h - d; y += 2) for (let x = d; x < w - d; x++) {
    const v = lum(x, y), step = Math.max(8, 0.16 * v);
    for (const [a, b] of [[lum(x - d, y), lum(x + d, y)], [lum(x, y - d), lum(x, y + d)]]) {
      if (v - Math.max(a, b) > step) light++;
      else if (Math.min(a, b) - v > step) black++;
    }
  }
  return light >= black;
}

/** The negative of a picture. */
export function invert(r: Raster): Raster {
  const out = new Uint8ClampedArray(r.data.length);
  for (let i = 0; i < out.length; i += 4) { out[i] = 255 - r.data[i]; out[i + 1] = 255 - r.data[i + 1]; out[i + 2] = 255 - r.data[i + 2]; out[i + 3] = 255; }
  return { w: r.w, h: r.h, data: out };
}

/**
 * Even lighting for either kind of print. A white-on-black board is turned into its negative
 * first, so that its board plays the part of the white paper, corrected, and turned back.
 * Glare on a dark board becomes shade on the negative, which is what the correction removes.
 */
export function evenLightingAuto(r: Raster, dark = isDark(r)): Raster {
  return dark ? invert(evenLighting(invert(r))) : evenLighting(r);
}

export function evenLighting(r: Raster): Raster {
  const cells = 8;
  const size = Math.max(8, Math.ceil(Math.max(r.w, r.h) / cells));
  const gw = Math.ceil(r.w / size), gh = Math.ceil(r.h / size);
  // Brightness of the paper in each cell, per colour channel. A map is printed on white, so
  // scaling each channel until the paper reads white also removes any tint (blue sky in the
  // glass, yellowing) along with the shade.
  const paper = [0, 1, 2].map(() => new Float32Array(gw * gh));
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++)
      for (let c = 0; c < 3; c++) {
        const hist = new Uint32Array(256);
        let n = 0;
        for (let y = gy * size; y < Math.min(r.h, (gy + 1) * size); y += 2)
          for (let x = gx * size; x < Math.min(r.w, (gx + 1) * size); x += 2) { hist[r.data[(y * r.w + x) * 4 + c]]++; n++; }
        let acc = 0, v = 255;
        for (; v > 0 && acc + hist[v] < n * 0.1; v--) acc += hist[v];
        paper[c][gy * gw + gx] = Math.max(v, 24);
      }
  const target = 245;
  const out = new Uint8ClampedArray(r.data.length);
  for (let y = 0; y < r.h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, y / size - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < r.w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, x / size - 0.5)), x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), ax = fx - x0;
      const i = (y * r.w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p = paper[c];
        const here = (p[y0 * gw + x0] * (1 - ax) + p[y0 * gw + x1] * ax) * (1 - ay) + (p[y1 * gw + x0] * (1 - ax) + p[y1 * gw + x1] * ax) * ay;
        out[i + c] = r.data[i + c] * Math.min(4, Math.max(0.5, target / here));
      }
      out[i + 3] = 255;
    }
  }
  return { w: r.w, h: r.h, data: out };
}

/**
 * Restores a faded or colour-cast picture: each channel is stretched so its
 * 1st..99th percentile fills the full range (this also removes a yellow or
 * blue cast), then colours are made a little more vivid.
 */
export function enhance(r: Raster, saturation = 1.25): Raster {
  const out = new Uint8ClampedArray(r.data.length);
  const lo = [0, 0, 0], hi = [255, 255, 255];
  const n = r.w * r.h;
  for (let c = 0; c < 3; c++) {
    const hist = new Uint32Array(256);
    for (let i = c; i < r.data.length; i += 4) hist[r.data[i]]++;
    let acc = 0, v = 0;
    for (; v < 256 && acc + hist[v] < n * 0.01; v++) acc += hist[v];
    lo[c] = v;
    for (acc = 0, v = 255; v >= 0 && acc + hist[v] < n * 0.01; v--) acc += hist[v];
    hi[c] = Math.max(v, lo[c] + 1);
  }
  for (let i = 0; i < r.data.length; i += 4) {
    const R = ((r.data[i] - lo[0]) * 255) / (hi[0] - lo[0]);
    const G = ((r.data[i + 1] - lo[1]) * 255) / (hi[1] - lo[1]);
    const B = ((r.data[i + 2] - lo[2]) * 255) / (hi[2] - lo[2]);
    const y = 0.299 * R + 0.587 * G + 0.114 * B;
    out[i] = y + (R - y) * saturation;
    out[i + 1] = y + (G - y) * saturation;
    out[i + 2] = y + (B - y) * saturation;
    out[i + 3] = 255;
  }
  return { w: r.w, h: r.h, data: out };
}

const ycc = (R: number, G: number, B: number): RGB => [
  0.5 * (0.299 * R + 0.587 * G + 0.114 * B),
  -0.169 * R - 0.331 * G + 0.5 * B,
  0.5 * R - 0.419 * G - 0.081 * B,
];

/**
 * How far each pixel's colour is from the nearest of `colours` (0 = identical).
 * Brightness counts half as much as hue, so a walkway in shade or under glare
 * still reads as the same colour.
 */
export function colourDistance(r: Raster, colours: RGB[]): Float32Array {
  const ref = colours.map((c) => ycc(c[0], c[1], c[2]));
  const out = new Float32Array(r.w * r.h);
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const [y, cb, cr] = ycc(r.data[i], r.data[i + 1], r.data[i + 2]);
    let best = Infinity;
    for (const c of ref) best = Math.min(best, (y - c[0]) ** 2 + (cb - c[1]) ** 2 + (cr - c[2]) ** 2);
    out[p] = Math.sqrt(best);
  }
  return out;
}

/**
 * Picks the colour tolerance for this particular picture. Pixels the same
 * colour as the sample pile up near distance 0; the next most similar thing in
 * the picture (lawn, water, background) piles up further out. The tolerance is
 * set in the empty stretch between the two, so pastel maps and bold maps both work.
 */
export function autoTolerance(dist: Float32Array): number {
  const MAX = 90;
  const raw = new Float32Array(MAX + 2);
  for (let i = 0; i < dist.length; i++) raw[Math.min(MAX + 1, Math.round(dist[i]))]++;
  const h = Array.from({ length: MAX + 1 }, (_, k) => (raw[Math.max(0, k - 1)] + raw[k] + raw[Math.min(MAX, k + 1)]) / 3);
  let peak = 0;
  for (let k = 1; k <= 8; k++) if (h[k] > h[peak]) peak = k;
  const floor = dist.length * 0.0005;
  let low = h[peak], lowAt = peak;
  for (let k = peak + 1; k <= MAX; k++) {
    if (h[k] < low * 0.85) { low = h[k]; lowAt = k; }
    else if (k > peak + 3 && h[k] > 2.5 * low + floor) return Math.max(6, (lowAt + k) / 2);
  }
  return 28; // nothing else is close in colour: any moderate tolerance will do
}

/** Pixels within `tolerance` of the sample colours. */
export function colourMask(r: Raster, colours: RGB[], tolerance: number, dist = colourDistance(r, colours)): Mask {
  const data = new Uint8Array(r.w * r.h);
  for (let p = 0; p < data.length; p++) if (dist[p] <= tolerance) data[p] = 1;
  return { w: r.w, h: r.h, data };
}

/** Sliding minimum (or maximum) over a square of side 2R + 1. */
export function slide(v: Float32Array, w: number, h: number, R: number, max: boolean): Float32Array {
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
 * Thin coloured lines, found by contrast rather than by exact colour. In a photo a line three
 * pixels wide drifts from orange to brown to pink along its length, because print, blur and the
 * phone's sharpening all bleed into it; but it stays redder (say) than whatever is on both sides
 * of it. So: measure each pixel along the sample's hue, and keep what rises above its
 * surroundings. Broad areas of the same colour do not rise above themselves and drop out, as does
 * black or white lettering, which has no hue.
 * Null when the tap was not on a thin coloured line (then plain colour matching suits better).
 */
export function lineMask(r: Raster, colour: RGB, seed: Px, strict = 1): Mask | null {
  const { w, h } = r, n = w * h, [, cb, cr] = ycc(...colour), chroma = Math.hypot(cb, cr);
  if (chroma < 10) return null;
  const v = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) { const c = ycc(r.data[i], r.data[i + 1], r.data[i + 2]); v[p] = (c[1] * cb + c[2] * cr) / chroma; }
  const R = Math.max(3, Math.round(Math.max(w, h) * 0.006));
  const ground = slide(slide(v, w, h, R, false), w, h, R, true);
  // How far the tapped line itself rises, as the yardstick for the rest of it.
  let rise = 0;
  const reach = Math.round(Math.max(w, h) * 0.012);
  for (let y = Math.max(0, Math.round(seed.y) - reach); y <= Math.min(h - 1, Math.round(seed.y) + reach); y++)
    for (let x = Math.max(0, Math.round(seed.x) - reach); x <= Math.min(w - 1, Math.round(seed.x) + reach); x++) rise = Math.max(rise, v[y * w + x] - ground[y * w + x]);
  if (rise < 14) return null;
  const least = Math.max(8, 0.35 * rise) * strict, own = Math.min(12, 0.3 * chroma), data = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (v[p] - ground[p] >= least && v[p] >= own) data[p] = 1;
  return { w, h, data };
}

/** Thin pale lines on a coloured ground, as park maps draw their footpaths: found by being lighter than what is on both sides. */
export function detectPale(r: Raster, opts: DetectOptions = {}): Detection {
  const { w, h, data: d } = r, n = w * h, v = new Float32Array(n), R = Math.max(3, Math.round(Math.max(w, h) * 0.006)), hue = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) { v[p] = (d[i] + 2 * d[i + 1] + d[i + 2]) / 4; const c = ycc(d[i], d[i + 1], d[i + 2]); hue[p] = Math.hypot(c[1], c[2]); }
  const ground = slide(slide(v, w, h, R, false), w, h, R, true), around = slide(slide(hue, w, h, R, true), w, h, R, false), data = new Uint8Array(n);
  for (let p = 0; p < n; p++) if (around[p] > 22 && v[p] - ground[p] > 22 && hue[p] < 0.85 * around[p]) data[p] = 1;
  return trace(r, [[255, 255, 255]], { w, h, data }, opts);
}

/**
 * The main colours of a picture, most common first, so the user can simply
 * point at "this colour is the roads" instead of hitting a thin line with a
 * finger. Taken from the picture itself, so it reflects the lighting it was shot in.
 */
export function palette(r: Raster, max = 8): RGB[] {
  const bins = new Map<number, { n: number; s: [number, number, number] }>();
  for (let i = 0; i < r.data.length; i += 16) { // every fourth pixel is plenty
    const key = ((r.data[i] >> 4) << 8) | ((r.data[i + 1] >> 4) << 4) | (r.data[i + 2] >> 4);
    const b = bins.get(key) ?? bins.set(key, { n: 0, s: [0, 0, 0] }).get(key)!;
    b.n++; b.s[0] += r.data[i]; b.s[1] += r.data[i + 1]; b.s[2] += r.data[i + 2];
  }
  const total = r.data.length / 16;
  const out: { c: RGB; n: number }[] = [];
  for (const b of [...bins.values()].sort((x, y) => y.n - x.n)) {
    const c: RGB = [b.s[0] / b.n, b.s[1] / b.n, b.s[2] / b.n];
    const near = out.find((o) => Math.abs(o.c[0] - c[0]) + Math.abs(o.c[1] - c[1]) + Math.abs(o.c[2] - c[2]) < 70);
    if (near) near.n += b.n;
    else if (out.length < max * 2) out.push({ c, n: b.n });
  }
  return out.filter((o) => o.n > total * 0.004).sort((x, y) => y.n - x.n).slice(0, max).map((o) => o.c);
}

// ---- Mask clean-up ---------------------------------------------------------

function morph(m: Mask, grow: boolean): Mask {
  const { w, h } = m;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = grow ? 0 : 1;
      for (let dy = -1; dy <= 1 && v === (grow ? 0 : 1); dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : m.data[yy * w + xx];
          if (grow ? s : !s) { v = grow ? 1 : 0; break; }
        }
      out[y * w + x] = v;
    }
  return { w, h, data: out };
}
/** Fills pinholes and hairline breaks (lettering printed over a path, JPEG speckle). */
export const close = (m: Mask): Mask => morph(morph(m, true), false);

/** Drops connected blobs smaller than `minArea` pixels. */
export function removeSmall(m: Mask, minArea: number): Mask {
  const { w, h } = m;
  const out = new Uint8Array(m.data);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < out.length; start++) {
    if (!out[start] || seen[start]) continue;
    const blob: number[] = [];
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      blob.push(p);
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (out[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
    }
    if (blob.length < minArea) for (const p of blob) out[p] = 0;
  }
  return { w, h, data: out };
}

/**
 * Fills small enclosed holes in the mask: place markers, icons and lettering
 * printed on top of a walkway. Without this each one becomes a little ring in
 * the centre line.
 */
export function fillHoles(m: Mask, maxArea: number): Mask {
  const { w, h } = m;
  const out = new Uint8Array(m.data);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < out.length; start++) {
    if (out[start] || seen[start]) continue;
    const blob: number[] = [];
    let open = false;
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      blob.push(p);
      const x = p % w, y = (p - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) open = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!out[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (!open && blob.length <= maxArea) for (const p of blob) out[p] = 1;
  }
  return { w, h, data: out };
}

/** Zhang-Suen thinning: shrinks every shape to a one-pixel-wide centre line. */
export function thin(m: Mask): Mask {
  const { w, h } = m;
  const d = new Uint8Array(m.data);
  // Clear the border so neighbour lookups never leave the image.
  for (let x = 0; x < w; x++) d[x] = d[(h - 1) * w + x] = 0;
  for (let y = 0; y < h; y++) d[y * w] = d[y * w + w - 1] = 0;
  const off = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1]; // N, NE, E, SE, S, SW, W, NW
  // A pixel can only go once something next to it has: after the first round, only those are looked at again.
  const next: number[][] = [[], []];
  for (let p = 0; p < d.length; p++) if (d[p] && !(d[p - w] && d[p + 1] && d[p + w] && d[p - 1] && d[p - w + 1] && d[p + w + 1] && d[p + w - 1] && d[p - w - 1])) { next[0].push(p); next[1].push(p); }
  const listed = [new Uint8Array(d.length), new Uint8Array(d.length)], kill: number[] = [];
  for (let pass = 0, still = 0; still < 2; pass = 1 - pass) {
    const now = next[pass], marks = listed[pass];
    next[pass] = []; kill.length = 0;
    for (const p of now) {
      marks[p] = 0;
      if (!d[p]) continue;
      let n = 0, t = 0;
      for (let k = 0; k < 8; k++) {
        const a = d[p + off[k]], b = d[p + off[(k + 1) & 7]];
        n += a;
        if (!a && b) t++;
      }
      if (n < 2 || n > 6 || t !== 1) continue;
      const N = d[p + off[0]], E = d[p + off[2]], S = d[p + off[4]], W = d[p + off[6]];
      if (pass === 0 ? N * E * S === 0 && E * S * W === 0 : N * E * W === 0 && N * S * W === 0) kill.push(p);
    }
    for (const p of kill) d[p] = 0;
    for (const p of kill) for (const o of off) if (d[p + o]) for (const i of [0, 1]) if (!listed[i][p + o]) { listed[i][p + o] = 1; next[i].push(p + o); }
    still = kill.length ? 0 : still + 1;
  }
  return { w, h, data: d };
}

// ---- Centre lines -> path network -----------------------------------------

type Line = { a: number; b: number; pts: Px[] };

/** Turns a thinned mask into junction/end nodes and the pixel chains between them. */
function traceSkeleton(s: Mask): { nodes: Px[]; lines: Line[] } {
  const { w, h, data: d } = s;
  const off = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1];
  const order = [0, 2, 4, 6, 1, 3, 5, 7]; // straight neighbours before diagonal ones
  /** Number of separate arms leaving pixel p: 1 = line end, 2 = along a line, 3+ = junction. */
  const arms = (p: number) => {
    let t = 0;
    for (let k = 0; k < 8; k++) if (!d[p + off[k]] && d[p + off[(k + 1) & 7]]) t++;
    return t;
  };
  const xy = (p: number): Px => ({ x: p % w, y: Math.floor(p / w) });

  // Node pixels, with touching junction pixels merged into one node.
  const nodeOf = new Int32Array(w * h).fill(-1);
  const nodes: Px[] = [];
  const isNodePx = new Uint8Array(w * h);
  for (let p = 0; p < d.length; p++) if (d[p] && arms(p) !== 2) isNodePx[p] = 1;
  for (let p = 0; p < d.length; p++) {
    if (!isNodePx[p] || nodeOf[p] >= 0) continue;
    const id = nodes.length;
    const stack = [p];
    nodeOf[p] = id;
    let sx = 0, sy = 0, n = 0;
    while (stack.length) {
      const q = stack.pop()!;
      const c = xy(q);
      sx += c.x; sy += c.y; n++;
      for (const o of off) if (isNodePx[q + o] && nodeOf[q + o] < 0) { nodeOf[q + o] = id; stack.push(q + o); }
    }
    nodes.push({ x: sx / n, y: sy / n });
  }

  const visited = new Uint8Array(w * h);
  const lines: Line[] = [];
  const direct = new Set<string>();
  const walk = (from: number, first: number) => {
    const a = nodeOf[from];
    const pts: Px[] = [nodes[a], xy(first)];
    let cur = first;
    visited[cur] = 1;
    for (;;) {
      let next = -1, end = -1;
      for (const k of order) {
        const q = cur + off[k];
        if (!d[q]) continue;
        if (isNodePx[q]) { if (nodeOf[q] !== a || pts.length > 3) end = end < 0 ? q : end; }
        else if (!visited[q] && next < 0) next = q;
      }
      if (end >= 0) { pts.push(nodes[nodeOf[end]]); lines.push({ a, b: nodeOf[end], pts }); return; }
      if (next < 0) { // ran out without meeting a node: treat the last pixel as a line end
        nodes.push(xy(cur));
        lines.push({ a, b: nodes.length - 1, pts });
        return;
      }
      visited[next] = 1;
      pts.push(xy(next));
      cur = next;
    }
  };
  for (let p = 0; p < d.length; p++) {
    if (!isNodePx[p]) continue;
    for (const k of order) {
      const q = p + off[k];
      if (!d[q]) continue;
      if (isNodePx[q]) {
        const a = nodeOf[p], b = nodeOf[q];
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (a !== b && !direct.has(key)) { direct.add(key); lines.push({ a, b, pts: [nodes[a], nodes[b]] }); }
      } else if (!visited[q]) walk(p, q);
    }
  }
  // Closed rings with no junction on them.
  for (let p = 0; p < d.length; p++) {
    if (!d[p] || isNodePx[p] || visited[p]) continue;
    isNodePx[p] = 1;
    nodeOf[p] = nodes.length;
    nodes.push(xy(p));
    for (const k of order) if (d[p + off[k]] && !visited[p + off[k]] && !isNodePx[p + off[k]]) walk(p, p + off[k]);
  }
  return { nodes, lines };
}

const len = (pts: Px[]) => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return l;
};

/** Ramer-Douglas-Peucker: keeps only the points needed to stay within `eps` of the original line. */
export function simplify(pts: Px[], eps: number): Px[] {
  if (pts.length <= 2) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  let worst = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const dd = L === 1 && dx === 0 && dy === 0
      ? Math.hypot(pts[i].x - a.x, pts[i].y - a.y)
      : Math.abs(dy * (pts[i].x - a.x) - dx * (pts[i].y - a.y)) / L;
    if (dd > worst) { worst = dd; at = i; }
  }
  if (worst <= eps) return [a, b];
  return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}

export type Network = { nodes: PathNode[]; edges: PathEdge[] };
export type Detection = Network & { /** The colour tolerance that was used. */ tolerance: number };

/** The setting that stands for "as measured" when only thin lines are being followed. */
const LINE_TOLERANCE = 28;

export type DetectOptions = {
  /** How close a pixel's colour must be to a sample to count as walkway. Chosen per picture when omitted. */
  tolerance?: number;
  /** Multiply detected coordinates by this to get full-size image pixels. */
  scale?: number;
  /** Join line ends across gaps up to this fraction of the picture diagonal. 0 turns it off. */
  bridge?: number;
  /**
   * Where the user tapped for each colour (in this raster's pixels), or null for a colour picked from the swatches. The line's thickness there is measured and
   * strokes much thinner (lettering, symbols) or much thicker (filled areas) in the same colour are dropped.
   */
  seeds?: (Px | null)[];
  /**
   * For dashed or dotted lines: close gaps up to about twice this many pixels, so the dashes
   * merge into one line before it is traced. 0 or omitted for solid lines.
   */
  join?: number;
};

/** For every set pixel, roughly how many pixels it is from the nearest unset one (half the stroke width at a centre line). */
function depth(m: Mask): Float32Array {
  const { w, h } = m;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = m.data[i] ? 1e6 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (!d[p]) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { d[p] = 1; continue; }
    d[p] = Math.min(d[p], d[p - 1] + 1, d[p - w] + 1, d[p - w - 1] + 1.414, d[p - w + 1] + 1.414);
  }
  for (let y = h - 2; y >= 1; y--) for (let x = w - 2; x >= 1; x--) {
    const p = y * w + x;
    if (d[p]) d[p] = Math.min(d[p], d[p + 1] + 1, d[p + w] + 1, d[p + w + 1] + 1.414, d[p + w - 1] + 1.414);
  }
  return d;
}

/**
 * Finds the walkway network in a (downscaled) picture from one or more colour
 * samples taken on a walkway: colour match -> clean up -> centre lines ->
 * nodes and edges -> drop specks and stubs -> bridge gaps.
 */
export function detectWalkways(r: Raster, colours: RGB[], opts: DetectOptions = {}): Detection {
  const taps = opts.seeds?.length === colours.length ? opts.seeds : null;
  if (!taps) return trace(r, colours, null, opts);
  // Each tapped colour is looked for as a thin line first; whatever is not one, by plain colour.
  // Every line is traced by itself: mixed together, two routes drawn side by side would run into one.
  const strict = opts.tolerance ? LINE_TOLERANCE / opts.tolerance : 1;
  const parts: Detection[] = [], broad: number[] = [];
  colours.forEach((c, i) => {
    const mask = taps[i] && lineMask(r, c, taps[i]!, strict);
    if (!mask) return broad.push(i);
    const got = trace(r, [c], mask, { ...opts, seeds: [taps[i]], bridge: Math.min(opts.bridge ?? 0.12, 0.05) });
    parts.push({ ...got, edges: got.edges.map((e) => ({ ...e, route: i })) });
  });
  if (!parts.length) return trace(r, colours, null, opts);
  if (broad.length) {
    const got = trace(r, broad.map((i) => colours[i]), null, { ...opts, seeds: broad.map((i) => taps[i]) });
    parts.push({ ...got, edges: got.edges.map((e) => ({ ...e, route: broad[e.route ?? 0] })) });
  }
  return { ...mergeNetworks(parts, 0.007 * Math.hypot(r.w, r.h) * (opts.scale ?? 1)), tolerance: parts[parts.length - 1].tolerance };
}

/** Puts networks together, leaving out stretches that run within `near` of one already there. */
function mergeNetworks(nets: Network[], near: number): Network {
  const out: Network = { nodes: [], edges: [] };
  const placed: [Px, Px][] = [];
  nets.forEach((net, k) => {
    const pos = new Map(net.nodes.map((n) => [n.id, n]));
    const covered = (p: Px) => placed.some(([a, b]) => {
      const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < near;
    });
    const fresh = net.edges.filter((e) => {
      const a = pos.get(e.a)!, b = pos.get(e.b)!;
      return !(covered(a) && covered(b) && covered({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }));
    });
    const used = new Set(fresh.flatMap((e) => [e.a, e.b]));
    out.nodes.push(...net.nodes.filter((n) => used.has(n.id)).map((n) => ({ ...n, id: `${k}${n.id}` })));
    out.edges.push(...fresh.map((e) => ({ ...e, a: `${k}${e.a}`, b: `${k}${e.b}` })));
    for (const e of fresh) placed.push([pos.get(e.a)!, pos.get(e.b)!]);
  });
  return out;
}

/** One pass of tracing: a ready-made mask of line pixels, or else everything close in colour to `colours`. */
function trace(r: Raster, colours: RGB[], ready: Mask | null, opts: DetectOptions): Detection {
  const { scale = 1, bridge = 0.12 } = opts;
  const diag = Math.hypot(r.w, r.h);
  const area = r.w * r.h;
  let tolerance = opts.tolerance ?? LINE_TOLERANCE;
  let raw: Mask;
  if (ready) raw = ready;
  else {
    const dist = colourDistance(r, colours);
    tolerance = opts.tolerance ?? autoTolerance(dist);
    raw = colourMask(r, colours, tolerance, dist);
  }
  if (opts.join) {
    // Dashes are tiny separate marks: swell them until they touch, then shrink back.
    const n = Math.round(opts.join);
    for (let i = 0; i < n; i++) raw = morph(raw, true);
    for (let i = 0; i < n; i++) raw = morph(raw, false);
  }
  const mask = fillHoles(removeSmall(close(raw), Math.max(12, area * 0.0004)), area * 0.004);
  const centre = thin(mask);
  const seeds = opts.seeds?.filter((q): q is Px => !!q) ?? [];
  if (seeds.length) {
    // Thickness of the line the user tapped = the deepest mask pixel near each tap.
    const deep = depth(mask);
    let half = 0;
    const reach = Math.max(4, Math.round(diag * 0.012));
    for (const sd of seeds) {
      let best = 0;
      for (let y = Math.max(0, Math.round(sd.y) - reach); y <= Math.min(r.h - 1, Math.round(sd.y) + reach); y++)
        for (let x = Math.max(0, Math.round(sd.x) - reach); x <= Math.min(r.w - 1, Math.round(sd.x) + reach); x++)
          best = Math.max(best, deep[y * r.w + x]);
      half = half ? Math.min(half, best) : best; // several taps: go by the thinnest tapped line
    }
    if (half > 0) {
      const lo = half >= 2.5 ? half * 0.5 : 0, hi = Math.max(4, half * 3);
      for (let i = 0; i < centre.data.length; i++) if (centre.data[i] && (deep[i] < lo || deep[i] > hi)) centre.data[i] = 0;
    }
  }
  const { nodes, lines } = traceSkeleton(centre);

  // Remove short stubs sticking out of a path (thinning leaves them at corners and wide spots).
  // They are never much longer than the walkway is wide: width = painted area / centre-line length.
  const count = (m: Mask) => m.data.reduce((t, v) => t + v, 0);
  const width = count(mask) / Math.max(1, count(centre));
  const stub = Math.max(6, 1.5 * width);
  let keep = lines.filter((l) => l.a !== l.b || len(l.pts) > stub * 3);
  for (let round = 0; round < 3; round++) {
    const deg = new Map<number, number>();
    for (const l of keep) { deg.set(l.a, (deg.get(l.a) ?? 0) + 1); deg.set(l.b, (deg.get(l.b) ?? 0) + 1); }
    const next = keep.filter((l) => !((deg.get(l.a) === 1 || deg.get(l.b) === 1) && deg.get(l.a)! + deg.get(l.b)! > 2 && len(l.pts) < stub));
    if (next.length === keep.length) break;
    keep = next;
  }

  // Remove tiny separate pieces (map lettering, icons that happen to share the colour).
  const group = new Map<number, number>();
  const find = (x: number): number => (group.get(x) === undefined || group.get(x) === x ? x : (group.set(x, find(group.get(x)!)), group.get(x)!));
  for (const l of keep) group.set(find(l.a), find(l.b));
  const total = new Map<number, number>();
  for (const l of keep) total.set(find(l.a), (total.get(find(l.a)) ?? 0) + len(l.pts));
  keep = keep.filter((l) => total.get(find(l.a))! >= diag * 0.04);

  // Polylines -> straight segments.
  const out: Network = { nodes: [], edges: [] };
  const idOf = new Map<number, string>();
  const add = (p: Px) => {
    const id = `d${out.nodes.length}`;
    out.nodes.push({ id, x: (p.x + 0.5) * scale, y: (p.y + 0.5) * scale });
    return id;
  };
  const nodeId = (i: number) => idOf.get(i) ?? (idOf.set(i, add(nodes[i])), idOf.get(i)!);
  for (const l of keep) {
    const s = simplify(l.pts, 1.5);
    let prev = nodeId(l.a);
    for (let i = 1; i < s.length; i++) {
      const cur = i === s.length - 1 ? nodeId(l.b) : add(s[i]);
      if (cur !== prev) out.edges.push({ a: prev, b: cur });
      prev = cur;
    }
  }
  // Several colours were given: note which colour each stretch is drawn in (route types).
  if (colours.length > 1) {
    const pos = new Map(out.nodes.map((n) => [n.id, n]));
    for (const e of out.edges) {
      const a = pos.get(e.a)!, b = pos.get(e.b)!;
      const x = Math.min(r.w - 1, Math.max(0, Math.round((a.x + b.x) / 2 / scale))), y = Math.min(r.h - 1, Math.max(0, Math.round((a.y + b.y) / 2 / scale)));
      const here = ycc(r.data[(y * r.w + x) * 4], r.data[(y * r.w + x) * 4 + 1], r.data[(y * r.w + x) * 4 + 2]);
      let best = 0, bd = Infinity;
      colours.forEach((c, i) => {
        const k = ycc(c[0], c[1], c[2]);
        const dd = (here[0] - k[0]) ** 2 + (here[1] - k[1]) ** 2 + (here[2] - k[2]) ** 2;
        if (dd < bd) { bd = dd; best = i; }
      });
      e.route = best;
    }
  }
  const joined = bridge > 0 ? bridgeGaps(out, bridge * diag * scale) : out;
  return { ...dropSmallPieces(joined, diag * scale * 0.07), tolerance };
}

/** Removes separate pieces of network whose total length is under `minLength` (stray marks that survived). */
export function dropSmallPieces(net: Network, minLength: number): Network {
  const parent = new Map<string, string>(net.nodes.map((n) => [n.id, n.id]));
  const find = (x: string): string => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x)!)!); x = parent.get(x)!; } return x; };
  for (const e of net.edges) parent.set(find(e.a), find(e.b));
  const pos = new Map(net.nodes.map((n) => [n.id, n]));
  const total = new Map<string, number>();
  for (const e of net.edges) {
    const a = pos.get(e.a)!, b = pos.get(e.b)!;
    total.set(find(e.a), (total.get(find(e.a)) ?? 0) + Math.hypot(a.x - b.x, a.y - b.y));
  }
  const edges = net.edges.filter((e) => total.get(find(e.a))! >= minLength);
  const used = new Set(edges.flatMap((e) => [e.a, e.b]));
  return { nodes: net.nodes.filter((n) => used.has(n.id)), edges };
}

/** Shortest distance from `from` to `to` along the network, or Infinity if it is more than `limit`. */
function walkDistance(P: Map<string, PathNode>, D: Map<string, string[]>, from: string, to: string, limit: number): number {
  const best = new Map<string, number>([[from, 0]]);
  const done = new Set<string>();
  for (;;) {
    let u: string | null = null, du = Infinity;
    for (const [k, v] of best) if (!done.has(k) && v < du) { u = k; du = v; }
    if (u === null || du > limit) return Infinity;
    if (u === to) return du;
    done.add(u);
    for (const v of D.get(u) ?? []) {
      const nd = du + Math.hypot(P.get(u)!.x - P.get(v)!.x, P.get(u)!.y - P.get(v)!.y);
      if (nd < (best.get(v) ?? Infinity)) best.set(v, nd);
    }
  }
}

/**
 * Infills breaks in the network: a path that stops dead (because moss, a
 * sticker or fading hides the rest) is joined to the path it most plausibly
 * continued into, if that is within `maxGap` and roughly straight ahead.
 * Added links are flagged `inferred`.
 */
export function bridgeGaps(net: Network, maxGap: number): Network {
  const nodes = [...net.nodes];
  const edges = [...net.edges];
  const pos = () => new Map(nodes.map((n) => [n.id, n]));
  const degree = () => {
    const d = new Map<string, string[]>();
    for (const e of edges) { (d.get(e.a) ?? d.set(e.a, []).get(e.a)!).push(e.b); (d.get(e.b) ?? d.set(e.b, []).get(e.b)!).push(e.a); }
    return d;
  };
  const ends = [...degree()].filter(([, v]) => v.length === 1).map(([k]) => k);
  for (const id of ends) {
    const P = pos(), D = degree();
    if (D.get(id)?.length !== 1) continue; // already bridged from the other side
    const e = P.get(id)!;
    // Heading of the path as it reaches its end, measured over a decent run-up:
    // the last few pixels before a break are ragged and point anywhere.
    let back = P.get(D.get(id)![0])!, prevId = id, curId = D.get(id)![0];
    while (Math.hypot(back.x - e.x, back.y - e.y) < maxGap * 0.4 && D.get(curId)!.length === 2) {
      const nextId = D.get(curId)!.find((n) => n !== prevId)!;
      prevId = curId; curId = nextId; back = P.get(curId)!;
    }
    const dir = Math.atan2(e.y - back.y, e.x - back.x);
    const ahead = (q: Px) => {
      const turn = Math.abs(((Math.atan2(q.y - e.y, q.x - e.x) - dir + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      return turn < 0.9 ? turn : null; // within about 50 degrees of straight on
    };
    let best: { cost: number; node?: string; edge?: number; point?: Px } | null = null;
    for (const n of nodes) {
      if (n.id === id || D.get(id)!.includes(n.id)) continue;
      const g = Math.hypot(n.x - e.x, n.y - e.y), t = ahead(n);
      if (g > maxGap || g < 1e-6 || t === null) continue;
      const cost = g * (1 + t) * (D.get(n.id)?.length === 1 ? 0.6 : 1); // prefer meeting another loose end
      if (!best || cost < best.cost) best = { cost, node: n.id };
    }
    edges.forEach((ed, i) => {
      if (ed.a === id || ed.b === id) return;
      const a = P.get(ed.a)!, b = P.get(ed.b)!;
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      if (!l2) return;
      const t = ((e.x - a.x) * dx + (e.y - a.y) * dy) / l2;
      if (t <= 0.05 || t >= 0.95) return; // near an end: the node case above covers it
      const q = { x: a.x + t * dx, y: a.y + t * dy };
      const g = Math.hypot(q.x - e.x, q.y - e.y), tn = ahead(q);
      if (g > maxGap || g < 1e-6 || tn === null) return;
      const cost = g * (1 + tn);
      if (!best || cost < best.cost) best = { cost, edge: i, point: q };
    });
    const hit = best as { cost: number; node?: string; edge?: number; point?: Px } | null;
    if (!hit) continue;
    // A real break leaves the two sides far apart along the network (or not joined at all).
    // If they are already joined by a short walk, this is just a ragged junction: leave it.
    const target = hit.node ?? edges[hit.edge!].a;
    const gap = hit.node ? Math.hypot(P.get(target)!.x - e.x, P.get(target)!.y - e.y) : Math.hypot(hit.point!.x - e.x, hit.point!.y - e.y);
    if (walkDistance(P, D, id, target, 5 * gap + maxGap) < Infinity) continue;
    if (hit.node) edges.push({ a: id, b: hit.node, inferred: true });
    else {
      const cut = edges[hit.edge!];
      const nid = `b${nodes.length}`;
      nodes.push({ id: nid, ...hit.point! });
      edges.splice(hit.edge!, 1, { ...cut, b: nid }, { ...cut, a: nid });
      edges.push({ a: id, b: nid, inferred: true });
    }
  }
  return { nodes, edges };
}

// ---- Floor plans: wall lines --------------------------------------------------

/**
 * Thin light lines on a dark board (the walls of a fire-escape style floor
 * plan). Colour matching is no use here, because glare makes the board as
 * bright as the lines in places. Instead a pixel counts as "line" when it is
 * clearly brighter than its own surroundings, which holds inside a glare
 * patch and outside it alike.
 */
export function lightLines(src: Raster, contrast = 28): Mask {
  // A black-on-white plan is handled as its negative, so both kinds go through the same test.
  const r = isDark(src) ? src : invert(src);
  const { w, h } = r, n = w * h;
  const lum = new Float32Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) lum[p] = 0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2];
  // Local average over a window much wider than a line, by a summed-area table.
  const W = w + 1, sat = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += lum[y * w + x]; sat[(y + 1) * W + x + 1] = sat[y * W + x + 1] + row; } }
  const rad = Math.max(4, Math.round(Math.max(w, h) / 90));
  const data = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1);
      const mean = (sat[y1 * W + x1] - sat[y0 * W + x1] - sat[y1 * W + x0] + sat[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      const i = (y * w + x) * 4;
      const grey = Math.max(r.data[i], r.data[i + 1], r.data[i + 2]) - Math.min(r.data[i], r.data[i + 1], r.data[i + 2]) < 60; // not a coloured symbol
      if (grey && lum[y * w + x] - mean > contrast) data[y * w + x] = 1;
    }
  }
  return { w, h, data };
}

/**
 * The outline of the building on a floor plan, notches and wings included, shrink-wrapped round
 * the wall lines: the largest connected group plus any sizeable group right beside it,
 * so a separate wing is included but stray marks, lettering and the board's edge are not. Used to keep the position dot
 * inside the building, and as the shape to fit to the building's real footprint.
 */
export function buildingOutline(walls: Mask): Px[] | null {
  const { w, h } = walls;
  const label = new Int32Array(w * h).fill(-1);
  const blobs: number[][] = [];
  const stack: number[] = [];
  for (let s = 0; s < label.length; s++) {
    if (!walls.data[s] || label[s] >= 0) continue;
    const blob: number[] = [];
    stack.push(s); label[s] = s;
    while (stack.length) {
      const p = stack.pop()!;
      blob.push(p);
      const x = p % w, y = (p - x) / w;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { // 2-pixel reach: lines broken by blur still join
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (walls.data[q] && label[q] < 0) { label[q] = s; stack.push(q); }
      }
    }
    blobs.push(blob);
  }
  const biggest = Math.max(0, ...blobs.map((b) => b.length));
  if (biggest < 50) return null;
  // Start from the largest group and take in any sizeable group that lies right beside what is
  // already taken (a wing drawn with a small gap). A distant line, such as the edge of the
  // board itself, stays out.
  const box = (b: number[]) => { let x0 = w, y0 = h, x1 = 0, y1 = 0; for (const p of b) { const x = p % w, y = (p - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x0, y0, x1, y1 }; };
  const cand = blobs.filter((b) => b.length >= biggest / 20).map((b) => ({ b, box: box(b), used: b.length === biggest }));
  const reach = Math.max(w, h) * 0.02;
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of cand) {
      if (c.used) continue;
      const near = cand.some((u) => u.used &&
        Math.max(0, c.box.x0 - u.box.x1, u.box.x0 - c.box.x1) <= reach && Math.max(0, c.box.y0 - u.box.y1, u.box.y0 - c.box.y1) <= reach);
      if (near) { c.used = true; grew = true; }
    }
  }
  const best = cand.filter((c) => c.used).flatMap((c) => c.b);
  // Shrink-wrap: thicken the walls until doorways and broken lines close, flood in from the
  // edge of the picture, and what the flood cannot reach is the building. Worked out on a
  // coarse grid, which is plenty for an outline and much faster.
  const cell = Math.max(1, Math.round(Math.max(w, h) / 300));
  const pad = 14, gw = Math.ceil(w / cell) + 2 * pad, gh = Math.ceil(h / cell) + 2 * pad;
  const seed = new Uint8Array(gw * gh);
  for (const p of best) seed[(Math.floor(Math.floor(p / w) / cell) + pad) * gw + Math.floor((p % w) / cell) + pad] = 1;
  const reachCells = 9; // closes gaps in the outer wall up to about 6% of the plan
  let m: Mask = { w: gw, h: gh, data: seed };
  for (let i = 0; i < reachCells; i++) m = morph(m, true);
  const outside = new Uint8Array(gw * gh);
  const flood = [0];
  outside[0] = 1;
  while (flood.length) {
    const p = flood.pop()!, x = p % gw, y = (p - x) / gw;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy, q = yy * gw + xx;
      if (xx < 0 || yy < 0 || xx >= gw || yy >= gh || outside[q] || m.data[q]) continue;
      outside[q] = 1; flood.push(q);
    }
  }
  let body: Mask = { w: gw, h: gh, data: outside.map((v) => 1 - v) };
  for (let i = 0; i < reachCells; i++) body = morph(body, false); // undo the thickening
  const rim = traceOutline(body);
  if (!rim) return null;
  const px = rim.map((q) => ({ x: (q.x - pad) * cell, y: (q.y - pad) * cell }));
  // A closed line has no ends to simplify between, so split it at its two most distant points.
  let far = 0, fd = 0;
  px.forEach((q, i) => { const d = Math.hypot(q.x - px[0].x, q.y - px[0].y); if (d > fd) { fd = d; far = i; } });
  const eps = Math.max(2, Math.max(w, h) * 0.008);
  return [...simplify(px.slice(0, far + 1), eps).slice(0, -1), ...simplify([...px.slice(far), px[0]], eps).slice(0, -1)];
}

/** The boundary of the largest blob in a mask, as the corner points of its pixels, in order. */
function traceOutline(m: Mask): Px[] | null {
  const big = largestBlob(m);
  if (!big) return null;
  const { w, h, data } = big;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] === 1;
  const start = data.indexOf(1);
  // Walk the pixel edges keeping the blob on the right-hand side.
  let x = start % w, y = Math.floor(start / w), dir = 0; // 0 right, 1 down, 2 left, 3 up
  const x0 = x, y0 = y, out: Px[] = [];
  do {
    out.push({ x, y });
    [x, y] = [x + [1, 0, -1, 0][dir], y + [0, 1, 0, -1][dir]];
    // The two pixels ahead of this corner, left and right of the direction of travel.
    const L = [[x, y - 1], [x, y], [x - 1, y], [x - 1, y - 1]][dir], R = [[x, y], [x - 1, y], [x - 1, y - 1], [x, y - 1]][dir];
    if (on(L[0], L[1])) dir = (dir + 3) % 4;
    else if (!on(R[0], R[1])) dir = (dir + 1) % 4;
  } while ((x !== x0 || y !== y0) && out.length < 4 * w * h);
  return out;
}

function largestBlob(m: Mask): Mask | null {
  const seen = new Uint8Array(m.data.length);
  let best: number[] = [];
  for (let s = 0; s < seen.length; s++) {
    if (!m.data[s] || seen[s]) continue;
    const blob = [s];
    seen[s] = 1;
    for (let i = 0; i < blob.length; i++) {
      const p = blob[i], x = p % m.w;
      for (const q of [x > 0 ? p - 1 : -1, x < m.w - 1 ? p + 1 : -1, p - m.w, p + m.w])
        if (q >= 0 && q < seen.length && m.data[q] && !seen[q]) { seen[q] = 1; blob.push(q); }
    }
    if (blob.length > best.length) best = blob;
  }
  if (!best.length) return null;
  const data = new Uint8Array(seen.length);
  for (const p of best) data[p] = 1;
  return { w: m.w, h: m.h, data };
}

/** Nearest point inside an outline of any shape: `p` itself when it is inside, otherwise the closest point on the edge. */
export function keepInside(outline: Px[], p: Px): Px {
  let inside = false, best = p, bd = Infinity;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[j], b = outline[i];
    if (a.y > p.y !== b.y > p.y && p.x < ((a.x - b.x) * (p.y - b.y)) / (a.y - b.y) + b.x) inside = !inside;
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return inside ? p : best;
}

// ---- "You are here" -----------------------------------------------------------

/**
 * Finds the "You are here" label on a sign: a solid red box with pale lettering
 * and a pointer. Returns the pointer's tip (the spot itself), or the middle of
 * the box when it has no pointer. Null when nothing on the picture looks like one.
 */
export function findYouAreHere(r: Raster): { tip: Px; box: { x0: number; y0: number; x1: number; y1: number } } | null {
  const { w, h } = r, n = w * h, mask = new Uint8Array(n);
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const R = r.data[i], G = r.data[i + 1], B = r.data[i + 2];
    if (R > 95 && R - G > 0.38 * R && R - B > 0.32 * R && Math.abs(G - B) < 0.3 * R) mask[p] = 1;
  }
  const seen = new Uint8Array(n), side = Math.max(w, h);
  // Look for boxes in an "opened" copy, where thin red lines (the pointer, red trails touching
  // it) have been worn away and only solid patches are left.
  // The lettering inside the box is filled in first, or it would break the box up.
  let solid: Mask = { w, h, data: mask };
  for (const grow of [true, true, false, false, false, false, true, true]) solid = morph(solid, grow);
  const thick = solid.data;
  let best: { score: number; tip: Px; box: { x0: number; y0: number; x1: number; y1: number } } | null = null;
  for (let s = 0; s < n; s++) {
    if (!thick[s] || seen[s]) continue;
    const blob = [s];
    seen[s] = 1;
    for (let i = 0; i < blob.length; i++) {
      const p = blob[i], x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, q = yy * w + xx;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && thick[q] && !seen[q]) { seen[q] = 1; blob.push(q); }
      }
    }
    if (blob.length < side * side * 0.00015 || blob.length > n * 0.03) continue;
    // The box is where the red is dense: keep the rows and columns that are mostly red.
    const cols = new Map<number, number>(), rows = new Map<number, number>();
    for (const p of blob) { const x = p % w, y = (p - x) / w; cols.set(x, (cols.get(x) ?? 0) + 1); rows.set(y, (rows.get(y) ?? 0) + 1); }
    const span = (c: Map<number, number>) => { const top = [...c.values()].sort((a, b) => b - a)[Math.floor(c.size * 0.06)]; const k = [...c].filter(([, v]) => v > top * 0.45).map(([q]) => q); return [k.reduce((a, b) => Math.min(a, b)), k.reduce((a, b) => Math.max(a, b))]; };
    const [x0, x1] = span(cols), [y0, y1] = span(rows);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < 10 || bh < 7 || bw / bh > 9 || bh / bw > 1.4) continue;
    let red = 0, pale = 0, dark = 0;
    const reds: number[] = [];
    let tint = 0; // towards orange (+) or pink (-)
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const i = (y * w + x) * 4; reds.push(r.data[i]); tint += (r.data[i + 1] - r.data[i + 2]) / Math.max(1, r.data[i]); }
    tint /= reds.length;
    const usual = reds.sort((a, b) => a - b)[reds.length >> 1];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * w + x) * 4;
      if (mask[y * w + x]) { red++; if (r.data[i] < 0.8 * usual) dark++; }
      else if (Math.min(r.data[i], r.data[i + 1], r.data[i + 2]) > 105) pale++;
      else if (Math.max(r.data[i], r.data[i + 1], r.data[i + 2]) < 150) dark++;
    }
    // Lettering is usually white. Some plans print it in black, which over red comes out as a darker red; then only a
    // long, flat label counts, or any red patch with a mark on it would do.
    const area = bw * bh, long = bw / bh > 2.8, fill = red / area, ink = long ? Math.max(pale, dark) / area : pale / area;
    if (Math.abs(tint) > 0.14 || (long && (usual < 140 || Math.abs(tint) > 0.12))) continue; // a brown board or an orange zone, not a label
    if (fill < 0.5 || (fill > 0.97 && !long) || ink < (long && dark > pale ? 0.05 : 0.02) || (bw / bh > 4.5 && pale > dark)) continue;
    // The lettering sits inside a red margin. Red lettering on white (a logo, say) has no such margin.
    let rim = 0, rimRed = 0;
    const inset = Math.max(1, Math.round(bh * 0.06));
    for (let x = x0 + inset; x <= x1 - inset; x++) for (const y of [y0 + inset, y1 - inset]) { rim++; if (mask[y * w + x]) rimRed++; }
    if (rimRed < 0.5 * rim) continue;
    const tip = followPointer(r, { x0, y0, x1, y1 });
    const score = fill * Math.min(1, ink * 8) * Math.sqrt(blob.length);
    if (!best || score > best.score) best = { score, tip, box: { x0, y0, x1, y1 } };
  }
  return best && { tip: best.tip, box: best.box };
}

/**
 * The end of a label's pointer. Rays are cast from the box in every direction; the pointer is
 * the direction with the most red in it before the red gives out (but not
 * indefinitely: something red that runs on for many box-widths is a trail, not a pointer).
 */
function followPointer(r: Raster, box: { x0: number; y0: number; x1: number; y1: number }): Px {
  const { w, h } = r, bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2, limit = 2 * bw, rim = Math.max(2, bh * 0.15);
  // How red a spot is, 0..1. The line is thin and blurred, so take the reddest of the pixels around.
  // Orange and brown (green well above blue) are trails, and count for less.
  const redness = (x: number, y: number) => {
    let m = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.round(x) + dx, yy = Math.round(y) + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const i = (yy * w + xx) * 4, R = r.data[i], G = r.data[i + 1], B = r.data[i + 2];
      if (R > 60) m = Math.max(m, (R - Math.max(G, B)) / R - Math.max(0, (G - B) / R - 0.05));
    }
    return m;
  };
  let best = { x: cx, y: cy }, top = Math.max(1, bh * 0.08);
  // Rays start at points round the box's edge, since pointers often leave from a corner.
  const starts: Px[] = [];
  for (let k = 0; k <= 6; k++) {
    starts.push({ x: box.x0 + (bw * k) / 6, y: box.y0 }, { x: box.x0 + (bw * k) / 6, y: box.y1 });
    starts.push({ x: box.x0, y: box.y0 + (bh * k) / 6 }, { x: box.x1, y: box.y0 + (bh * k) / 6 });
  }
  for (const st of starts) for (let a = 0; a < 180; a++) {
    const c = Math.cos((a * Math.PI) / 90), s = Math.sin((a * Math.PI) / 90);
    // Outward only: a ray that crosses the label would score the label's own red.
    const px = st.x + c * 2, py = st.y + s * 2;
    if (px > box.x0 && px < box.x1 && py > box.y0 && py < box.y1) continue;
    let sum = 0, peak = 0, last = 0, miss = 0;
    for (let d = 1; d <= limit && miss < 8; d++) {
      const x = st.x + c * d, y = st.y + s * d;
      if (x > box.x0 - rim && x < box.x1 + rim && y > box.y0 - rim && y < box.y1 + rim) continue; // the label's own border
      const v = redness(x, y) - 0.12;
      sum += v; miss = v > 0 ? 0 : miss + 1;
      if (sum > peak) { peak = sum; last = d; }
    }
    if (peak > top && last < limit - 1) { top = peak; best = { x: st.x + c * last, y: st.y + s * last }; }
  }
  return best;
}
