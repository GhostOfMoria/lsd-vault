// Where files live, how they are streamed, and WAV tools that work without ffmpeg.
//
// Library layout (human-readable, sorted by recording date like the old Drive folder):
//   <library>/2026/2026-11-03/<original file names>
//   <library>/.vault/db.json          records
//   <library>/.vault/derived/<id>/    listening copies, waveforms, posters, previews
//   <library>/.vault/trash/           deleted items (files kept until someone empties it)
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { mimeFor } from './util.js';

export function libraryPaths(root) {
  const vault = path.join(root, '.vault');
  return {
    root,
    vault,
    incoming: path.join(vault, 'incoming'),
    derived: path.join(vault, 'derived'),
    trash: path.join(vault, 'trash'),
    brand: path.join(vault, 'brand'),
    backups: path.join(vault, 'backups')
  };
}

// Stored paths are relative to the library and use "/" so the library can move between computers.
export const relPath = (root, abs) => path.relative(root, abs).split(path.sep).join('/');
export function absPath(root, rel) {
  const base = path.resolve(root);
  const p = path.resolve(base, ...String(rel).split('/'));
  if (!p.startsWith(base + path.sep)) throw new Error('Path is outside the library');
  return p;
}

export const dateFolder = (root, ymd) => path.join(root, ymd.slice(0, 4), ymd);

export async function uniquePath(dir, name) {
  await fsp.mkdir(dir, { recursive: true });
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = path.join(dir, name);
  for (let i = 2; fs.existsSync(candidate); i++) candidate = path.join(dir, `${stem} (${i})${ext}`);
  return candidate;
}

export async function moveFile(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fsp.rename(src, dest);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    await fsp.copyFile(src, dest);
    await fsp.unlink(src);
  }
}

// Sends a file with support for seeking (HTTP Range requests).
export async function streamFile(req, res, file, { downloadName = null, cache = 'private, max-age=0' } = {}) {
  let st;
  try { st = await fsp.stat(file); } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('File not found');
  }
  const size = st.size;
  const headers = {
    'Content-Type': mimeFor(file),
    'Accept-Ranges': 'bytes',
    'Cache-Control': cache,
    'Last-Modified': st.mtime.toUTCString()
  };
  if (downloadName) {
    const ascii = downloadName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    headers['Content-Disposition'] = `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`;
  }
  let start = 0, end = size - 1, status = 200;
  const range = req.headers.range;
  if (range && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!m || (!m[1] && !m[2])) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    if (m[1] === '') start = Math.max(0, size - Number(m[2]));
    else { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), size - 1); }
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = size ? end - start + 1 : 0;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) return res.end();
  try { await pipeline(fs.createReadStream(file, { start, end }), res); } catch { /* listener went away */ }
}

// ---------- WAV (what the audio interface exports) ----------

export async function readWavInfo(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const st = await fh.stat();
    const head = Buffer.alloc(12);
    await fh.read(head, 0, 12, 0);
    if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') return null;
    let pos = 12, fmt = null;
    const hdr = Buffer.alloc(8);
    while (pos + 8 <= st.size) {
      await fh.read(hdr, 0, 8, pos);
      const id = hdr.toString('ascii', 0, 4);
      const len = hdr.readUInt32LE(4);
      if (id === 'fmt ') {
        const b = Buffer.alloc(Math.min(len, 40));
        await fh.read(b, 0, b.length, pos + 8);
        let format = b.readUInt16LE(0);
        if (format === 0xfffe && b.length >= 26) format = b.readUInt16LE(24);
        fmt = { format, channels: b.readUInt16LE(2), sampleRate: b.readUInt32LE(4), blockAlign: b.readUInt16LE(12), bits: b.readUInt16LE(14) };
      } else if (id === 'data') {
        if (!fmt || !fmt.blockAlign || !fmt.sampleRate) return null;
        const dataLength = Math.min(len, st.size - pos - 8);
        const supported = (fmt.format === 1 && [8, 16, 24, 32].includes(fmt.bits)) || (fmt.format === 3 && fmt.bits === 32);
        const frames = Math.floor(dataLength / fmt.blockAlign);
        return { ...fmt, dataOffset: pos + 8, dataLength, frames, duration: frames / fmt.sampleRate, supported };
      }
      pos += 8 + len + (len % 2);
    }
    return null;
  } finally {
    await fh.close();
  }
}

function sampleAt(buf, off, bits, format) {
  if (format === 3) return buf.readFloatLE(off);
  switch (bits) {
    case 8: return (buf[off] - 128) / 128;
    case 16: return buf.readInt16LE(off) / 32768;
    case 24: return buf.readIntLE(off, 3) / 8388608;
    default: return buf.readInt32LE(off) / 2147483648;
  }
}

// Waveform: 200 bars, each 0-255, stored as base64 (about 270 characters per item).
export function encodePeaks(values) {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  const bytes = Buffer.alloc(values.length);
  for (let i = 0; i < values.length; i++) bytes[i] = max > 0 ? Math.round(Math.pow(values[i] / max, 0.8) * 255) : 0;
  return bytes.toString('base64');
}

// The detailed waveform: WAVE_POINTS loudest-sample values, then as many average-loudness (RMS)
// values, each 0-255. Kept in <library>/.vault/derived/<id>/wave.bin, not in db.json, and loaded
// only by screens that draw a big waveform. item.peaks (200 values) stays for everything else.
export const WAVE_POINTS = 2000;
export function encodeWave(peak, rms) {
  let max = 0;
  for (const v of peak) if (v > max) max = v;
  const n = peak.length, out = Buffer.alloc(n * 2);
  const k = v => (max > 0 ? Math.min(255, Math.round(Math.pow(v / max, 0.8) * 255)) : 0);
  for (let i = 0; i < n; i++) { out[i] = k(peak[i]); out[n + i] = k(rms[i]); }
  return out;
}
// The 200-value summary (item.peaks) from the detailed peaks.
export function summarizePeaks(peak, buckets = 200) {
  const out = new Float32Array(buckets);
  for (let b = 0; b < buckets; b++) {
    const a = Math.floor((b * peak.length) / buckets), z = Math.max(a + 1, Math.floor(((b + 1) * peak.length) / buckets));
    let m = 0;
    for (let i = a; i < z && i < peak.length; i++) if (peak[i] > m) m = peak[i];
    out[b] = m;
  }
  return encodePeaks(out);
}

// Reads small windows spread across the file instead of the whole thing,
// so a two-hour, 2 GB jam takes a few seconds. Returns { peak, rms }, WAVE_POINTS values each.
export async function wavPeaks(file, info, buckets = WAVE_POINTS) {
  if (!info?.supported || !info.frames) return null;
  const { frames, blockAlign, bits, format, channels, dataOffset } = info;
  const bps = bits / 8;
  const chs = Math.min(channels, 2);
  const perBucket = frames / buckets;
  const W = 4;
  const winFrames = Math.max(1, Math.min(1024, Math.floor(perBucket / W) || 1));
  const buf = Buffer.alloc(winFrames * blockAlign);
  const peak = new Float32Array(buckets), rms = new Float32Array(buckets);
  const fh = await fsp.open(file, 'r');
  try {
    for (let b = 0; b < buckets; b++) {
      let p = 0, sq = 0, count = 0;
      for (let w = 0; w < W; w++) {
        const center = b * perBucket + ((w + 0.5) * perBucket) / W;
        const startFrame = Math.max(0, Math.min(frames - winFrames, Math.floor(center - winFrames / 2)));
        const { bytesRead } = await fh.read(buf, 0, buf.length, dataOffset + startFrame * blockAlign);
        const n = Math.floor(bytesRead / blockAlign);
        for (let i = 0; i < n; i++) {
          for (let c = 0; c < chs; c++) {
            const v = Math.abs(sampleAt(buf, i * blockAlign + c * bps, bits, format));
            if (v > p) p = v;
            sq += v * v;
            count++;
          }
        }
      }
      peak[b] = p;
      rms[b] = count ? Math.sqrt(sq / count) : 0;
    }
  } finally {
    await fh.close();
  }
  return { peak, rms };
}

// Copies a time range of a WAV into a new WAV, no re-encoding.
export async function wavCut(src, info, startSec, endSec, dest) {
  const startF = Math.max(0, Math.floor(startSec * info.sampleRate));
  const endF = Math.min(info.frames, Math.ceil(endSec * info.sampleRate));
  if (endF <= startF) throw new Error('That clip would be empty.');
  const len = (endF - startF) * info.blockAlign;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + len, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(info.format, 20);
  h.writeUInt16LE(info.channels, 22);
  h.writeUInt32LE(info.sampleRate, 24);
  h.writeUInt32LE(info.sampleRate * info.blockAlign, 28);
  h.writeUInt16LE(info.blockAlign, 32);
  h.writeUInt16LE(info.bits, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(len, 40);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const from = info.dataOffset + startF * info.blockAlign;
  const ws = fs.createWriteStream(dest);
  ws.write(h);
  await pipeline(fs.createReadStream(src, { start: from, end: from + len - 1 }), ws);
}
