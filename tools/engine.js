/** Bundles the engine's page (src/engine/page.ts) into one string, src/engine/page.generated.ts. `--check`: only says whether that is up to date. */
const { buildSync } = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..'), out = path.join(root, 'src/engine/page.generated.ts');
const js = buildSync({ entryPoints: [path.join(root, 'src/engine/page.ts')], bundle: true, write: false, format: 'iife', target: ['safari15', 'chrome80'], minify: true, legalComments: 'none' }).outputFiles[0].text;
const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
const text = `// Made by tools/engine.js from page.ts. Do not edit: run \`npm run engine\`.\nexport const PAGE = ${JSON.stringify(html)};\n`;
const now = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
if (process.argv.includes('--check')) {
  if (now !== text) { console.error('src/engine/page.generated.ts is out of date: run `npm run engine`.'); process.exit(1); }
} else if (now !== text) { fs.writeFileSync(out, text); console.log(`Engine page: ${Math.round(text.length / 1024)} KB.`); }

/** The capture guide as it is in docs/, for the information button. */
const guide = path.join(root, 'src/guide.generated.ts');
const words = `// Made by tools/engine.js from docs/CAPTURE_GUIDE.md. Do not edit: run \`npm run engine\`.\nexport const GUIDE = ${JSON.stringify(fs.readFileSync(path.join(root, 'docs/CAPTURE_GUIDE.md'), 'utf8'))};\n`;
const had = fs.existsSync(guide) ? fs.readFileSync(guide, 'utf8') : '';
if (process.argv.includes('--check')) {
  if (had !== words) { console.error('src/guide.generated.ts is out of date: run `npm run engine`.'); process.exit(1); }
} else if (had !== words) fs.writeFileSync(guide, words);
