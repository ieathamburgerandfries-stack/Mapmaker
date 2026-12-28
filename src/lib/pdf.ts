import { unzlibSync, zlibSync } from 'fflate';

import { Backup, parseBackup } from './backup';
import { pxToGeo } from './georef';
import { refOf } from './levels';
import type { Raster } from './raster';
import type { MapDoc } from './types';

/**
 * Maps as PDF. Each map is one page: the picture pixel for pixel (compressed without loss, so white stays white), and
 * under it the name, a scale bar, a north arrow and the credits. The file also carries everything Mapmaker knows about
 * the maps, so opening it in Mapmaker again gives them back with their pins and paths; and where a map lies in the
 * world, in the standard way for geographic PDFs, for other map software.
 */
export type Page = { map: MapDoc; raster: Raster };

const bytes = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const utf8 = (s: string) => bytes(unescape(encodeURIComponent(s)));
const fromUtf8 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return decodeURIComponent(escape(s)); };
/** Text in the document's properties: any script. */
const wide = (s: string) => { let h = 'FEFF'; for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0'); return `<${h}>`; };
/** Text on the page: the built-in font has Latin letters only. */
const plain = (s: string) => `(${Array.from(s.replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-'), (c) => (c.charCodeAt(0) < 256 && c >= ' ' ? c : '')).join('').trim().replace(/[\\()]/g, '\\$&')})`;
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** Rows as PNG does it: each as its difference from the row above, which leaves long runs of zeros to squeeze. */
function packPicture(r: Raster): Uint8Array {
  const row = r.w * 3 + 1, out = new Uint8Array(row * r.h);
  let above = new Uint8Array(r.w * 3), line = new Uint8Array(r.w * 3);
  for (let y = 0; y < r.h; y++) {
    for (let x = 0, i = y * r.w * 4, k = 0; x < r.w; x++, i += 4, k += 3) {
      // What a JPEG on the way here left a shade off white is white.
      const a = r.data[i], b = r.data[i + 1], c = r.data[i + 2], white = a > 246 && b > 246 && c > 246;
      line[k] = white ? 255 : a; line[k + 1] = white ? 255 : b; line[k + 2] = white ? 255 : c;
    }
    const at = y * row;
    out[at] = 2;
    for (let k = 0; k < line.length; k++) out[at + 1 + k] = line[k] - above[k];
    [above, line] = [line, above];
  }
  return zlibSync(out, { level: 6 });
}

function unpackPicture(data: Uint8Array, w: number, h: number): Raster {
  const raw = unzlibSync(data), row = w * 3 + 1, out = new Uint8ClampedArray(w * h * 4);
  if (raw.length < row * h) throw new Error('The picture in this PDF is incomplete.');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, k = y * row + 1 + x * 3;
    for (let c = 0; c < 3; c++) out[i + c] = (raw[k + c] + (y ? out[i - w * 4 + c] : 0)) & 255;
    out[i + 3] = 255;
  }
  return { w, h, data: out };
}

/** A round length for a scale bar of at most `max` metres. */
export function barLength(max: number): number {
  const p = 10 ** Math.floor(Math.log10(max));
  return max >= 5 * p ? 5 * p : max >= 2 * p ? 2 * p : p;
}

const LONG = 842, FOOT = 46; // points: the long side of A4, and the strip under the map

export function writePdf(pages: Page[], all: MapDoc[], backup: Omit<Backup, 'pictures'>, credit: (m: MapDoc) => string, title = pages.map((p) => p.map.name).join(', ')): Uint8Array {
  const parts: Uint8Array[] = [], offsets: number[] = [];
  let at = 0;
  const put = (b: Uint8Array | string) => { const v = typeof b === 'string' ? bytes(b) : b; parts.push(v); at += v.length; };
  const object = (id: number, dict: string, stream?: Uint8Array) => {
    offsets[id] = at;
    put(`${id} 0 obj\n${stream ? dict.replace(/>>$/, `/Length ${stream.length} >>`) : dict}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  put('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  // 1 catalogue, 2 page tree, 3 font, 4 bold font, 5 info, 6 data file, 7 its description; then three per page.
  const id = (i: number, k: number) => 8 + i * 3 + k;
  object(1, `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(mapmaker.json) 7 0 R] >> >> /AF [7 0 R] /ViewerPreferences << /DisplayDocTitle true >> >>`);
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_p, i) => `${id(i, 0)} 0 R`).join(' ')}] >>`);
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  object(5, `<< /Title ${wide(title.slice(0, 200))} /Creator (Mapmaker) /Producer (Mapmaker) >>`);
  object(6, '<< /Type /EmbeddedFile /MapmakerData true /Subtype /application#2Fjson /Filter /FlateDecode >>', zlibSync(utf8(JSON.stringify(backup))));
  object(7, '<< /Type /Filespec /F (mapmaker.json) /UF (mapmaker.json) /AFRelationship /Data /Desc (Pins and paths, for opening this file in Mapmaker) /EF << /F 6 0 R >> >>');
  pages.forEach(({ map, raster: r }, i) => {
    const k = LONG / Math.max(r.w, r.h), w = r.w * k, h = r.h * k, ref = refOf(map, all);
    let foot = `BT /F2 12 Tf 12 28 Td ${plain(map.name)} Tj ET\nBT /F1 7 Tf 0.35 g 12 12 Td ${plain(credit(map))} Tj ET\n`;
    let geo = '';
    if (ref) {
      const perPoint = (ref.metersPerPx * map.width) / r.w / k, bar = barLength(perPoint * Math.min(150, w * 0.3)), len = bar / perPoint, x = w - 12 - len;
      foot += `0 g 1.2 w ${n2(x)} 20 m ${n2(x)} 16 l ${n2(x + len)} 16 l ${n2(x + len)} 20 l S\nBT /F1 8 Tf ${n2(x)} 24 Td ${plain(bar >= 1000 ? `${bar / 1000} km` : `${bar} m`)} Tj ET\n`;
      // North, as it lies on the picture (its y runs down, the page's up).
      const a = pxToGeo(ref, { x: map.width / 2, y: map.height / 2 }), up = { lat: a.lat + 1e-4, lng: a.lng };
      const px = (g: typeof a) => { const e = (g.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180) * 111195, s = -(g.lat - a.lat) * 111195; return { x: ref.a * e + ref.b * s, y: ref.c * e + ref.d * s }; };
      const v = px(up), L = Math.hypot(v.x, v.y) || 1, ux = v.x / L, uy = -v.y / L, cx = x - 30, cy = 20;
      const P = (f: number, s: number) => `${n2(cx + ux * f - uy * s)} ${n2(cy + uy * f + ux * s)}`;
      foot += `0 g ${P(11, 0)} m ${P(-8, 5)} l ${P(-4, 0)} l ${P(-8, -5)} l f\nBT /F2 7 Tf ${n2(cx - 2.5 + ux * 16)} ${n2(cy - 2.5 + uy * 16)} Td (N) Tj ET\n`;
      const c = [[0, 1], [0, 0], [1, 0], [1, 1]].map(([X, Y]) => pxToGeo(ref, { x: X * map.width, y: Y * map.height }));
      geo = ` /VP [<< /Type /Viewport /Name (Map) /BBox [0 ${FOOT} ${n2(w)} ${n2(h + FOOT)}] /Measure << /Type /Measure /Subtype /GEO /Bounds [0 0 0 1 1 1 1 0] /LPTS [0 0 0 1 1 1 1 0] /GPTS [${c.map((g) => `${g.lat.toFixed(8)} ${g.lng.toFixed(8)}`).join(' ')}] /GCS << /Type /GEOGCS /EPSG 4326 /WKT (GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]) >> /PDU [/M /SQM /DEG] >> >>]`;
    }
    object(id(i, 0), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(w)} ${n2(h + FOOT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Map ${id(i, 2)} 0 R >> >> /Contents ${id(i, 1)} 0 R${geo} >>`);
    object(id(i, 1), '<< >>', bytes(`q ${n2(w)} 0 0 ${n2(h)} 0 ${FOOT} cm /Map Do Q\n${foot}`));
    object(id(i, 2), `<< /Type /XObject /Subtype /Image /MapmakerPicture (${map.id}) /Width ${r.w} /Height ${r.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate true /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${r.w} >> >>`, packPicture(r));
  });
  const start = at, count = 8 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(at);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Where `text` next occurs. */
function find(b: Uint8Array, text: string, from = 0): number {
  const t = bytes(text), first = t[0];
  outer: for (let i = b.indexOf(first, from); i >= 0 && i <= b.length - t.length; i = b.indexOf(first, i + 1)) { for (let k = 1; k < t.length; k++) if (b[i + k] !== t[k]) continue outer; return i; }
  return -1;
}
/** The stream of the object whose dictionary holds `mark`, with that dictionary. */
function streamWith(b: Uint8Array, mark: string, from = 0): { dict: string; data: Uint8Array; end: number } | null {
  const i = find(b, mark, from);
  if (i < 0) return null;
  let s = i;
  while (s > 0 && !(b[s] === 111 && b[s + 1] === 98 && b[s + 2] === 106)) s--; // back to "obj"
  const e = find(b, 'stream\n', i);
  if (e < 0) return null;
  const dict = String.fromCharCode(...b.subarray(s, e)), len = Number(/\/Length (\d+)/.exec(dict)?.[1]);
  return len > 0 ? { dict, data: b.subarray(e + 7, e + 7 + len), end: e + 7 + len } : null;
}

export const looksLikePdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

/** The maps in a PDF made by Mapmaker, and their pictures. Throws, in plain words, if it is another kind of PDF. */
export function readPdf(b: Uint8Array): { backup: Backup; pictures: Map<string, Raster> } {
  const info = looksLikePdf(b) ? streamWith(b, '/MapmakerData true') : null;
  if (!info) throw new Error('This PDF was not made by Mapmaker, or another app has re-saved it. To use it as a new map, take a screenshot of the page and add that.');
  const backup = parseBackup(fromUtf8(unzlibSync(info.data))), pictures = new Map<string, Raster>();
  for (let from = 0; ;) {
    const p = streamWith(b, '/MapmakerPicture (', from);
    if (!p) break;
    const num = (k: string) => Number(new RegExp(`/${k} (\\d+)`).exec(p.dict)?.[1]);
    pictures.set(/\/MapmakerPicture \(([\w-]+)\)/.exec(p.dict)?.[1] ?? '', unpackPicture(p.data, num('Width'), num('Height')));
    from = p.end;
  }
  return { backup, pictures };
}
