// Shared helpers for the Vault screens: safe HTML, formatting, icons, toasts, dialogs, waveforms.
import { isStarred } from './store.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(String(s));
const part = v => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
// Every ${value} is escaped unless it came from html`` or raw().
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const pad = n => String(n).padStart(2, '0');
export function fmtTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '–:––';
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
export function fmtLength(sec) {
  if (!sec) return '';
  const m = Math.round(sec / 60);
  if (sec < 60) return `${Math.round(sec)} sec`;
  return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`;
}
export function parseTime(str) {
  const s = String(str).trim();
  if (!s) return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
export const fmtDate = (ymd, opts = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) =>
  ymd ? new Date(ymd + 'T12:00:00').toLocaleDateString(undefined, opts) : '';
export function fmtBytes(n) {
  if (!n && n !== 0) return '';
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
}
export function timeAgo(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  if (s < 86400 * 2) return 'yesterday';
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} days ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
export const initials = name => String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

export const ACCESS = {
  off: { label: 'Band only', cls: '', icon: 'lock' },
  free: { label: 'Free on fan app', cls: 'free', icon: 'globe' },
  members: { label: 'Members', cls: 'members', icon: 'star' },
  sale: { label: 'For sale', cls: 'sale', icon: 'tag' }
};
export const CATEGORIES = { jam: 'Jam', song: 'Song', clip: 'Clip', rehearsal: 'Rehearsal', live: 'Live show', other: 'Other' };
export const PLATFORMS = {
  youtube: { label: 'YouTube', short: 'YT', open: 'https://studio.youtube.com/', tip: 'Full videos, or Shorts if vertical and short.' },
  tiktok: { label: 'TikTok', short: 'TT', open: 'https://www.tiktok.com/tiktokstudio/upload', tip: 'Vertical clips work best.' },
  instagram: { label: 'Instagram', short: 'IG', open: 'https://www.instagram.com/', tip: 'Reels: vertical clips. Captions aren’t clickable, so mention the link in bio.' },
  facebook: { label: 'Facebook', short: 'FB', open: 'https://www.facebook.com/', tip: 'Post to the band page.' }
};
export const accessPill = a => { const x = ACCESS[a] || ACCESS.off; return html`<span class="pill ${x.cls}">${icon(x.icon, 13)}${x.label}</span>`; };

const P = {
  library: '<path d="M4 5h16M4 12h16M4 19h10"/>',
  upload: '<path d="M12 16V4m0 0-5 5m5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15.5" cy="7.5" r="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  back15: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><text x="12" y="15.5" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">15</text>',
  fwd15: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><text x="12" y="15.5" font-size="7.5" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">15</text>',
  next: '<path d="M5 4.5v15l11-7.5z" fill="currentColor" stroke="none"/><path d="M19 5v14"/>',
  volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  download: '<path d="M12 4v12m0 0-5-5m5 5 5-5"/><path d="M4 20h16"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.1 8.1 20 20M8.1 15.9 20 4"/>',
  pin: '<path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h0"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4.3L3 9"/><path d="M3 4v5h5"/><path d="M4 13a8 8 0 0 0 14.7 4.3L21 15"/><path d="M21 20v-5h-5"/>',
  logout: '<path d="M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  hifi: '<path d="M2 12h2l2-6 3 12 3-15 3 15 3-9 2 3h2"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.4 3-5.3 6-5.3s5.4 1.9 6 5.3"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.3c2.4.2 4 1.8 4.5 4.7"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1"/>',
  tasks: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="m3.5 6.5 1.5 1.5 2.5-3M3.5 12l1.5 1.5 2.5-3M3.5 17.5 5 19l2.5-3"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  note: '<path d="M5 4h14v10.5L13.5 20H5z"/><path d="M13.5 20v-5.5H19"/><path d="M8.5 9h7M8.5 12.5h3.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'
};
export const icon = (name, size = 18) =>
  raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`);

// A drawn folder (back, a sheet of paper, front). Its color comes from CSS --c; it opens a little
// when the folder around it has the class "open".
export const folderArt = (size = 36) =>
  raw(`<svg class="fart" width="${size}" height="${Math.round(size * 0.8)}" viewBox="0 0 40 32" aria-hidden="true"><path class="fart-back" d="M3 5.5A2.5 2.5 0 0 1 5.5 3h9.2c.7 0 1.3.3 1.8.8L19 6.5h15.5A2.5 2.5 0 0 1 37 9v18.5a2.5 2.5 0 0 1-2.5 2.5h-29A2.5 2.5 0 0 1 3 27.5z"/><rect class="fart-paper" x="7.5" y="8" width="25" height="15" rx="1.5"/><path class="fart-front" d="M3 13.5A2.5 2.5 0 0 1 5.5 11h29a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5h-29A2.5 2.5 0 0 1 3 27.5z"/></svg>`);

// One of 8 colors (CSS [data-c]) for a session or folder. Sessions on neighbouring days, or a week apart, never match.
export const dayColor = ymd => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5) * 3 % 8;
export const idColor = id => [...String(id)].reduce((n, c) => n + c.charCodeAt(0), 0) % 8;

// The star next to a recording. Each band member has their own stars; they collect on Home.
// app.js handles every click on [data-star] and keeps all the stars on screen in step.
export const starBtn = (id, size = 17) => {
  const on = isStarred(id);
  return html`<button type="button" class="star-btn ${on ? 'on' : ''}" data-star="${id}" aria-pressed="${on}" aria-label="Star" title="${on ? 'Starred: on your Home' : 'Star it: it shows on your Home'}">${icon('star', size)}</button>`;
};

// Share with a band member. app.js handles every click on [data-share] (share.js).
export const shareBtn = (id, size = 16) => html`<button type="button" class="star-btn share-btn" data-share="${id}" aria-label="Share with a band member" title="Share with a band member">${icon('share', size)}</button>`;

export function toast(msg, kind = 'ok') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind === 'err' ? 'err' : ''}`;
  el.innerHTML = html`${icon(kind === 'err' ? 'info' : 'check', 16)}<span>${msg}</span>`.s;
  box.append(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 3000);
}

export function confirmDialog({ title, body, ok = 'OK', danger = false }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.innerHTML = html`<h2>${title}</h2><p>${body}</p><div class="acts"><button class="btn ghost" value="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" value="yes">${ok}</button></div>`.s;
    document.body.append(d);
    d.addEventListener('click', e => { const v = e.target.closest('button')?.value; if (v) d.close(v); });
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
    d.showModal();
    d.querySelector('[value="no"]').focus();
  });
}

export function promptDialog({ title, body, label, value = '', placeholder = '', ok = 'Save' }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.innerHTML = html`<form method="dialog"><h2>${title}</h2><p>${body}</p><div class="field" style="margin-top:14px"><label for="pd-in">${label}</label><input id="pd-in" type="text" value="${value}" placeholder="${placeholder}"></div><div class="acts"><button class="btn ghost" value="no" type="button">Cancel</button><button class="btn primary" value="yes">${ok}</button></div></form>`.s;
    document.body.append(d);
    const input = d.querySelector('input');
    d.querySelector('[value="no"]').addEventListener('click', () => d.close('no'));
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes' ? input.value : null); d.remove(); });
    d.showModal();
    input.focus();
  });
}

export function decodePeaks(b64) {
  if (!b64) return null;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Draws a mirrored bar waveform. `progress` 0..1 colors the played part.
export function drawWave(canvas, peaks, { progress = 0, color = '#3a3645', played = '#d4ff4a', previewEnd = null } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const data = peaks || new Uint8Array(200).fill(18);
  const gap = 2;
  const n = Math.max(20, Math.min(data.length, Math.floor(w / 4)));
  const bw = (w - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor((i * data.length) / n), z = Math.max(a + 1, Math.floor(((i + 1) * data.length) / n));
    let v = 0;
    for (let j = a; j < z; j++) v = Math.max(v, data[j]);
    const bh = Math.max(2, (v / 255) * (h - 4));
    const x = i * (bw + gap);
    const frac = (i + 0.5) / n;
    ctx.fillStyle = frac <= progress ? played : previewEnd != null && frac > previewEnd ? '#2a2833' : color;
    ctx.beginPath();
    ctx.roundRect(x, (h - bh) / 2, bw, bh, Math.min(2, bw / 2));
    ctx.fill();
  }
}

// Moves to another Vault screen without a browser navigation, so the music keeps playing.
// (On iPhones, a page opened from a home-screen icon can stop media when the address after # changes.)
export function go(hash, { replace = false } = {}) {
  if (hash === location.hash) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  window.dispatchEvent(new Event('vault:route'));
}

// Waits until calls stop for `ms`. flush() runs a waiting call now; cancel() drops it.
export function debounce(fn, ms) {
  let t, pending = false, last = [];
  const d = (...a) => { pending = true; last = a; clearTimeout(t); t = setTimeout(() => { pending = false; fn(...last); }, ms); };
  d.flush = (...a) => { if (!pending) return; clearTimeout(t); pending = false; fn(...(a.length ? a : last)); };
  d.cancel = () => { clearTimeout(t); pending = false; };
  return d;
}
