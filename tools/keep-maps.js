const { execFile } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * While the app runs from this computer (`npx expo start`), it hands over every map as it is made or changed, and this
 * puts it in `saved-maps/`: one folder per map with its picture and `map.json`. Git ignores that folder.
 *
 * Deleting a map on the phone does not delete it here, and the version before the latest is kept as `map.previous.json`.
 *
 *   GET  /mapmaker/maps        what is kept: [{ id, name, changedAt }]
 *   GET  /mapmaker/maps/<id>   one map, as a backup file
 *   POST /mapmaker/maps/<id>   keep this one (same format)
 *   GET  /mapmaker/photos      which photos are kept, by name
 *   POST /mapmaker/photos/<id> keep this one: { type, data }. The same photo under two names is kept once.
 */
const ROUTE = '/mapmaker/maps', PHOTOS = '/mapmaker/photos', LIMIT = 80 * 1024 * 1024;
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)(:\d+)?$/i;
const goodId = (id) => /^[\w-]{1,64}$/.test(id);
const TYPES = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif'];

module.exports = function keepMaps(root) {
  const read = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(root, dir, 'map.json'), 'utf8')); } catch { return null; } };
  const dirs = () => (fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
  const dirOf = (id) => dirs().find((d) => d.endsWith(` [${id}]`));
  const age = (m) => m.changedAt ?? m.createdAt ?? 0;
  // Written beside and then renamed, so a crash cannot leave half a file.
  const write = (file, data) => { fs.writeFileSync(`${file}.tmp`, data); fs.renameSync(`${file}.tmp`, file); };

  function list() {
    return dirs().map(read).filter((k) => k && k.map).map(({ map }) => ({ id: map.id, name: map.name, changedAt: age(map), ...(map.made ? { made: true } : {}) }));
  }
  function load(id) {
    const dir = dirOf(id), kept = dir && read(dir);
    if (!kept) return null;
    const pic = fs.readdirSync(path.join(root, dir)).find((f) => f.startsWith('picture.') && TYPES.includes(f.slice(8)));
    const key = fs.readdirSync(path.join(root, dir)).find((f) => /^legend\.\w+$/.test(f));
    const pictures = pic ? { [id]: { type: pic.slice(8), data: fs.readFileSync(path.join(root, dir, pic)).toString('base64') } } : {};
    if (key) pictures[`${id}~legend`] = { type: key.slice(7), data: fs.readFileSync(path.join(root, dir, key)).toString('base64') };
    return { app: 'mapmaker', version: 1, savedAt: kept.savedAt, folders: kept.folders || (kept.folder ? [kept.folder] : []), maps: [kept.map], pictures };
  }
  function keep(id, b) {
    const map = b && b.app === 'mapmaker' && Array.isArray(b.maps) && b.maps[0];
    if (!map || map.id !== id || typeof map.name !== 'string') return false;
    const name = `${map.name.replace(/[^\p{L}\p{N} ._()-]/gu, '').replace(/^\.+/, '').trim().slice(0, 60) || 'Map'} [${id}]`;
    const old = dirOf(id), dir = path.join(root, name);
    if (old && old !== name) fs.renameSync(path.join(root, old), dir);
    fs.mkdirSync(dir, { recursive: true });
    for (const [as, pic] of [['picture', b.pictures && b.pictures[id]], ['legend', b.pictures && b.pictures[`${id}~legend`]]]) {
      if (!pic || !TYPES.includes(pic.type) || typeof pic.data !== 'string') continue;
      for (const f of fs.readdirSync(dir)) if (f.startsWith(`${as}.`) && f !== `${as}.${pic.type}`) fs.rmSync(path.join(dir, f));
      write(path.join(dir, `${as}.${pic.type}`), Buffer.from(pic.data, 'base64'));
    }
    const file = path.join(dir, 'map.json');
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dir, 'map.previous.json'));
    write(file, JSON.stringify({ savedAt: Date.now(), folders: b.folders || [], map }, null, 1));
    return true;
  }

  const album = path.join(root, 'photos'), index = path.join(album, 'index.json');
  /** Name of a photo -> its file here. */
  const photos = () => { try { return JSON.parse(fs.readFileSync(index, 'utf8')); } catch { return {}; } };
  function keepPhoto(id, p) {
    if (!p || !TYPES.includes(p.type) || typeof p.data !== 'string' || !p.data) return false;
    const data = Buffer.from(p.data, 'base64'), hash = createHash('sha256').update(data).digest('hex').slice(0, 20), all = photos(), file = `${hash}.${p.type}`;
    fs.mkdirSync(album, { recursive: true });
    if (!fs.existsSync(path.join(album, file))) {
      write(path.join(album, file), data);
      // Only Apple's own programs open these everywhere: a JPEG beside it, for tools/check.
      if (/^hei[cf]$/.test(p.type) && process.platform === 'darwin') execFile('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', path.join(album, file), '--out', path.join(album, `${hash}.jpg`)], () => {});
    }
    write(index, JSON.stringify({ ...all, [id]: file }, null, 1));
    return true;
  }

  return (req, res, next) => {
    const url = (req.url || '').split('?')[0];
    const own = [ROUTE, PHOTOS].find((r) => url === r || url.startsWith(`${r}/`)), photo = own === PHOTOS;
    if (!own) return next();
    const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    // A tunnel makes this server public. Maps can show private places, so this answers only at a home-network address.
    // The own header keeps other web pages open on this computer from calling it: a browser asks first, and gets no.
    const forwarded = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded'].some((h) => req.headers[h]);
    if (forwarded || !LOCAL.test(req.headers.host || '') || req.headers['x-mapmaker'] !== '1') return send(403, { error: 'local only' });
    const id = url.slice(own.length + 1);
    if (id && !goodId(id)) return send(400, { error: 'bad id' });
    try {
      if (req.method === 'GET' && photo) return id ? send(405, { error: 'not supported' }) : send(200, Object.keys(photos()));
      if (req.method === 'GET') { const out = id ? load(id) : list(); return out ? send(200, out) : send(404, { error: 'not kept here' }); }
      if (req.method !== 'POST' || !id) return send(405, { error: 'not supported' });
    } catch (e) { return send(500, { error: String(e.message) }); }
    const parts = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size <= LIMIT) parts.push(d); });
    req.on('end', () => {
      if (size > LIMIT) return send(413, { error: 'too large' });
      try { return (photo ? keepPhoto : keep)(id, JSON.parse(Buffer.concat(parts).toString('utf8'))) ? send(200, { ok: true }) : send(400, { error: photo ? 'not a photo' : 'not a map' }); }
      catch (e) { return send(500, { error: String(e.message) }); }
    });
  };
};
