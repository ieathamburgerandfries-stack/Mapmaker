/** Every map made anew from its photos, and compared with the time before: see tools/check/all.ts. */
const { buildSync } = require('esbuild');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mapmaker-check-'));
buildSync({ entryPoints: ['all', 'one'].map((n) => path.join(__dirname, 'check', `${n}.ts`)), bundle: true, platform: 'node', target: 'node20', outdir: out, logLevel: 'error', external: ['react-native', 'expo*'] });
const r = spawnSync(process.execPath, [path.join(out, 'all.js'), ...process.argv.slice(2)], { stdio: 'inherit', cwd: path.join(__dirname, '..') });
fs.rmSync(out, { recursive: true, force: true });
process.exitCode = r.status ?? 1;
