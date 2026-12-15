// Small helpers shared by the server modules.
import crypto from 'node:crypto';
import path from 'node:path';

export const newId = (bytes = 9) => crypto.randomBytes(bytes).toString('base64url');

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

export async function readJSON(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail(413, 'That request is too large.');
    chunks.push(c);
  }
  if (!size) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    fail(400, 'The request could not be read.');
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* skip bad cookie */ }
  }
  return out;
}

export function decodeHeader(v) {
  if (typeof v !== 'string') return '';
  try { return decodeURIComponent(v); } catch { return ''; }
}

const AUDIO = {
  '.wav': 'audio/wav', '.wave': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff'
};
const VIDEO = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo'
};
const OTHER = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2'
};

export const extOf = f => path.extname(String(f)).toLowerCase();
export const kindFor = f => (AUDIO[extOf(f)] ? 'audio' : VIDEO[extOf(f)] ? 'video' : null);
export const mimeFor = f => { const e = extOf(f); return AUDIO[e] || VIDEO[e] || OTHER[e] || 'application/octet-stream'; };

// A file name that is safe on Windows, macOS and Linux.
export function safeName(name) {
  let base = path.basename(String(name).replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  const ext = extOf(base);
  let stem = ext ? base.slice(0, -ext.length) : base;
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) stem = '_' + stem;
  stem = stem.slice(0, 120).trim() || 'untitled';
  return stem + ext;
}

const pad = n => String(n).padStart(2, '0');
export const localDate = (ms = Date.now()) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function realDate(y, m, d) {
  if (y < 1950 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
export const isISODate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !!realDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Reads a recording date from a file or folder name such as
// "2026-11-03", "20261103", "11-03-2026", "11.3.26" or "Nov 3 2026".
// Looks at the file name first, then each folder above it.
export function guessDate(relPath) {
  const segs = String(relPath).split(/[\\/]/).filter(Boolean).reverse();
  for (const seg of segs) {
    let m = seg.match(/(?<!\d)((?:19|20)\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?!\d)/);
    if (m) { const d = realDate(+m[1], +m[2], +m[3]); if (d) return d; }
    m = seg.match(/(?<!\d)(0?[1-9]|1[0-2])[-_.](0?[1-9]|[12]\d|3[01])[-_.]((?:19|20)\d{2}|\d{2})(?!\d)/);
    if (m) {
      const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      const d = realDate(y, +m[1], +m[2]);
      if (d) return d;
    }
    m = seg.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s_-]*(\d{1,2})(?:st|nd|rd|th)?,?[\s_-]+((?:19|20)\d{2})(?!\d)/i);
    if (m) { const d = realDate(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]); if (d) return d; }
  }
  return null;
}

// "2026-11-03 Studio jam_take2.wav" -> "Studio jam take2"
export function titleFromName(name) {
  let t = path.basename(name, path.extname(name)).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const stripped = t.replace(/^((?:19|20)\d{2}[-_. ]?\d{2}[-_. ]?\d{2}|\d{1,2}[-_.]\d{1,2}[-_.]\d{2,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(?:19|20)\d{2})[\s\-–.]*/i, '').trim();
  if (stripped) t = stripped;
  return (t || 'Untitled').slice(0, 200);
}

export function clockStamp(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h${pad(m)}m${pad(s)}s` : `${m}m${pad(s)}s`;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
