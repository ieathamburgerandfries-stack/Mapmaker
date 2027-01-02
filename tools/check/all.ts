import { spawn } from 'child_process';
import fs from 'fs';
import jpeg from 'jpeg-js';
import os from 'os';
import path from 'path';

import { Case, casesIn, compare, Result } from './cases';

/**
 * Makes every map on this computer anew from its photos with the code as it is now, and compares with the time before.
 *
 *   npm run check             all of them; opens a page with before and after side by side
 *   npm run check -- kallang  only those with this in their name
 *   npm run check -- --keep   what is there now becomes the "before" of the next times
 */
const root = process.env.MAPS ?? path.join(process.cwd(), 'saved-maps'), base = path.join(root, '.check'), now = path.join(base, 'now'), before = path.join(base, 'before'), args = process.argv.slice(2), only = args.find((a) => !a.startsWith('--'))?.toLowerCase();
const read = (dir: string, id: string): Result | undefined => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8')) as Result; } catch { return undefined; } };

/** Share of the picture that looks different, on the small copies. */
function difference(id: string): number {
  try {
    const [a, b] = [before, now].map((d) => jpeg.decode(fs.readFileSync(path.join(d, `${id}.jpg`)), { useTArray: true }));
    if (Math.abs(a.width / a.height - b.width / b.height) > 0.03) return 1;
    let n = 0, all = 0;
    for (let y = 2; y < b.height - 2; y += 2) for (let x = 2; x < b.width - 2; x += 2) {
      const i = (y * b.width + x) * 4, X = Math.min(a.width - 2, Math.round((x * a.width) / b.width)), Y = Math.min(a.height - 2, Math.round((y * a.height) / b.height));
      let least = 999; // a pixel's shift is no difference
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const j = ((Y + v) * a.width + X + u) * 4; least = Math.min(least, Math.abs(a.data[j] - b.data[i]) + Math.abs(a.data[j + 1] - b.data[i + 1]) + Math.abs(a.data[j + 2] - b.data[i + 2])); }
      all++; if (least > 90) n++;
    }
    return n / all;
  } catch { return 0; }
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
function page(rows: { c: Case; a?: Result; b: Result; verdict: string; why: string[] }[], without: string[]): string {
  const pic = (dir: string, id: string) => (fs.existsSync(path.join(base, dir, `${id}.jpg`)) ? `<a href="${dir}/${id}.png"><img loading="lazy" src="${dir}/${id}.jpg"></a>` : '<div class="none">no picture</div>');
  const said = (r?: Result) => (!r ? '' : esc(r.failed ?? [r.size?.join('×'), r.place && `${r.place}${r.match ? ` ${Math.round(100 * r.match)}%` : ''}`, r.roads && `${Math.round(100 * r.roads.on)}% of roads on real ones, typically ${r.roads.median.toFixed(1)} m off`, r.circle && 'circle', r.legend && 'legend', r.used !== undefined && `${r.used} of ${r.photos} photos joined`, r.seconds && `${r.seconds} s`].filter(Boolean).join(' · ')));
  return `<!doctype html><meta charset="utf-8"><title>Mapmaker check</title><style>body{font:15px/1.45 system-ui;margin:24px;color:#1f2933;background:#f5f6f8}section{background:#fff;border:1px solid #e4e7ec;border-radius:12px;padding:16px;margin:16px 0}h2{font-size:18px;margin:0 0 4px}.two{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:10px}img{width:100%;border:1px solid #e4e7ec;border-radius:8px;background:#fff}.v{border-radius:99px;padding:2px 10px;font-size:13px;margin-left:8px;color:#fff;background:#667085}.worse{background:#d92d20}.better{background:#12805c}.changed{background:#a15c07}p{margin:4px 0;color:#667085}.none{padding:40px;text-align:center;color:#667085}</style><h1>Mapmaker check</h1><p>${rows.length} maps made anew, ${new Date().toLocaleString()}. Click a picture for full size.</p>${rows.map(({ c, a, b, verdict, why }) => `<section><h2>${esc(c.name)}<span class="v ${verdict}">${verdict}</span></h2><p>${esc(why.join('; '))}</p><div class="two"><div>Before<p>${said(a)}</p>${pic('before', c.id)}</div><div>Now<p>${said(b)}</p>${pic('now', c.id)}</div>${fs.existsSync(path.join(now, `${c.id}-over.jpg`)) ? `<div>On the real map: roads or the building purple, connectors pink, water blue, where the photo was taken red<a href="now/${c.id}-over.jpg"><img loading="lazy" src="now/${c.id}-over.jpg"></a></div>` : ''}</div></section>`).join('')}${without.length ? `<p>No photos here yet: ${esc(without.join(', '))}.</p>` : ''}`;
}

async function main() {
  if (args.includes('--keep')) {
    if (!fs.existsSync(now)) return console.log('Nothing to keep yet: run npm run check first.');
    fs.cpSync(now, before, { recursive: true });
    return console.log('Kept: the next check compares with this one.');
  }
  const { cases: every, without } = casesIn(root), cases = every.filter((c) => !only || c.name.toLowerCase().includes(only));
  if (without.length) console.log(`No photos here yet: ${without.join(', ')}. They come from the phone by themselves (npm run sync).`);
  if (!cases.length) return console.log('Nothing to check.');
  fs.mkdirSync(now, { recursive: true });
  const old = new Map(cases.map((c) => [c.id, read(before, c.id)])), queue = [...cases], rows: Parameters<typeof page>[0] = [];
  const one = async (c: Case) => {
    for (const f of ['.json', '.jpg', '.png', '-over.jpg']) fs.rmSync(path.join(now, `${c.id}${f}`), { force: true });
    const file = path.join(now, `${c.id}.case`);
    fs.writeFileSync(file, JSON.stringify(c));
    const code = await new Promise<number | null>((ok) => { spawn(process.execPath, ['--max-old-space-size=6144', path.join(__dirname, 'one.js'), file, now], { stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', ok); });
    fs.rmSync(file, { force: true });
    const b = read(now, c.id) ?? { id: c.id, name: c.name, photos: c.photos.length, failed: `it stopped (${code}); perhaps too little memory` };
    rows.push({ c, a: old.get(c.id), b, ...compare(old.get(c.id), b, old.get(c.id) ? difference(c.id) : 0) });
    const r = rows[rows.length - 1];
    console.log(`${r.verdict.toUpperCase().padEnd(8)}${c.name}: ${r.why.join('; ') || (b.failed ?? [b.place, b.match && `${Math.round(100 * b.match)}%`, b.roads && `typically ${b.roads.median.toFixed(1)} m off`].filter(Boolean).join(', '))}`);
  };
  // Each takes some 2 GB of memory.
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, os.cpus().length - 1, Math.floor(os.totalmem() / 4e9))) }, async () => { while (queue.length) await one(queue.shift()!); }));
  const rank = ['worse', 'changed', 'better', 'new', 'same'];
  rows.sort((a, b) => rank.indexOf(a.verdict) - rank.indexOf(b.verdict) || a.c.name.localeCompare(b.c.name));
  // The first time there is nothing to compare with: this becomes it.
  for (const r of rows) if (!r.a) for (const f of ['json', 'jpg', 'png']) { const p = path.join(now, `${r.c.id}.${f}`); fs.mkdirSync(before, { recursive: true }); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(before, `${r.c.id}.${f}`)); }
  const html = path.join(base, 'report.html');
  fs.writeFileSync(html, page(rows, without));
  console.log(`\n${rank.map((v) => [v, rows.filter((r) => r.verdict === v).length] as const).filter(([, n]) => n).map(([v, n]) => `${n} ${v}`).join(', ')}. Side by side: ${html}${rows.some((r) => r.a) ? '\nIf that is right: npm run check -- --keep' : ''}`);
  if (process.platform === 'darwin' && process.stdout.isTTY) spawn('open', [html], { stdio: 'ignore', detached: true }).unref();
  if (rows.some((r) => r.verdict === 'worse')) process.exitCode = 1;
}
void main();
