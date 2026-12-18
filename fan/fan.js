// Love Said Demeter fan app (first version): Home, Jams, a jam page, Discover, Band, Live and Join.
// Reads the published design from the Vault. Inside the Vault's App design screen it runs as a
// live preview and follows the draft instead.
import { createPsy, GRADIENTS } from './psy.js';
import { fromPeaks, loadWave, drawWave as paintWave } from './wave.js';

const preview = new URLSearchParams(location.search).has('preview');
const $ = s => document.querySelector(s);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
const pad = n => String(n).padStart(2, '0');
const fmtTime = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; };
const fmtLen = s => (!s ? '' : s >= 3600 ? `${Math.floor(s / 3600)} hr ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`);
const fmtDate = (ymd, o = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(ymd + 'T12:00:00').toLocaleDateString(undefined, o);
// A date in the design's date font (theme type.dates). Plain text, safe to put in HTML.
const dateTag = (ymd, o) => `<span class="date">${fmtDate(ymd, o)}</span>`;

const ICON = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>',
  jams: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10"/>',
  discover: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  band: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.4 3-5.3 6-5.3s5.4 1.9 6 5.3"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.3c2.4.2 4 1.8 4.5 4.7"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
  join: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  hifi: '<path d="M2 12h2l2-6 3 12 3-15 3 15 3-9 2 3h2"/>',
  pin: '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>'
};
const svg = (n, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

// Shown only in the Vault's preview when nothing has been published yet.
const SAMPLE_PEAKS = btoa(String.fromCharCode(...Array.from({ length: 200 }, (_, i) => Math.round(70 + 120 * Math.abs(Math.sin(i / 9)) * (0.6 + 0.4 * Math.sin(i / 3.3))))));
const SAMPLES = [
  { id: 'sample', title: 'Studio session', kind: 'audio', category: 'jam', recordedOn: '2026-11-03', duration: 2834, access: 'members', previewSec: 300, featured: true, peaks: SAMPLE_PEAKS, quality: { hifi: 'Lossless 24-bit / 48 kHz', standard: 'AAC 256 kb/s' }, sample: true },
  { id: 'sample-2', title: 'New song', kind: 'audio', category: 'song', recordedOn: '2026-10-21', duration: 312, access: 'free', previewSec: 0, peaks: SAMPLE_PEAKS, quality: {}, sample: true },
  ...['2026-10-14', '2026-10-02', '2026-09-19', '2026-09-06', '2026-08-28'].map((d, i) => ({ id: `sample-${i + 3}`, title: 'Studio session', kind: 'audio', category: 'jam', recordedOn: d, duration: 1800 + i * 600, access: 'members', previewSec: 300, peaks: SAMPLE_PEAKS, quality: {}, sample: true }))
];

let theme = null;
let items = [];
let usingSamples = false;
let bandSections = [];                                         // the Band pages, as the Vault published them
let disc = { jotw: { now: null, next: null, past: [] }, picks: [] }; // Jam of the Week and the band's picks
let news = [];                                                 // the band's posts, newest first
const NEWS_PAGE = 5;
const psy = createPsy($('#psy'));
const audio = new Audio();
let nowItem = null;

// ---------- theme ----------
const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const c = hexToRgb(h).map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };

function applyTheme(t) {
  theme = t;
  const r = document.documentElement.style;
  const c = t.color;
  const [pr, pg, pb] = hexToRgb(c.panel);
  r.setProperty('--bg', c.bg);
  r.setProperty('--panel', `rgba(${pr}, ${pg}, ${pb}, ${c.panelOpacity})`);
  r.setProperty('--panel-solid', c.panel);
  r.setProperty('--text', c.text);
  r.setProperty('--muted', c.muted);
  r.setProperty('--accent', c.accent);
  r.setProperty('--accent2', c.accent2);
  r.setProperty('--accent-ink', lum(c.accent) > 0.35 ? '#120c02' : '#ffffff');
  r.setProperty('--display', `'${t.type.display}', cursive`);
  r.setProperty('--body', `'${t.type.body}', system-ui, sans-serif`);
  r.setProperty('--dates', `'${t.type.dates || 'Oxanium'}', var(--body)`);
  r.setProperty('--base', `${t.type.baseSize}px`);
  r.setProperty('--h-scale', t.type.headingScale);
  r.setProperty('--h-weight', t.type.headingWeight || 400);
  r.setProperty('--h-case', t.type.headingCase);
  r.setProperty('--h-track', `${t.type.headingTracking}em`);
  r.setProperty('--radius', `${t.layout.radius}px`);
  r.setProperty('--gap', t.layout.density === 'compact' ? '10px' : '14px');
  r.setProperty('--pad', t.layout.density === 'compact' ? '14px' : '18px');
  r.setProperty('--cols', t.layout.archiveColumns);
  document.documentElement.dataset.card = t.layout.cardStyle;
  document.querySelector('meta[name="theme-color"]').content = c.bg;
  // One request for all three fonts. The same family twice would be refused, so weights are merged.
  const fams = new Map([[t.type.display, '400;700']]);
  for (const [f, w] of [[t.type.body, '400;600;700'], [t.type.dates || 'Oxanium', '400;700']]) fams.set(f, fams.has(f) ? '400;600;700' : w);
  const fonts = `https://fonts.googleapis.com/css2?${[...fams].map(([f, w]) => `family=${f.replace(/ /g, '+')}:wght@${w}`).join('&')}&display=swap`;
  if ($('#fonts').href !== fonts) $('#fonts').href = fonts;

  const bg = t.background;
  $('#psy').hidden = bg.effect !== 'liquid' || !psy.ok;
  $('#bg').style.backgroundImage = bg.effect === 'gradient' || (bg.effect === 'liquid' && !psy.ok) ? GRADIENTS[bg.palette] : 'none';
  $('#scrim').style.background = `rgba(${hexToRgb(c.bg).join(', ')}, ${bg.dim})`;
  psy.set({ palette: bg.palette, speed: bg.speed, effect: bg.effect });
  setCalm(calmPref() ?? bg.calmDefault, false);

  $('#logo').innerHTML = `${t.brand.logo ? `<img src="/fan-media/logo/${esc(t.brand.logo)}" alt="${t.brand.showName ? '' : esc(t.brand.name)}">` : '<span class="mark" aria-hidden="true"></span>'}${t.brand.showName || !t.brand.logo ? `<span class="name">${esc(t.brand.name)}</span>` : ''}`;
  document.title = t.brand.name;
  renderTabs();
  render();
}

// ---------- calm mode ----------
const calmPref = () => { const v = localStorage.getItem('lsd.calm'); return v === null ? null : v === '1'; };
function setCalm(on, remember = true) {
  if (remember) localStorage.setItem('lsd.calm', on ? '1' : '0');
  $('#calm').setAttribute('aria-pressed', String(!!on));
  psy.set({ calm: !!on });
}
$('#calm').addEventListener('click', () => setCalm($('#calm').getAttribute('aria-pressed') !== 'true'));

// No pinch zoom: Safari on iPhones ignores the page's no-zoom setting, but not this.
document.addEventListener('gesturestart', e => e.preventDefault());

// ---------- the way back to the Vault, for band members only ----------
// Fans never have a Vault sign-in, so they never see it. Not shown inside the Vault's own preview.
if (!preview) {
  fetch('/api/me', { credentials: 'same-origin' }).then(r => (r.ok ? r.json() : null)).then(me => {
    if (!me?.user) return;
    const back = $('#vaultBack');
    // Back to the screen the band member was on, if the Vault remembered one.
    const last = localStorage.getItem('vault.lastScreen');
    back.href = '/' + (last && /^#\/[\w\-/?=&%.]*$/.test(last) ? last : '');
    back.title = 'Back to the Vault (only band members see this)';
    back.hidden = false;
  }).catch(() => {});
}

// ---------- tabs and routing ----------
function renderTabs() {
  const n = theme.nav;
  const tabs = [['#/', 'home', 'Home'], n.jams && ['#/jams', 'jams', 'Jams'], n.discover && ['#/discover', 'discover', 'Discover'], n.band && ['#/band', 'band', 'Band'], n.live && ['#/live', 'live', 'Live'], n.join && ['#/join', 'join', 'Join']].filter(Boolean);
  $('#tabs').innerHTML = tabs.map(([h, i, l]) => `<a href="${h}" data-tab="${h}" aria-label="${l}">${svg(i)}${n.labels ? `<span>${l}</span>` : ''}</a>`).join('');
  markTab();
}
function markTab() {
  const h = location.hash || '#/';
  const key = h.startsWith('#/jam') ? '#/jams' : h;
  document.querySelectorAll('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.dataset.tab === key) || a.removeAttribute('aria-current'));
  document.querySelectorAll('#tabs a[aria-current]').forEach(a => a.setAttribute('aria-current', 'page'));
}
window.addEventListener('hashchange', () => { render(); markTab(); window.scrollTo(0, 0); });

// ---------- content helpers ----------
function hash(str) { let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }
function art(it) {
  if (it.poster && !it.sample) return `background-image:url('/fan-media/${esc(it.id)}/poster')`;
  const a = hash(it.id + it.recordedOn) % 360;
  return `background-image:conic-gradient(from ${a}deg at ${30 + (a % 40)}% ${40 + (a % 30)}%, var(--accent2), #ffb84a, var(--accent), #4af0ff, #9a5bff, var(--accent2))`;
}
const accessBadge = it => (it.access === 'members' ? '<span class="badge members">Members</span>' : it.access === 'sale' ? `<span class="badge">${it.price ? `$${Number(it.price).toFixed(2)}` : '[PRICE]'}</span>` : '<span class="badge free">Free</span>');
const sampleBadge = it => (it.sample ? '<span class="badge sample">Sample</span>' : '');
const featured = () => items.find(i => i.featured) || items.find(i => i.category === 'jam') || items[0];
const itemById = id => items.find(i => i.id === id);
// The band's own words: paragraphs split by an empty line, single line breaks kept.
const paras = t => String(t || '').trim().split(/\n\s*\n/).filter(Boolean).map(p => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
const lines = t => String(t || '').split('\n').map(l => l.trim()).filter(Boolean);
const gateText = it => (it.access === 'free' ? 'Free to play' : it.previewSec ? `Free preview: ${fmtTime(it.previewSec)}` : 'Members only');

// The Jam of the Week card, on Home and on Discover.
function jotwCard(e, it, { more = false } = {}) {
  return `<section class="card jotw">
    <div class="row"><span class="eyebrow">Jam of the Week</span><span class="spacer"></span>${sampleBadge(it)}${e.free ? '<span class="badge free">Free this week</span>' : accessBadge(it)}</div>
    <h2 style="margin-top:8px">${esc(it.title)}</h2>
    <div class="meta">${dateTag(it.recordedOn, { month: 'long', day: 'numeric', year: 'numeric' })}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</div>
    ${e.note ? `<blockquote class="note">${paras(e.note)}</blockquote>` : ''}
    <canvas class="wave" data-wave="${esc(it.id)}" aria-hidden="true"></canvas>
    <div class="row">
      <button class="play" data-play="${esc(it.id)}" aria-label="Play">${playLabel(it)}</button>
      <b>${e.free ? 'Free for everyone this week' : gateText(it)}</b>
      <span class="spacer"></span>
      <a class="btn alt" href="${more && theme.nav.discover ? '#/discover' : `#/jam/${esc(it.id)}`}" style="height:40px;padding:0 16px">${more && theme.nav.discover ? 'More' : 'Open'}</a>
    </div>
  </section>`;
}

// The waveform in the design's two accent colors. The detailed one loads once per jam; until then
// (and for samples) the short summary that came with the list stands in.
// progress: 0..1 while this jam plays, otherwise null. Past the free preview it's greyed out.
function drawWave(canvas, it, progress = null) {
  if (!canvas) return;
  const wave = (it.wave > 0 && !it.sample && loadWave(`/fan-media/${encodeURIComponent(it.id)}/wave?v=${it.wave}`, () => drawWaves())) || fromPeaks(it.peaks || SAMPLE_PEAKS);
  const css = getComputedStyle(document.documentElement);
  const previewEnd = it.access === 'free' || !it.duration ? 1 : Math.min(1, (it.previewSec || 0) / it.duration);
  paintWave(canvas, wave, {
    progress, previewEnd,
    colors: [css.getPropertyValue('--accent2').trim() || '#ff4fb4', css.getPropertyValue('--accent').trim() || '#d4ff4a'],
    rest: css.getPropertyValue('--muted').trim() || '#8a8496'
  });
}

function playLabel(it, size = 22) {
  const on = nowItem?.id === it.id && !audio.paused;
  return `${svg(on ? 'pause' : 'play', size)}`;
}

// ---------- screens ----------
const SECTIONS = {
  live: () => `<section class="card live-card">
      <div class="row"><span class="badge">${svg('live', 14)} Live from the studio</span></div>
      <h2 style="margin-top:10px">No show scheduled yet</h2>
      <p class="muted" style="margin-top:6px">Live shows will stream here, with chat, and on YouTube at the same time.</p>
    </section>`,
  jotw: () => {
    const e = disc.jotw.now;
    const it = e && itemById(e.itemId);
    return it ? jotwPin(e, it) : '';
  },
  news: () => {
    const list = newsList();
    if (!list.length) return '';
    return `<section class="feed" aria-label="News from the band">
      <div class="section-title"><h3>News</h3></div>
      <div class="stack" id="feed">${list.slice(0, NEWS_PAGE).map(postCard).join('')}</div>
      ${list.length > NEWS_PAGE ? '<button class="btn alt block" id="moreNews" style="margin-top:var(--gap)">Show more</button>' : ''}
    </section>`;
  },
  featured: () => {
    const it = featured();
    if (!it) return '';
    const gated = it.access !== 'free';
    return `<section class="card">
      <div class="row"><span class="eyebrow">Featured jam</span><span class="spacer"></span>${sampleBadge(it)}${accessBadge(it)}</div>
      <h2 style="margin-top:8px">${esc(it.title)}</h2>
      <div class="meta">${dateTag(it.recordedOn, { month: 'long', day: 'numeric', year: 'numeric' })}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</div>
      <canvas class="wave" data-wave="${esc(it.id)}" aria-hidden="true"></canvas>
      <div class="row">
        <button class="play" data-play="${esc(it.id)}" aria-label="Play">${playLabel(it)}</button>
        <b>${gated ? (it.previewSec ? `Free preview: ${fmtTime(it.previewSec)}` : 'Members only') : 'Free to play'}</b>
        <span class="spacer"></span>
        <a class="btn alt" href="#/jam/${esc(it.id)}" style="height:40px;padding:0 16px">Open</a>
      </div>
      ${gated && it.quality?.hifi ? `<div class="hifi" style="margin-top:12px">${svg('hifi', 14)} Members hear it in <b>${esc(it.quality.hifi)}</b></div>` : ''}
    </section>`;
  },
  release: () => {
    const it = items.find(i => i.category === 'song') || items.find(i => i.access === 'sale');
    if (!it) return '';
    return `<section class="card release">
      <div class="art" style="${art(it)}"></div>
      <div style="min-width:0"><span class="eyebrow">Newest release</span><h3 style="margin:4px 0 6px">${esc(it.title)}</h3>
      <div class="row" style="gap:6px;flex-wrap:wrap">${accessBadge(it)}${sampleBadge(it)}</div>
      <button class="btn alt" data-play="${esc(it.id)}" style="height:34px;padding:0 16px;font-size:14px;margin-top:10px">${svg('play', 14)} Listen</button></div>
    </section>`;
  },
  archive: () => {
    const jams = items.filter(i => i.category === 'jam' && i !== featured()).slice(0, theme.layout.archiveColumns * 2);
    if (!jams.length) return '';
    return `<section>
      <div class="section-title"><h3>From the Jam Archive</h3>${theme.nav.jams ? '<a href="#/jams">See all</a>' : ''}</div>
      <div class="grid">${jams.map(it => `<a class="tile" href="#/jam/${esc(it.id)}"><div class="art" style="${art(it)}"><span>${dateTag(it.recordedOn, { month: 'short', day: 'numeric' })}</span></div><small>${fmtLen(it.duration)}</small></a>`).join('')}</div>
    </section>`;
  },
  join: () => (theme.nav.join ? `<section class="card join-card">
      <h2>Hear every jam in full</h2>
      <p>Members get the whole archive in hi-fi, members-only live shows and new jams every week.</p>
      <a class="btn" href="#/join">Become a member</a>
    </section>` : '')
};

// Home's Jam of the Week: pinned to the top, small, with the note kept to two lines.
function jotwPin(e, it) {
  const href = theme.nav.discover ? '#/discover' : `#/jam/${esc(it.id)}`;
  return `<section class="card jotw pin">
    <div class="pin-top"><span class="eyebrow">${svg('pin', 13)} Jam of the Week</span><span class="spacer"></span>${sampleBadge(it)}${e.free ? '<span class="badge free">Free this week</span>' : accessBadge(it)}</div>
    <div class="pin-row">
      <button class="play" data-play="${esc(it.id)}" aria-label="Play">${playLabel(it, 20)}</button>
      <a class="pin-tx" href="${href}"><b>${esc(it.title)}</b><span>${dateTag(it.recordedOn)}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</span></a>
    </div>
    <canvas class="wave slim" data-wave="${esc(it.id)}" aria-hidden="true"></canvas>
    ${e.note ? `<p class="pin-note">${esc(e.note.replace(/\s+/g, ' ').trim())}</p>` : ''}
  </section>`;
}

// ---------- the news feed: posts the band writes in the Vault ----------
// The Vault's preview, before anything is posted, shows one sample so the design can be judged.
function newsList() {
  if (news.length || !preview) return news;
  return [{ id: 'sample-post', sample: true, at: Date.now() - 36e5, photos: [], itemId: items[1]?.id || '', text: 'Posts the band writes in the Vault (under News feed) show here, newest first. They can have photos and a recording, and can wait for a set time.' }];
}
function when(at) {
  const d = Date.now() - at;
  if (d < 6e4) return 'Just now';
  if (d < 36e5) return `${Math.floor(d / 6e4)} min ago`;
  if (d < 864e5) return `${Math.floor(d / 36e5)} h ago`;
  const day = new Date(at);
  const ymd = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  return dateTag(ymd, day.getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
// Plain text with paragraphs, and web addresses turned into links (the text is escaped first).
function postText(t) {
  return paras(t).replace(/https?:\/\/[^\s<]+/g, u => {
    const tail = u.match(/[.,!?;:)]+$/)?.[0] || '';
    const href = tail ? u.slice(0, -tail.length) : u;
    return `<a href="${href}" target="_blank" rel="noopener nofollow">${href}</a>${tail}`;
  });
}
function postCard(p) {
  const it = p.itemId && itemById(p.itemId);
  const t = theme.brand;
  const photos = p.photos || [];
  return `<article class="card post">
    <header class="post-head">
      <span class="post-av">${t.logo ? `<img src="/fan-media/logo/${esc(t.logo)}" alt="">` : '<span class="mark" aria-hidden="true"></span>'}</span>
      <span class="post-by"><b>${esc(t.name)}</b><time>${when(p.at)}</time></span>
      ${p.sample ? '<span class="badge sample">Sample</span>' : ''}
    </header>
    ${p.text ? `<div class="post-text">${postText(p.text)}</div>` : ''}
    ${photos.length ? `<div class="post-photos n${Math.min(photos.length, 4)}">${photos.slice(0, 4).map((ph, i) => `<button class="ph" data-photo="${esc(ph)}" aria-label="Show the photo bigger"><img src="${imgSrc(ph)}" alt="" loading="lazy">${i === 3 && photos.length > 4 ? `<span class="ph-more">+${photos.length - 4}</span>` : ''}</button>`).join('')}</div>` : ''}
    ${it ? embed(it) : ''}
  </article>`;
}

function home() {
  if (!items.length && !newsList().length) return `<div class="hero"><h1>${esc(theme.brand.name)}</h1><p>${esc(theme.brand.tagline)}</p></div><div class="card empty"><h2>New jams coming soon</h2><p>The band is filling the archive.</p></div>`;
  return `<div class="hero"><h1>${esc(theme.brand.name)}</h1><p>${esc(theme.brand.tagline)}</p></div>
    <div class="stack">${homeSections().map(s => SECTIONS[s.id]?.() || '').join('')}</div>`;
}
// The Jam of the Week is pinned to the top; the rest follow the design's order.
function homeSections() {
  const on = theme.layout.sections.filter(s => s.on);
  return [...on.filter(s => s.id === 'jotw'), ...on.filter(s => s.id !== 'jotw')];
}

function jams() {
  const list = items.filter(i => i.category === 'jam' || i.category === 'live');
  if (!list.length) return `<h1 style="margin:8px 2px 14px">Jam Archive</h1><div class="card empty"><p>No jams yet.</p></div>`;
  const years = [...new Set(list.map(i => i.recordedOn.slice(0, 4)))];
  return `<h1 style="margin:8px 2px 4px">Jam Archive</h1><p class="muted" style="margin:0 2px 6px">Every session, newest first.</p>
    ${years.map(y => `<h3 class="year">${y}</h3><div class="list">${list.filter(i => i.recordedOn.startsWith(y)).map(it => `<a class="jam-row card" href="#/jam/${esc(it.id)}">
      <div class="art" style="${art(it)}"></div>
      <div><b>${dateTag(it.recordedOn, { weekday: 'short', month: 'short', day: 'numeric' })}</b><span>${esc(it.title)} · ${fmtLen(it.duration)}</span></div>
      ${accessBadge(it)}
    </a>`).join('')}</div>`).join('')}`;
}

function jam(id) {
  const it = items.find(i => i.id === id) || (id === 'sample' ? featured() : null);
  if (!it) return `<a class="back" href="#/jams">← Jam Archive</a><div class="card empty"><h2>Not here</h2><p>This jam isn’t on the app.</p></div>`;
  const gated = it.access !== 'free';
  return `<a class="back" href="#/jams">← Jam Archive</a>
    <div class="stack">
      <section class="card">
        <div class="row"><span class="eyebrow">${dateTag(it.recordedOn, { weekday: 'long' })}</span><span class="spacer"></span>${sampleBadge(it)}${accessBadge(it)}</div>
        <h1 style="margin-top:6px">${dateTag(it.recordedOn, { month: 'long', day: 'numeric', year: 'numeric' })}</h1>
        <div class="meta" style="margin-top:4px">${esc(it.title)}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</div>
        <canvas class="wave" data-wave="${esc(it.id)}" aria-hidden="true" style="height:84px"></canvas>
        <div class="row">
          <button class="play" data-play="${esc(it.id)}" aria-label="Play">${playLabel(it)}</button>
          <b>${gated ? (it.previewSec ? `Free preview: first ${fmtTime(it.previewSec)}` : 'Members only') : 'Free to play'}</b>
        </div>
        <div class="hifi" style="margin-top:12px">${svg('hifi', 14)} ${gated ? 'Members hear it in' : 'Quality:'} <b>${esc(gated ? it.quality?.hifi || 'hi-fi' : it.quality?.standard || it.quality?.hifi || 'standard')}</b></div>
      </section>
      ${gated ? `<section class="card join-card"><h2>Hear the whole jam</h2><p>${fmtLen(it.duration) || 'The full session'}, start to finish, in hi-fi.</p><a class="btn" href="#/join">Become a member</a></section>` : ''}
      <button class="btn alt block" id="share">Copy link to this jam</button>
    </div>`;
}

function live() {
  return `<h1 style="margin:8px 2px 14px">Live</h1>
    <div class="stack">
      <section class="card live-card"><span class="badge">Offline</span><h2 style="margin-top:10px">No show right now</h2>
      <p class="muted" style="margin-top:6px">When the band goes live from the studio, it plays here with chat, and on YouTube and Facebook at the same time. Some shows will be for members only.</p></section>
    </div>`;
}

function join() {
  return `<h1 style="margin:8px 2px 14px">Become a member</h1>
    <section class="card">
      <div class="price">[PRICE]<span class="muted" style="font-family:var(--body);font-size:16px"> / month</span></div>
      <ul class="benefits">
        <li>Every full jam in the archive, start to finish</li>
        <li>Hi-fi sound: lossless audio, the way it was recorded</li>
        <li>Video in 1080p HD</li>
        <li>Members-only live shows, with chat</li>
        <li>New jams every week</li>
      </ul>
      <button class="btn block" disabled>Memberships open soon</button>
    </section>`;
}

// ---------- Discover: Jam of the Week, the band's picks, and more to come ----------
function discoverPage() {
  const j = disc.jotw;
  let now = j.now && itemById(j.now.itemId) ? j.now : null;
  let picks = disc.picks;
  // The Vault's preview, before anything is published, shows samples so the screen isn't empty.
  if (usingSamples && !now) now = { itemId: SAMPLES[0].id, note: 'Pick a Jam of the Week in the Vault, under Discover. Your note about it shows here.', free: false };
  if (usingSamples && !picks.length) picks = [{ name: 'Sample', list: SAMPLES.slice(1, 4).map(i => ({ itemId: i.id, note: i === SAMPLES[1] ? 'A line about why this one is special.' : '' })) }];
  const pickRow = x => {
    const it = itemById(x.itemId);
    if (!it) return '';
    return `<li class="prow">
      <button class="play sm" data-play="${esc(it.id)}" aria-label="Play ${esc(it.title)}">${playLabel(it, 18)}</button>
      <a href="#/jam/${esc(it.id)}"><b>${esc(it.title)}</b><span>${dateTag(it.recordedOn)}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</span>${x.note ? `<em>“${esc(x.note)}”</em>` : ''}</a>
    </li>`;
  };
  const past = j.past.filter(e => itemById(e.itemId));
  return `<h1 class="page-h">Discover</h1>
    <div class="stack">
      ${now ? jotwCard(now, itemById(now.itemId)) : `<section class="card empty"><span class="eyebrow">Jam of the Week</span><h2 style="margin-top:8px">Coming soon</h2><p>A new jam every week, picked by the band.</p></section>`}
      ${j.next ? `<p class="muted next-up">${svg('discover', 15)} Next Jam of the Week: ${dateTag(j.next, { weekday: 'long', month: 'long', day: 'numeric' })}</p>` : ''}
      ${picks.length ? `<section>
        <div class="section-title"><h3>The band’s picks</h3></div>
        <div class="stack" style="margin-top:10px">${picks.map(p => `<div class="card picks">
          <div class="row">${sampleBadge({ sample: usingSamples && p.name === 'Sample' })}<h3>${esc(p.name)}’s picks</h3></div>
          <ol class="plist">${p.list.map(pickRow).join('')}</ol>
        </div>`).join('')}</div>
      </section>` : ''}
      ${past.length ? `<section>
        <div class="section-title"><h3>Earlier Jams of the Week</h3></div>
        <div class="list" style="margin-top:10px">${past.map(e => { const it = itemById(e.itemId); return `<a class="jam-row card" href="#/jam/${esc(it.id)}">
          <div class="art" style="${art(it)}"></div>
          <div><b>${esc(it.title)}</b><span>Week of ${dateTag(e.start, { month: 'short', day: 'numeric' })}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</span></div>
          ${accessBadge(it)}
        </a>`; }).join('')}</div>
      </section>` : ''}
    </div>`;
}

// ---------- Band: the story, who plays what, the gear, the studio ----------
// The same rules the Vault uses: only sections that are on and have something in them.
function visibleBand(sections) {
  return (sections || []).filter(s => s && s.on).map(s => (s.type === 'text'
    ? { ...s, itemId: itemById(s.itemId) && !itemById(s.itemId).sample ? s.itemId : '' }
    : { ...s, cards: (s.cards || []).filter(c => c.name.trim() || c.text.trim() || c.photo) }))
    .filter(s => (s.type === 'text' ? s.text.trim() || s.photos.length || s.itemId : s.cards.length));
}
const imgSrc = name => `/fan-media/img/${encodeURIComponent(name)}`;
const initialsOf = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const specList = t => (lines(t).length ? `<ul class="spec">${lines(t).map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '');

function embed(it) {
  const gated = it.access !== 'free';
  if (it.kind === 'video' && (!gated || it.previewSec)) {
    return `<figure class="vid"><video controls playsinline preload="none" src="/fan-media/${esc(it.id)}"${it.poster ? ` poster="/fan-media/${esc(it.id)}/poster"` : ''}></video>
      <figcaption>${esc(it.title)}${gated ? ` · free preview: ${fmtTime(it.previewSec)}` : ''}</figcaption></figure>`;
  }
  return `<div class="embed">
    <button class="play" data-play="${esc(it.id)}" aria-label="Play ${esc(it.title)}">${playLabel(it)}</button>
    <div><b>${esc(it.title)}</b><span>${dateTag(it.recordedOn)}${it.duration ? ` · ${fmtLen(it.duration)}` : ''}</span></div>
    ${accessBadge(it)}
  </div>`;
}

function person(c) {
  const face = `<span class="face">${c.photo ? `<img src="${imgSrc(c.photo)}" alt="" loading="lazy">` : `<span>${esc(initialsOf(c.name))}</span>`}</span>`;
  const head = `${face}<span class="who"><b>${esc(c.name)}</b>${c.role ? `<small>${esc(c.role)}</small>` : ''}</span>`;
  const more = paras(c.text) + (lines(c.details).length ? `<h4>Gear</h4>${specList(c.details)}` : '');
  return more ? `<details class="card person"><summary>${head}<span class="chev" aria-hidden="true"></span></summary><div class="person-more">${more}</div></details>`
    : `<div class="card person"><div class="person-head">${head}</div></div>`;
}

function gearCard(c) {
  return `<article class="card gear">
    ${c.photo ? `<img class="gear-img" src="${imgSrc(c.photo)}" alt="${esc(c.name)}" loading="lazy">` : ''}
    <div class="gear-tx"><h3>${esc(c.name)}</h3>${c.role ? `<small>${esc(c.role)}</small>` : ''}${paras(c.text)}${specList(c.details)}</div>
  </article>`;
}

function bandSection(s) {
  const id = `sec-${esc(s.id)}`;
  if (s.type === 'text') {
    const it = s.itemId && itemById(s.itemId);
    return `<section class="card band-sec" id="${id}">
      ${s.title ? `<h2>${esc(s.title)}</h2>` : ''}
      ${s.text.trim() ? `<div class="prose">${paras(s.text)}</div>` : ''}
      ${s.photos.length ? `<div class="gallery ${s.photos.length === 1 ? 'one' : ''}">${s.photos.map(p => `<button class="ph" data-photo="${esc(p)}" aria-label="Show the photo bigger"><img src="${imgSrc(p)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
      ${it ? embed(it) : ''}
    </section>`;
  }
  return `<section class="band-sec" id="${id}">
    ${s.title ? `<h2 class="sec-h">${esc(s.title)}</h2>` : ''}
    <div class="${s.type === 'people' ? 'people' : 'gears'}">${s.cards.map(s.type === 'people' ? person : gearCard).join('')}</div>
  </section>`;
}

function bandPage() {
  const secs = visibleBand(bandSections);
  const head = `<div class="hero"><h1>${esc(theme.brand.name)}</h1>${theme.brand.tagline ? `<p>${esc(theme.brand.tagline)}</p>` : ''}</div>`;
  if (!secs.length) return `${head}<div class="card empty"><h2>Coming soon</h2><p>The band’s story, who plays what and a look around the studio.</p></div>`;
  return `${head}
    ${secs.length > 1 ? `<nav class="jump" aria-label="On this page">${secs.map(s => `<button data-jump="${esc(s.id)}">${esc(s.title || 'More')}</button>`).join('')}</nav>` : ''}
    <div class="stack">${secs.map(bandSection).join('')}</div>`;
}

function render() {
  if (!theme) return;
  const h = location.hash || '#/';
  let body;
  if (h.startsWith('#/jam/')) body = jam(decodeURIComponent(h.slice(6)));
  else if (h === '#/jams') body = jams();
  else if (h === '#/live') body = live();
  else if (h === '#/join') body = join();
  else if (h === '#/discover') body = discoverPage();
  else if (h === '#/band') body = bandPage();
  else body = home();
  // Home and Band have the big name in the hero, so the header keeps only the logo there.
  document.body.classList.toggle('on-home', !['#/jam', '#/live', '#/discover'].some(p => h.startsWith(p)));
  $('#screen').innerHTML = body;
  drawWaves();
}
const drawWaves = () => document.querySelectorAll('[data-wave]').forEach(c => drawWave(c, items.find(i => i.id === c.dataset.wave) || featured(), nowItem?.id === c.dataset.wave ? audio.currentTime / (nowItem.duration || 1) : null));

// Play and pause change the buttons in place. Redrawing the screen would stop a video someone is watching.
function showPlaying() {
  for (const b of document.querySelectorAll('#screen .play[data-play]')) {
    const on = nowItem?.id === b.dataset.play && !audio.paused;
    if (b.dataset.on === String(on)) continue;
    b.dataset.on = String(on);
    b.innerHTML = svg(on ? 'pause' : 'play', Number(b.querySelector('svg')?.getAttribute('width')) || 22);
  }
  drawWaves();
}

// ---------- playback ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, 2600);
}

function play(it) {
  if (it.sample) return toast('Sample only. Publish recordings from the Vault to hear them here.');
  if (it.access !== 'free' && !it.previewSec) return toast('This one is for members.');
  if (nowItem?.id === it.id) { audio.paused ? audio.play() : audio.pause(); return; }
  nowItem = it;
  audio.src = `/fan-media/${encodeURIComponent(it.id)}`;
  audio.play().catch(() => toast('Couldn’t play that. Try again in a moment.'));
}

function renderMini() {
  const m = $('#mini');
  m.hidden = !nowItem;
  if (!nowItem) return;
  const gated = nowItem.access !== 'free';
  m.innerHTML = `<span class="disc" aria-hidden="true"></span><div class="tx"><b>${esc(nowItem.title)}</b><span>${dateTag(nowItem.recordedOn)}${gated ? ' · preview' : ''}</span></div>
    <button class="play" data-play="${esc(nowItem.id)}" aria-label="${audio.paused ? 'Play' : 'Pause'}">${svg(audio.paused ? 'play' : 'pause', 18)}</button><div class="bar"><i id="miniBar"></i></div>`;
}

audio.addEventListener('play', () => { psy.set({ playing: true }); renderMini(); showPlaying(); });
audio.addEventListener('pause', () => { psy.set({ playing: false }); renderMini(); showPlaying(); });
// A video starting on the Band page pauses the music, and the other way round.
document.addEventListener('play', e => { if (e.target instanceof HTMLVideoElement) audio.pause(); }, true);
audio.addEventListener('play', () => document.querySelectorAll('video').forEach(v => v.pause()));
audio.addEventListener('ended', () => { psy.set({ playing: false }); if (nowItem?.access !== 'free') toast('That’s the end of the preview. Members hear the whole jam.'); });
audio.addEventListener('timeupdate', () => {
  const bar = $('#miniBar');
  const total = nowItem?.access === 'free' ? audio.duration : nowItem?.duration;
  if (bar && total) bar.style.width = `${Math.min(100, (audio.currentTime / total) * 100)}%`;
  const c = nowItem && document.querySelector(`[data-wave="${CSS.escape(nowItem.id)}"]`);
  if (c && nowItem.duration) drawWave(c, nowItem, audio.currentTime / nowItem.duration);
});

document.addEventListener('click', e => {
  const p = e.target.closest('[data-play]');
  if (p) { const it = items.find(i => i.id === p.dataset.play) || (nowItem?.id === p.dataset.play ? nowItem : null); if (it) play(it); }
  if (e.target.closest('#share')) {
    navigator.clipboard?.writeText(location.href).then(() => toast('Link copied.'), () => toast(location.href));
  }
  // Band page: jump to a section, or look at a photo full size.
  const jump = e.target.closest('[data-jump]');
  if (jump) document.getElementById(`sec-${jump.dataset.jump}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const ph = e.target.closest('[data-photo]');
  if (ph) showPhoto(ph.dataset.photo);
  if (e.target.closest('#moreNews')) {
    const feed = $('#feed'), list = newsList();
    const shown = feed.children.length;
    feed.insertAdjacentHTML('beforeend', list.slice(shown, shown + NEWS_PAGE).map(postCard).join(''));
    if (feed.children.length >= list.length) e.target.closest('#moreNews').remove();
  }
  if (e.target.closest('.lightbox')) e.target.closest('.lightbox').remove();
});

function showPhoto(name) {
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Photo. Tap to close.');
  box.innerHTML = `<img src="${imgSrc(name)}" alt=""><button class="calm" aria-label="Close">Close</button>`;
  document.body.append(box);
  box.querySelector('button').focus();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelector('.lightbox')?.remove(); });

// ---------- start ----------
async function load() {
  const get = url => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  // The Vault's preview shows the Band pages draft (only to someone signed in to the Vault).
  const [feed, band, dsc, nws] = await Promise.all([get('/api/fan/feed'), get(`/api/fan/band${preview ? '?draft=1' : ''}`), get('/api/fan/discover'), get('/api/fan/news')]);
  news = Array.isArray(nws?.posts) ? nws.posts : [];
  items = feed?.items || [];
  bandSections = band?.sections || [];
  if (dsc?.jotw) disc = dsc;
  usingSamples = preview && !items.length;
  if (usingSamples) items = SAMPLES;
}

if (preview) {
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.type === 'theme') applyTheme(e.data.theme);
    if (e.data.type === 'band') { bandSections = e.data.band?.sections || []; if (theme && location.hash === '#/band') render(); }
    if (e.data.type === 'nav' && location.hash !== e.data.hash) location.hash = e.data.hash;
  });
}

await load();
// The Vault may have sent the design before the recordings arrived; draw again with them.
if (theme) render();
if (!preview) {
  const t = await fetch('/api/fan/theme').then(r => r.json()).catch(() => null);
  if (t?.theme) applyTheme(t.theme);
} else if (!theme) {
  // The Vault sends the draft right after load; fall back to the published design until then.
  const t = await fetch('/api/fan/theme').then(r => r.json()).catch(() => null);
  if (t?.theme && !theme) applyTheme(t.theme);
}
// Only the waveforms depend on the width. (A video going full screen also resizes the page.)
window.addEventListener('resize', drawWaves);
