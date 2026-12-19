// Turns photos a browser can't open (iPhone HEIC/HEIF, and anything else the browser gave up on)
// into JPEGs on the studio PC, with the ffmpeg the Vault already uses for recordings.
//
// iPhones save a photo as a grid of 512-pixel tiles; ffmpeg 7.1 and later put the grid back together.
// They also save portrait photos sideways, with a note (an "irot" box) saying how to turn them.
// ffmpeg turns them itself (9.1 does, even with -noautorotate). As a safety net the Vault reads the note
// too: if a photo should end up on its side and ffmpeg left it as stored, the Vault turns it.
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';

const VIEW = 2048, THUMB = 640;   // longest side of the copies, as the browser makes them

// ---------- reading HEIF files (HEIC and AVIF use the same boxes) ----------
function boxes(buf, start, end) {
  const out = [];
  for (let o = start; o + 8 <= end;) {
    let size = buf.readUInt32BE(o), hdr = 8;
    const type = buf.toString('latin1', o + 4, o + 8);
    if (size === 1) { if (o + 16 > end) break; size = Number(buf.readBigUInt64BE(o + 8)); hdr = 16; }
    else if (size === 0) size = end - o;
    if (size < hdr || o + size > end) break;
    out.push({ type, body: o + hdr, end: o + size });
    o += size;
  }
  return out;
}
const child = (list, type) => list.find(b => b.type === type);

// The main picture's stored size (ispe) and how it should be turned, as ffmpeg filters in the order
// the file lists them. irot: turn anticlockwise by angle x 90 degrees. imir: flip (axis 0 = left-right).
// `sideways` is true when the turning swaps width and height.
export function heifInfo(buf) {
  const none = { turn: [], sideways: false, w: 0, h: 0 };
  try {
    const meta = child(boxes(buf, 0, buf.length), 'meta');
    if (!meta) return none;
    const inMeta = boxes(buf, meta.body + 4, meta.end);   // meta is a "full box": 4 bytes of version and flags
    const pitm = child(inMeta, 'pitm'), iprp = child(inMeta, 'iprp');
    if (!pitm || !iprp) return none;
    const primary = buf[pitm.body] === 0 ? buf.readUInt16BE(pitm.body + 4) : buf.readUInt32BE(pitm.body + 4);
    const inIprp = boxes(buf, iprp.body, iprp.end);
    const ipco = child(inIprp, 'ipco'), ipma = child(inIprp, 'ipma');
    if (!ipco || !ipma) return none;
    const props = boxes(buf, ipco.body, ipco.end);
    const version = buf[ipma.body], flags = buf.readUIntBE(ipma.body + 1, 3);
    let o = ipma.body + 4;
    const count = buf.readUInt32BE(o); o += 4;
    for (let i = 0; i < count && o < ipma.end; i++) {
      const id = version < 1 ? buf.readUInt16BE(o) : buf.readUInt32BE(o);
      o += version < 1 ? 2 : 4;
      const n = buf[o++];
      const idx = [];
      for (let k = 0; k < n; k++) {
        if (flags & 1) { idx.push(buf.readUInt16BE(o) & 0x7fff); o += 2; } else { idx.push(buf[o] & 0x7f); o += 1; }
      }
      if (id !== primary) continue;
      const out = { ...none, turn: [] };
      for (const x of idx) {
        const p = props[x - 1];
        if (p?.type === 'ispe') { out.w = buf.readUInt32BE(p.body + 4); out.h = buf.readUInt32BE(p.body + 8); }
        else if (p?.type === 'irot') {
          const a = buf[p.body] & 3;
          if (a) out.turn.push(['', 'transpose=cclock', 'hflip,vflip', 'transpose=clock'][a]);
          if (a & 1) out.sideways = !out.sideways;
        } else if (p?.type === 'imir') out.turn.push(buf[p.body] & 1 ? 'vflip' : 'hflip');
      }
      return out;
    }
  } catch { /* not a HEIF file we understand: no turning */ }
  return none;
}

// The day a photo was taken, from its EXIF data (in a JPEG, HEIC or AVIF). Null if it isn't there.
export function exifDate(buf) {
  try {
    for (let at = buf.indexOf('Exif\0\0', 0, 'latin1'); at >= 0; at = buf.indexOf('Exif\0\0', at + 6, 'latin1')) {
      const t = at + 6, mark = buf.toString('latin1', t, t + 2);
      if (mark !== 'II' && mark !== 'MM') continue;
      const le = mark === 'II';
      const u16 = p => (le ? buf.readUInt16LE(p) : buf.readUInt16BE(p));
      const u32 = p => (le ? buf.readUInt32LE(p) : buf.readUInt32BE(p));
      const find = (dir, tag) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12; return -1; };
      const str = e => { const n = u32(e + 4), p = n > 4 ? t + u32(e + 8) : e + 8; return buf.toString('latin1', p, p + Math.min(n, 32)); };
      const ifd0 = t + u32(t + 4);
      let s = '';
      const sub = find(ifd0, 0x8769);
      if (sub >= 0) { const e = find(t + u32(sub + 8), 0x9003); if (e >= 0) s = str(e); } // when it was taken
      if (!s) { const e = find(ifd0, 0x0132); if (e >= 0) s = str(e); }                // when it was last changed
      const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s);
      if (m && m[1] >= '1990' && m[2] >= '01' && m[2] <= '12') return `${m[1]}-${m[2]}-${m[3]}`;
    }
  } catch { /* unreadable */ }
  return null;
}

// A JPEG's width and height, from its frame header.
export function jpegSize(buf) {
  for (let o = 2; o + 9 < buf.length;) {
    if (buf[o] !== 0xff) { o++; continue; }
    const m = buf[o + 1];
    if (m === 0xff) { o++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
    const len = buf.readUInt16BE(o + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: buf.readUInt16BE(o + 7), h: buf.readUInt16BE(o + 5) };
    o += 2 + len;
  }
  return null;
}

// True when this ffmpeg can rebuild iPhone tile grids (7.1 or later). Builds without a plain version
// number (made from the latest code) are taken as new enough.
export function ffmpegCanHeic(versionLine) {
  const m = /ffmpeg version n?(\d+)\.(\d+)/.exec(String(versionLine || ''));
  return !m || Number(m[1]) > 7 || (Number(m[1]) === 7 && Number(m[2]) >= 1);
}

function run(cmd, args, ms = 120e3) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { windowsHide: true });
    let err = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error('ffmpeg took too long')); }, ms);
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.on('close', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(err.trim().split(/\r?\n/).pop() || `ffmpeg stopped with code ${code}`)); });
  });
}

// One photo at a time, so a big batch doesn't swamp the studio PC.
let chain = Promise.resolve();
function oneAtATime(fn) {
  const job = chain.then(fn);
  chain = job.catch(() => {});
  return job;
}

// Makes full.jpg (full size), view.jpg and thumb.jpg in `folder` from `src`. Resolves to { w, h }.
export function convertPhoto(ffmpeg, src, folder, buf) {
  return oneAtATime(async () => {
    const info = heifInfo(buf);
    const full = path.join(folder, 'full.jpg');
    await run(ffmpeg, ['-i', src, '-frames:v', '1', '-q:v', '2', full]);
    let size = jpegSize(await fsp.readFile(full));
    if (!size) throw new Error('ffmpeg made an unreadable JPEG');
    // A portrait iPhone photo that came out the way it was stored: this ffmpeg didn't turn it, so turn it here.
    if (info.sideways && info.w && size.w === info.w && size.h === info.h) {
      await run(ffmpeg, ['-noautorotate', '-i', src, '-vf', info.turn.join(','), '-frames:v', '1', '-q:v', '2', full]);
      size = jpegSize(await fsp.readFile(full));
      if (!size) throw new Error('ffmpeg made an unreadable JPEG');
    }
    const fit = max => { const s = Math.min(1, max / Math.max(size.w, size.h)); return `scale=${Math.max(1, Math.round(size.w * s))}:${Math.max(1, Math.round(size.h * s))}:flags=lanczos`; };
    await run(ffmpeg, ['-i', full, '-vf', fit(VIEW), '-q:v', '3', path.join(folder, 'view.jpg')]);
    await run(ffmpeg, ['-i', full, '-vf', fit(THUMB), '-q:v', '4', path.join(folder, 'thumb.jpg')]);
    return size;
  });
}
