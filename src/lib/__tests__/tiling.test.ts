import { levelsOf, TILE, tilesFor } from '../tiling';

test('the squares in view cover it without gaps, at the screen\'s own sharpness', () => {
  const levels = levelsOf(4273, 5617);
  expect(levels.map((l) => [l.cols, l.rows])).toEqual([[5, 6], [3, 3]]);
  const view = { x0: 0, y0: 0, x1: 430, y1: 600 };
  for (const [S, level] of [[0.12, 1], [0.16, 1], [0.3, 0], [0.9, 0]]) {
    const left = -300.4, top = -500.7, t = tilesFor(levels, S, left, top, view, 3);
    expect(t.every((q) => q.level === level)).toBe(true);
    // Never more than a pixel of the picture to one of the screen, unless the picture has no more to give.
    if (S * 3 <= 1) for (const q of t) if (q.width * 3 > 10) expect(levels[level].f / (S * 3)).toBeGreaterThan(0.97);
    // Neighbours touch exactly.
    const cols = [...new Set(t.map((q) => q.left))].sort((a, b) => a - b);
    for (let i = 1; i < cols.length; i++) { const l = t.find((q) => q.left === cols[i - 1])!; expect(l.left + l.width).toBeCloseTo(cols[i], 6); }
    // Everything in view that is picture is under a square.
    const w = 4273 * S, h = 5617 * S;
    for (const [x, y] of [[5, 5], [425, 5], [5, 595], [425, 595]]) if (x > left && x < left + w && y > top && y < top + h) expect(t.some((q) => x >= q.left && x <= q.left + q.width && y >= q.top && y <= q.top + q.height)).toBe(true);
  }
  expect(TILE).toBe(1024);
});
