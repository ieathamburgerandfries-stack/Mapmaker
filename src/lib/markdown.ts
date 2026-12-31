/** As much of Markdown as the capture guide uses, taken apart for showing on a phone. */
export type Span = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
export type Block =
  | { kind: 'head'; level: number; spans: Span[] }
  | { kind: 'text'; spans: Span[] }
  | { kind: 'item'; mark: string; spans: Span[] }
  /** A table: on a narrow screen, one card for each row. */
  | { kind: 'row'; cells: { name: string; spans: Span[] }[] };

export function spansOf(t: string): Span[] {
  const out: Span[] = [], re = /\*\*(.+?)\*\*|\*([^*]+?)\*|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/g; let at = 0;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (m.index > at) out.push({ text: t.slice(at, m.index) });
    if (m[1] !== undefined) out.push(...spansOf(m[1]).map((s) => ({ ...s, bold: true }))); else if (m[2] !== undefined) out.push({ text: m[2], italic: true }); else if (m[3] !== undefined) out.push({ text: m[3], code: true }); else out.push({ text: m[4] });
    at = m.index + m[0].length;
  }
  if (at < t.length) out.push({ text: t.slice(at) });
  return out;
}

export function blocksOf(md: string): Block[] {
  const out: Block[] = [], lines = md.split('\n'), cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  let names: string[] | null = null, open: { mark: string | null; text: string } | null = null;
  const close = () => { if (open) out.push(open.mark === null ? { kind: 'text', spans: spansOf(open.text) } : { kind: 'item', mark: open.mark, spans: spansOf(open.text) }); open = null; };
  for (const l of lines) {
    if (/^\s*\|/.test(l)) {
      close();
      if (!names) names = cells(l); else if (!/^\s*\|[\s|:-]+$/.test(l)) { const n = names; out.push({ kind: 'row', cells: cells(l).map((c, i) => ({ name: n[i] ?? '', spans: spansOf(c) })) }); }
      continue;
    }
    names = null;
    const head = /^(#+)\s+(.*)/.exec(l), item = /^\s*(-|\d+\.)\s+(.*)/.exec(l);
    if (!l.trim() || /^!\[/.test(l)) close(); // pictures are left out: they show this very app
    else if (head) { close(); out.push({ kind: 'head', level: head[1].length, spans: spansOf(head[2]) }); }
    else if (item) { close(); open = { mark: item[1] === '-' ? '•' : item[1], text: item[2] }; }
    else if (open) (open as { text: string }).text += ` ${l.trim()}`;
    else open = { mark: null, text: l.trim() };
  }
  close();
  return out;
}
