/** Cutting a large picture into squares, and which of them a view needs. Kept apart from the files, so that it can be tested. */
export const TILE = 1024;
/** One size of the picture: `f` of its own pixels, in cols x rows squares. */
export type Level = { f: number; w: number; h: number; cols: number; rows: number };

/** The sizes kept of a picture: its own, and half of that for looking at more of it at once. */
export function levelsOf(width: number, height: number): Level[] {
  return [1, 0.5].filter((f) => f === 1 || Math.max(width, height) > 2400).map((f) => { const w = Math.round(width * f), h = Math.round(height * f); return { f, w, h, cols: Math.ceil(w / TILE), rows: Math.ceil(h / TILE) }; });
}

export type Placed = { key: string; level: number; n: number; left: number; top: number; width: number; height: number };
/**
 * The squares to draw, laid out where they belong on the screen, edge to edge on whole device pixels. `S`: screen points to a pixel of the
 * picture, whose corner is at (left, top); `view`: what can be seen, in the same points; `ratio`: device pixels to a point. `of`: that size of the picture, whether or not it is the best one.
 */
export function tilesFor(levels: Level[], S: number, left: number, top: number, view: { x0: number; y0: number; x1: number; y1: number }, ratio: number, of?: number): Placed[] {
  // The smallest size that still has a pixel for every one of the screen's.
  let level = of ?? 0;
  if (of === undefined) levels.forEach((l, i) => { if (l.f >= S * ratio * 0.98 && l.f < levels[level].f) level = i; });
  const { f, w, h, cols, rows } = levels[level], out: Placed[] = [], s = S / f, at = (v: number) => Math.round(v * ratio) / ratio;
  const c0 = Math.max(0, Math.floor((view.x0 - left) / s / TILE)), c1 = Math.min(cols - 1, Math.floor((view.x1 - left) / s / TILE)), r0 = Math.max(0, Math.floor((view.y0 - top) / s / TILE)), r1 = Math.min(rows - 1, Math.floor((view.y1 - top) / s / TILE));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const x = at(left + c * TILE * s), y = at(top + r * TILE * s), X = at(left + Math.min(w, (c + 1) * TILE) * s), Y = at(top + Math.min(h, (r + 1) * TILE) * s);
    out.push({ key: `${level}-${r}-${c}`, level, n: r * cols + c, left: x, top: y, width: X - x, height: Y - y });
  }
  return out;
}
