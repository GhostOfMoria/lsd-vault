// The listening bar at the bottom of the Vault. Audio only; videos play on their own page.
import { html, icon, fmtTime, fmtDate, CATEGORIES, $, go, starBtn, shareBtn } from './ui.js';
import { store, patchItem, playCounter } from './store.js';

const audio = new Audio();
audio.preload = 'metadata';
const listeners = new Set();
const plays = playCounter();

export const player = {
  item: null,
  queue: [],
  quality: localStorage.getItem('vault.quality') || 'best',
  get playing() { return !audio.paused && !audio.ended; },
  get time() { return audio.currentTime || 0; },
  get duration() { return Number.isFinite(audio.duration) ? audio.duration : this.item?.duration || 0; },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  play(item, { at = null, queue = null } = {}) {
    if (!item) return;
    if (item.kind === 'video') { go(`#/item/${item.id}?play=1`); return; }
    if (this.item?.id !== item.id) {
      this.item = item;
      audio.src = `/media/${item.id}/play?q=${this.quality}`;
    }
    if (queue) this.queue = queue.filter(id => id !== item.id);
    plays.start(item.id);
    if (at != null) seekWhenReady(at);
    audio.play().catch(() => {});
    document.dispatchEvent(new CustomEvent('vault:audio-start'));
    renderBar();
    setSession();
  },
  toggle(item) {
    if (item && this.item?.id !== item.id) return this.play(item);
    if (!this.item) return;
    if (audio.paused) { audio.play().catch(() => {}); document.dispatchEvent(new CustomEvent('vault:audio-start')); } else audio.pause();
  },
  pause() { audio.pause(); },
  seek(t) { if (this.item) audio.currentTime = Math.max(0, Math.min(t, this.duration || t)); },
  skip(d) { this.seek(this.time + d); },
  next() {
    const id = this.queue.shift();
    const it = id && store.byId(id);
    if (it && it.kind === 'audio') this.play(it); else if (id) this.next();
  },
  setQuality(q) {
    this.quality = q;
    localStorage.setItem('vault.quality', q);
    if (!this.item) return;
    const t = this.time, wasPlaying = this.playing;
    audio.src = `/media/${this.item.id}/play?q=${q}`;
    seekWhenReady(t);
    if (wasPlaying) audio.play().catch(() => {});
  }
};

function seekWhenReady(t) {
  if (audio.readyState >= 1) audio.currentTime = t;
  else audio.addEventListener('loadedmetadata', () => { audio.currentTime = t; }, { once: true });
}

const emit = () => { for (const fn of listeners) fn(); };
let raf = 0;
const emitSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; emit(); updateBar(); }); };
for (const ev of ['play', 'pause', 'timeupdate', 'seeked', 'loadedmetadata', 'ended']) audio.addEventListener(ev, emitSoon);
audio.addEventListener('ended', () => { plays.again(); player.next(); });
audio.addEventListener('timeupdate', () => { if (!audio.paused) plays.tick(audio.currentTime, player.duration); });
audio.addEventListener('seeking', () => plays.seeked());
audio.addEventListener('loadedmetadata', () => {
  const it = player.item;
  if (it && !it.duration && Number.isFinite(audio.duration)) patchItem(it.id, { duration: audio.duration }).catch(() => {});
});
audio.addEventListener('error', () => {
  if (!player.item) return;
  document.dispatchEvent(new CustomEvent('vault:toast', { detail: { msg: 'This file can’t play in the browser yet. Installing ffmpeg on the studio PC makes a playable copy.', kind: 'err' } }));
});
audio.volume = Number(localStorage.getItem('vault.volume') ?? 0.9);

// Remember what's playing and where, so if the page ever reloads (phones sometimes do this on their own)
// the bar comes back on the same recording at the same spot.
const NOW = 'vault.nowPlaying';
let lastSave = 0;
function remember(force) {
  if (!player.item || (!force && Date.now() - lastSave < 2000)) return;
  lastSave = Date.now();
  try { sessionStorage.setItem(NOW, JSON.stringify({ id: player.item.id, t: player.time, queue: player.queue, playing: player.playing })); } catch { /* storage full or blocked */ }
}
audio.addEventListener('timeupdate', () => remember(false));
for (const ev of ['play', 'pause', 'seeked']) audio.addEventListener(ev, () => remember(true));
window.addEventListener('pagehide', () => remember(true));

export function restorePlayer() {
  let s = null;
  try { s = JSON.parse(sessionStorage.getItem(NOW)); } catch { /* nothing saved */ }
  const item = s && store.byId(s.id);
  if (!item || item.kind !== 'audio' || player.item) return;
  player.item = item;
  player.queue = (s.queue || []).filter(id => store.byId(id));
  // Already counted before the reload, if it got that far.
  plays.start(item.id);
  if (Number(s.t) > 30) plays.counted();
  audio.src = `/media/${item.id}/play?q=${player.quality}`;
  seekWhenReady(Math.max(0, Number(s.t) || 0));
  renderBar();
  setSession();
  // Phones usually need a tap before music can start; if so, it waits at the same spot.
  if (s.playing) audio.play().catch(() => {});
}
// A video starting elsewhere pauses the bar.
document.addEventListener('vault:video-start', () => audio.pause());

function setSession() {
  if (!('mediaSession' in navigator) || !player.item) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: player.item.title, artist: 'Love Said Demeter', album: fmtDate(player.item.recordedOn) });
  navigator.mediaSession.setActionHandler('play', () => player.toggle());
  navigator.mediaSession.setActionHandler('pause', () => player.pause());
  navigator.mediaSession.setActionHandler('seekbackward', () => player.skip(-15));
  navigator.mediaSession.setActionHandler('seekforward', () => player.skip(15));
  navigator.mediaSession.setActionHandler('nexttrack', () => player.next());
}

export function renderBar() {
  const bar = document.getElementById('player');
  if (!bar) return;
  const it = player.item;
  bar.hidden = !it;
  if (!it) return;
  bar.innerHTML = html`
    <div class="pl-now">
      <span class="pl-art" aria-hidden="true"></span>
      <div class="tx"><a href="#/item/${it.id}">${it.title}</a><span class="pl-sub">${fmtDate(it.recordedOn)} · ${CATEGORIES[it.category] || ''}</span><span class="pl-note" data-pl="note" hidden></span></div>
      ${starBtn(it.id, 16)}${shareBtn(it.id, 16)}
    </div>
    <div class="pl-mid">
      <div class="pl-btns">
        <button class="icon-btn" data-pl="back" aria-label="Back 15 seconds">${icon('back15', 20)}</button>
        <button class="play-btn" data-pl="toggle" aria-label="Play or pause">${icon(player.playing ? 'pause' : 'play', 18)}</button>
        <button class="icon-btn" data-pl="fwd" aria-label="Forward 15 seconds">${icon('fwd15', 20)}</button>
        <button class="icon-btn" data-pl="next" aria-label="Next in the list" ${player.queue.length ? '' : 'disabled'}>${icon('next', 18)}</button>
      </div>
      <div class="pl-seek">
        <span data-pl="cur">${fmtTime(player.time)}</span>
        <div class="pl-track" data-pl="track" role="slider" tabindex="0" aria-label="Position in the recording" aria-valuemin="0">
          <span class="pl-rail"><i class="pl-fill"></i></span>
          <span class="pl-dots" data-pl="dots"></span>
          <span class="pl-head" aria-hidden="true"></span>
        </div>
        <span data-pl="dur">${fmtTime(player.duration)}</span>
      </div>
    </div>
    <div class="pl-right">
      <select data-pl="quality" aria-label="Playback quality" title="Best plays the hi-fi copy or original. Data saver plays the smaller copy.">
        <option value="best" ${player.quality === 'best' ? 'selected' : ''}>Best quality</option>
        <option value="saver" ${player.quality === 'saver' ? 'selected' : ''}>Data saver</option>
      </select>
      ${icon('volume', 18)}
      <input type="range" min="0" max="1" step="0.01" value="${audio.volume}" data-pl="vol" aria-label="Volume">
    </div>`.s;
  drag = null;
  dotsKey = '';
  updateBar();
}

// ---------- the position bar: tap or drag the playhead; dots mark the moments ----------
let drag = null;     // { id, track, p } while a finger or mouse is holding the playhead
let dotsKey = '';    // what the dots were drawn for, so they're only redrawn when something changes
let noteTimer = 0;

const moments = () => (store.byId(player.item?.id) || player.item)?.moments || [];

function renderDots(bar) {
  const box = $('[data-pl="dots"]', bar);
  const len = player.duration;
  const ms = len ? moments() : [];
  const key = `${player.item?.id}|${Math.round(len)}|${ms.map(m => `${m.id}@${m.t}`).join(',')}`;
  if (!box || key === dotsKey) return;
  dotsKey = key;
  box.innerHTML = html`${ms.filter(m => m.t <= len).map(m => html`<button type="button" class="pl-dot" data-moment="${m.id}" style="left:${((m.t / len) * 100).toFixed(3)}%" tabindex="-1" title="${fmtTime(m.t)}  ${m.text}" aria-label="Moment at ${fmtTime(m.t)}: ${m.text}"></button>`)}`.s;
}

// A dot on the bar: jump to that moment, show its note for a few seconds, and tell the recording's page
// (if it's open) to highlight it in the list.
function selectMoment(id) {
  const m = moments().find(x => x.id === id);
  if (!m || !player.item) return;
  player.seek(m.t);
  const note = $('[data-pl="note"]', document.getElementById('player'));
  if (note) {
    const tx = note.closest('.tx');
    note.textContent = `${fmtTime(m.t)} · ${m.text}`;
    note.hidden = false;
    tx.classList.add('noting');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note.hidden = true; tx.classList.remove('noting'); }, 5000);
  }
  document.dispatchEvent(new CustomEvent('vault:moment', { detail: { itemId: player.item.id, momentId: m.id } }));
}

function setProgress(track, p) {
  track.style.setProperty('--p', String(Math.min(1, Math.max(0, p))));
}

function updateBar() {
  const bar = document.getElementById('player');
  if (!bar || bar.hidden) return;
  const track = $('[data-pl="track"]', bar);
  const len = player.duration;
  if (track && !drag) {
    setProgress(track, len ? player.time / len : 0);
    track.setAttribute('aria-valuemax', String(Math.round(len)));
    track.setAttribute('aria-valuenow', String(Math.round(player.time)));
    track.setAttribute('aria-valuetext', `${fmtTime(player.time)} of ${fmtTime(len)}`);
  }
  renderDots(bar);
  const cur = $('[data-pl="cur"]', bar); if (cur && !drag) cur.textContent = fmtTime(player.time);
  const dur = $('[data-pl="dur"]', bar); if (dur) dur.textContent = fmtTime(len);
  const tg = $('[data-pl="toggle"]', bar);
  if (tg && tg.dataset.state !== String(player.playing)) { tg.dataset.state = String(player.playing); tg.innerHTML = icon(player.playing ? 'pause' : 'play', 18).s; }
  const nx = $('[data-pl="next"]', bar); if (nx) nx.disabled = !player.queue.length;
}

export function bindBar() {
  const bar = document.getElementById('player');
  bar.addEventListener('click', e => {
    const a = e.target.closest('[data-pl]')?.dataset.pl;
    if (a === 'toggle') player.toggle();
    else if (a === 'back') player.skip(-15);
    else if (a === 'fwd') player.skip(15);
    else if (a === 'next') player.next();
    const dot = e.target.closest('.pl-dot');
    if (dot) selectMoment(dot.dataset.moment);
  });
  bar.addEventListener('input', e => {
    if (e.target.dataset.pl === 'vol') { audio.volume = Number(e.target.value); localStorage.setItem('vault.volume', e.target.value); }
  });
  bar.addEventListener('change', e => {
    if (e.target.dataset.pl === 'quality') player.setQuality(e.target.value);
  });

  // Tap anywhere on the bar to jump there, or hold the playhead and drag it. The jump happens on release.
  const fraction = (track, x) => { const r = track.getBoundingClientRect(); return r.width ? Math.min(1, Math.max(0, (x - r.left) / r.width)) : 0; };
  const show = p => {
    drag.p = p;
    setProgress(drag.track, p);
    const cur = $('[data-pl="cur"]', bar); if (cur) cur.textContent = fmtTime(p * player.duration);
  };
  bar.addEventListener('pointerdown', e => {
    const track = e.target.closest('[data-pl="track"]');
    if (!track || e.target.closest('.pl-dot') || !player.duration || e.button > 0) return;
    e.preventDefault();
    track.focus({ preventScroll: true });
    try { track.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    drag = { id: e.pointerId, track, p: 0 };
    track.classList.add('dragging');
    show(fraction(track, e.clientX));
  });
  bar.addEventListener('pointermove', e => {
    if (drag && e.pointerId === drag.id) show(fraction(drag.track, e.clientX));
  });
  const release = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const { track, p } = drag;
    drag = null;
    track.classList.remove('dragging');
    if (e.type === 'pointerup') player.seek(p * player.duration);
    updateBar();
  };
  bar.addEventListener('pointerup', release);
  bar.addEventListener('pointercancel', release);
  bar.addEventListener('keydown', e => {
    if (!e.target.closest('[data-pl="track"]')) return;
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[e.key];
    if (step) { e.preventDefault(); player.skip(step); }
    else if (e.key === 'Home') { e.preventDefault(); player.seek(0); }
    else if (e.key === 'End') { e.preventDefault(); player.seek(player.duration - 1); }
  });
  // Moments added or removed while this recording plays show up on the bar.
  store.subscribe(what => { if (what === 'items') updateBar(); });
  // Space bar plays and pauses when you're not typing.
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || !player.item) return;
    if (e.target.closest('input, textarea, select, button, [contenteditable], video')) return;
    e.preventDefault();
    player.toggle();
  });
}
