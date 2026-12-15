// The listening bar at the bottom of the Vault. Audio only; videos play on their own page.
import { html, icon, fmtTime, fmtDate, CATEGORIES, $ } from './ui.js';
import { store, patchItem } from './store.js';

const audio = new Audio();
audio.preload = 'metadata';
const listeners = new Set();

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
    if (item.kind === 'video') { location.hash = `#/item/${item.id}?play=1`; return; }
    if (this.item?.id !== item.id) {
      this.item = item;
      audio.src = `/media/${item.id}/play?q=${this.quality}`;
    }
    if (queue) this.queue = queue.filter(id => id !== item.id);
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
audio.addEventListener('ended', () => player.next());
audio.addEventListener('loadedmetadata', () => {
  const it = player.item;
  if (it && !it.duration && Number.isFinite(audio.duration)) patchItem(it.id, { duration: audio.duration }).catch(() => {});
});
audio.addEventListener('error', () => {
  if (!player.item) return;
  document.dispatchEvent(new CustomEvent('vault:toast', { detail: { msg: 'This file can’t play in the browser yet. Installing ffmpeg on the studio PC makes a playable copy.', kind: 'err' } }));
});
audio.volume = Number(localStorage.getItem('vault.volume') ?? 0.9);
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
      <div class="tx"><a href="#/item/${it.id}">${it.title}</a><span>${fmtDate(it.recordedOn)} · ${CATEGORIES[it.category] || ''}</span></div>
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
        <input type="range" min="0" max="1000" value="0" data-pl="seek" aria-label="Position">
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
  updateBar();
}

let dragging = false;
function updateBar() {
  const bar = document.getElementById('player');
  if (!bar || bar.hidden) return;
  const seek = $('[data-pl="seek"]', bar);
  if (seek && !dragging) seek.value = player.duration ? Math.round((player.time / player.duration) * 1000) : 0;
  const cur = $('[data-pl="cur"]', bar); if (cur) cur.textContent = fmtTime(player.time);
  const dur = $('[data-pl="dur"]', bar); if (dur) dur.textContent = fmtTime(player.duration);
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
  });
  bar.addEventListener('input', e => {
    const a = e.target.dataset.pl;
    if (a === 'seek') { dragging = true; const t = (e.target.value / 1000) * player.duration; $('[data-pl="cur"]', bar).textContent = fmtTime(t); }
    if (a === 'vol') { audio.volume = Number(e.target.value); localStorage.setItem('vault.volume', e.target.value); }
  });
  bar.addEventListener('change', e => {
    const a = e.target.dataset.pl;
    if (a === 'seek') { dragging = false; player.seek((e.target.value / 1000) * player.duration); }
    if (a === 'quality') player.setQuality(e.target.value);
  });
  // Space bar plays and pauses when you're not typing.
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || !player.item) return;
    if (e.target.closest('input, textarea, select, button, [contenteditable], video')) return;
    e.preventDefault();
    player.toggle();
  });
}
