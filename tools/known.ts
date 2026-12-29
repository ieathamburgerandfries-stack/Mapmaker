/**
 * Makes src/lib/known.generated.ts: fingerprints of the park maps NParks publishes, not the maps themselves.
 *   npx tsx tools/known.ts <folder>
 * The folder holds each map drawn from its PDF as <name of the PDF>.png, some 2000 pixels long (pdftoppm -png -scale-to 2000).
 */
import fs from 'fs';
import path from 'path';

import { pack } from '../src/lib/known';
import { Feature, fingerprint } from '../src/lib/match';
import { SETS } from '../src/lib/parkColours';

const { PNG } = require('pngjs');
const dir = process.argv[2], NOT = /guide|booklet|^c2c|diy|english|penang|eastern-corridor|hiking|treetop|chemperai|prunus|pcn-\w+-brochure/; // leaflets, not signs
const NAMES: Record<string, string> = { btnrmap: 'Bukit Timah Nature Reserve', 'bukit-timah-nature-reserve': 'Bukit Timah Nature Reserve', 'one-north': 'one-north Park', 'eljv-overll-plan-mapboard': 'Jurong Lake Gardens', lnr: 'Labrador Nature Reserve', 'nparks-overall': 'Park Connector Network', rrnp: 'Rifle Range Nature Park', sbwr: 'Sungei Buloh Wetland Reserve', 'ecl-brochure': 'Eastern Coastal Loop', 'fcp-map': 'Fort Canning Park', 'central-catchment-nature-reserve': 'Central Catchment Nature Reserve (MacRitchie)' };
const SET: Record<string, string> = { btnrmap: 'bukit-timah', rrnp: 'rifle-range', lnr: 'labrador', 'nparks-overall': 'pcn-overall', 'ecl-brochure': 'eastern-coastal-loop', eljv: 'jurong-lake' };
/** The strongest from every part of the sheet in turn: the title and legend take most of the strongest overall, and a photo may leave those out. */
function spread(f: Feature[], w: number, h: number, n: number): Feature[] {
  const N = 9, cells = Array.from({ length: N * N }, () => [] as Feature[]), out: Feature[] = [];
  for (const q of f) cells[Math.min(N - 1, Math.floor((q.y / h) * N)) * N + Math.min(N - 1, Math.floor((q.x / w) * N))].push(q);
  for (let i = 0; out.length < n && cells.some((c) => c.length > i); i++) for (const c of cells) if (c[i] && out.length < n) out.push(c[i]);
  return out;
}
const rows = fs.readdirSync(dir).filter((f) => f.endsWith('.png') && !NOT.test(f)).map((f) => {
  const id = path.basename(f, '.png'), p = PNG.sync.read(fs.readFileSync(path.join(dir, f))), g = fingerprint({ w: p.width, h: p.height, data: p.data }, 1400, 720), top = new Set(fingerprint({ w: p.width, h: p.height, data: p.data }, 170, 720).features.map((q) => `${q.x} ${q.y}`)), isTop = (q: Feature) => top.has(`${q.x} ${q.y}`);
  g.features = [...g.features.filter(isTop), ...spread(g.features.filter((q) => !isTop(q)), g.w, g.h, 850 - top.size)];
  const key = Object.keys(NAMES).find((k) => id.startsWith(k)), name = key ? NAMES[key] : id.replace(/-map.*$/, '').replace(/-\d+$/, '').replace(/(^|-)(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase());
  const s = Object.keys(SET).find((k) => id.startsWith(k)), set = s ? SETS.find((q) => q.name.startsWith(SET[s])) : SETS.map((q) => ({ q, n: Math.max(0, ...q.name.split(', ').filter((n) => id.startsWith(n)).map((n) => n.length)) })).filter((x) => x.n).sort((a, b) => b.n - a.n)[0]?.q;
  console.log(id.padEnd(48), name.padEnd(48), set?.name ?? '-', g.features.length);
  return [id, name, set?.name ?? '', Math.round(p.width * g.k), Math.round(p.height * g.k), pack(g.features)];
});
fs.writeFileSync(path.join(__dirname, '../src/lib/known.generated.ts'), `// Made by tools/known.ts: fingerprints for recognising these maps, not pictures of them.\nimport type { Row } from './known';\n\nexport const KNOWN: Row[] = [\n${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}\n];\n`);
