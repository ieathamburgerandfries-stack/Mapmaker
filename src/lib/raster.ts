import type { PathEdge, PathNode, Px } from './types';

/** RGBA pixels, row by row. */
export type Raster = { w: number; h: number; data: Uint8Array | Uint8ClampedArray };
/** One byte per pixel: 1 = set. */
export type Mask = { w: number; h: number; data: Uint8Array };
export type RGB = [number, number, number];

// ---- Colour ----------------------------------------------------------------

/**
 * The colour of the line under a tap. A walkway on a map is often only a few
 * pixels wide and a finger is not, so a plain average would mostly pick up the
 * background. Instead: look at the patch around the tap, take its commonest
 * colour as the background, and return the average of the pixels that differ
 * most from it. On a broad area of one colour this is just that colour.
 */
export function sampleColour(r: Raster, x: number, y: number, radius = 5): RGB {
  const px: RGB[] = [];
  for (let yy = Math.max(0, Math.round(y) - radius); yy <= Math.min(r.h - 1, Math.round(y) + radius); yy++)
    for (let xx = Math.max(0, Math.round(x) - radius); xx <= Math.min(r.w - 1, Math.round(x) + radius); xx++) {
      const i = (yy * r.w + xx) * 4;
      px.push([r.data[i], r.data[i + 1], r.data[i + 2]]);
    }
  const med = [0, 1, 2].map((c) => px.map((p) => p[c]).sort((a, b) => a - b)[px.length >> 1]);
  const far = px
    .map((p) => ({ p, d: Math.abs(p[0] - med[0]) + Math.abs(p[1] - med[1]) + Math.abs(p[2] - med[2]) }))
    .sort((a, b) => b.d - a.d);
  // Uniform patch: nothing stands out, so use it all. Otherwise the most different sixth.
  const pick = far[0].d < 40 ? far : far.slice(0, Math.max(3, Math.round(px.length / 6)));
  const sum = [0, 0, 0];
  for (const { p } of pick) { sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; }
  return [sum[0] / pick.length, sum[1] / pick.length, sum[2] / pick.length];
}

/**
 * Evens out lighting: shade from a tree, a dim evening, one side brighter than
 * the other. The picture is divided into a coarse grid; the brightest tones in
 * each cell are taken to be the map's paper, and every pixel is scaled so the
 * paper comes out equally bright, and white, everywhere. Sharp reflections (a building or
 * branches mirrored in the glass) are not removed: a single photo cannot tell
 * them from print.
 */
/** True for a picture that is mostly dark: a white-on-black print rather than black-on-white. */
export function isDark(r: Raster): boolean {
  let dark = 0, n = 0;
  for (let i = 0; i < r.data.length; i += 40, n++) if (0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2] < 110) dark++;
  return dark > n * 0.55;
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
  let changed = true;
  const kill: number[] = [];
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      kill.length = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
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
      if (kill.length) changed = true;
    }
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

export type DetectOptions = {
  /** How close a pixel's colour must be to a sample to count as walkway. Chosen per picture when omitted. */
  tolerance?: number;
  /** Multiply detected coordinates by this to get full-size image pixels. */
  scale?: number;
  /** Join line ends across gaps up to this fraction of the picture diagonal. 0 turns it off. */
  bridge?: number;
  /**
   * Where the user tapped (in this raster's pixels). The line's thickness there is measured and
   * strokes much thinner (lettering, symbols) or much thicker (filled areas) in the same colour are dropped.
   */
  seeds?: Px[];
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
  const { scale = 1, bridge = 0.12 } = opts;
  const diag = Math.hypot(r.w, r.h);
  const dist = colourDistance(r, colours);
  const tolerance = opts.tolerance ?? autoTolerance(dist);
  const area = r.w * r.h;
  let raw = colourMask(r, colours, tolerance, dist);
  if (opts.join) {
    // Dashes are tiny separate marks: swell them until they touch, then shrink back.
    const n = Math.round(opts.join);
    for (let i = 0; i < n; i++) raw = morph(raw, true);
    for (let i = 0; i < n; i++) raw = morph(raw, false);
  }
  const mask = fillHoles(removeSmall(close(raw), Math.max(12, area * 0.0004)), area * 0.004);
  const centre = thin(mask);
  if (opts.seeds?.length) {
    // Thickness of the line the user tapped = the deepest mask pixel near each tap.
    const deep = depth(mask);
    let half = 0;
    const reach = Math.max(4, Math.round(diag * 0.012));
    for (const sd of opts.seeds) {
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
 * The outline of the building on a floor plan: the convex shape wrapped round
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
  // Convex hull (monotone chain) of that group.
  const pts = best.map((p) => ({ x: p % w, y: Math.floor(p / w) })).sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Px, a: Px, b: Px) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Px[]) => { const out: Px[] = []; for (const p of list) { while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop(); out.push(p); } out.pop(); return out; };
  return simplify([...half(pts), ...half([...pts].reverse())], Math.max(2, Math.max(w, h) * 0.006));
}

/** Nearest point inside a convex outline: `p` itself when it is inside, otherwise the closest point on the edge. */
export function keepInside(outline: Px[], p: Px): Px {
  let inside = true, sign = 0, best = p, bd = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) inside = false; sign = sign || Math.sign(c); }
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + t * dx, y: a.y + t * dy }, d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return inside ? p : best;
}
