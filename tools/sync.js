const { createHash, randomBytes, randomInt, timingSafeEqual } = require('crypto');
const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const keepMaps = require('./keep-maps');

/**
 * Copies the maps on your own phone, and the photos they were made from, to `saved-maps/` on this computer by itself, whenever both are on the same Wi-Fi.
 *
 *   npm run sync            starts it (on a Mac: now, and at every login) and shows a code to pair a phone with
 *   npm run sync -- --off   stops it and forgets the phones
 *
 * Only phones paired with a code from here are let in, and a phone only ever sends to the computer it was paired with.
 * Everybody else's copy of the app knows nothing of this computer. Both sides prove that they know the key made when
 * pairing, without sending it again. What is sent is not encrypted: use it on a Wi-Fi you trust.
 */
const PORT = 8788, MINUTES = 10, NAME = 'app.mapmaker.sync';
const hash = (s) => createHash('sha256').update(s).digest('hex');
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function sync(root) {
  const file = path.join(root, '.sync.json');
  const read = () => { try { return { phones: [], ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { phones: [] }; } };
  const write = (s) => { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(s, null, 1), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  const keep = keepMaps(root);

  const server = http.createServer((req, res) => {
    const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    const url = new URL(req.url || '/', 'http://x'), known = read();
    if (url.pathname === '/mapmaker/pair' && req.method === 'POST') {
      let text = '';
      req.on('data', (d) => { text += d; if (text.length > 2000) req.destroy(); });
      req.on('end', () => {
        const now = read(), p = now.pairing;
        if (!p || p.until < Date.now() || p.left <= 0) return send(403, { error: 'No code is waiting. Run npm run sync on the computer for a new one.' });
        let code = ''; try { code = String(JSON.parse(text).code); } catch { /* not a code */ }
        if (!same(code, p.code)) { write({ ...now, pairing: { ...p, left: p.left - 1 } }); return send(403, { error: 'That is not the code on the computer.' }); }
        const phone = { id: randomBytes(6).toString('hex'), key: randomBytes(24).toString('hex'), since: new Date().toISOString() };
        write({ phones: [...now.phones, phone] });
        send(200, { id: phone.id, key: phone.key, name: localName() });
      });
      return;
    }
    const phone = known.phones.find((p) => p.id === (req.headers['x-mapmaker-phone'] || url.searchParams.get('phone')));
    if (!phone) return send(403, { error: 'not paired' });
    // Is this really the computer the phone was paired with? Asked before anything is sent.
    if (url.pathname === '/mapmaker/who') return send(200, { proof: hash(`${phone.key}|${url.searchParams.get('n')}|computer|${phone.key}`) });
    const time = String(req.headers['x-mapmaker-time'] || '');
    if (Math.abs(Date.now() - Number(time)) > 10 * 60000 || !same(req.headers['x-mapmaker-proof'], hash(`${phone.key}|${time}|${req.method}|${url.pathname}|${phone.key}`))) return send(403, { error: 'not paired' });
    keep(req, res, () => send(404, { error: 'nothing here' }));
  });
  /** A new code, good for a few minutes and a few tries, and for one phone. */
  const newCode = () => { const code = String(randomInt(0, 1e6)).padStart(6, '0'); write({ ...read(), pairing: { code, until: Date.now() + MINUTES * 60000, left: 5 } }); return code; };
  return { server, newCode, forget: () => fs.rmSync(file, { force: true }) };
}

const localName = () => { try { return `${execFileSync('scutil', ['--get', 'LocalHostName']).toString().trim()}.local`; } catch { return os.hostname(); } };
const addresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map((a) => a.address);

module.exports = { sync, PORT };

if (require.main === module) {
  const root = path.join(__dirname, '..', 'saved-maps'), s = sync(root), mac = process.platform === 'darwin', has = (f) => process.argv.includes(f);
  const agent = path.join(os.homedir(), 'Library', 'LaunchAgents', `${NAME}.plist`), mine = `gui/${os.userInfo().uid}`;
  const launch = (...a) => { try { execFileSync('launchctl', a, { stdio: 'ignore' }); return true; } catch { return false; } };
  if (has('--off')) {
    if (mac) { launch('bootout', `${mine}/${NAME}`); fs.rmSync(agent, { force: true }); }
    s.forget();
    console.log('Syncing is off. The maps in saved-maps/ stay.');
  } else if (has('--serve')) {
    s.server.listen(PORT);
    // After an update of these files macOS starts it afresh.
    for (const f of [__filename, path.join(__dirname, 'keep-maps.js')]) fs.watchFile(f, { interval: 15000 }, (now, was) => { if (now.mtimeMs !== was.mtimeMs) process.exit(0); });
  } else {
    if (mac) {
      const xml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      fs.mkdirSync(path.dirname(agent), { recursive: true });
      fs.writeFileSync(agent, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${NAME}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(__filename)}</string><string>--serve</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
`);
      launch('bootout', `${mine}/${NAME}`);
      // The old one takes a moment to go.
      let up = false;
      for (let i = 0; i < 10 && !up; i++) { up = launch('bootstrap', mine, agent); if (!up) execFileSync('sleep', ['0.5']); }
      if (!up) { console.error('macOS would not start it. Try again, or run: node tools/sync.js --serve'); process.exit(1); }
    } else s.server.listen(PORT);
    const code = s.newCode();
    console.log(`\nSyncing is on${mac ? ', and starts by itself when you log in' : ' while this window is open'}. Maps go to saved-maps/.\n
To pair your phone (same Wi-Fi): Mapmaker > Backup > Sync with my computer
  Address:  ${addresses()[0] || localName()}
  Code:     ${code}     (for ${MINUTES} minutes, one phone)\n
If macOS asks whether node may accept incoming connections, allow it. To stop: npm run sync -- --off\n`);
  }
}
