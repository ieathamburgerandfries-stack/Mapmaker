import { GUIDE } from '../../guide.generated';
import { blocksOf, spansOf } from '../markdown';

test('the capture guide reads as words, with no Markdown left in it', () => {
  const all = blocksOf(GUIDE), words = all.flatMap((b) => (b.kind === 'row' ? b.cells.flatMap((c) => c.spans) : b.spans)).filter((s) => !s.code).map((s) => s.text).join(' ');
  expect(words).not.toMatch(/\*\*|\]\(|\| ---/);
  expect(new Set(all.map((b) => b.kind))).toEqual(new Set(['head', 'text', 'item', 'row']));
  expect(spansOf('a **b *c*** [d](e)')[1]).toMatchObject({ bold: true });
});
