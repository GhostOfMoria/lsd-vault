// The band's photo gallery, shared by the Gallery screen, song pages and Home:
// the list, sending photos, choosing photos for a song, and the photo viewer.
import { html, icon, toast, timeAgo, fmtDate, confirmDialog, debounce } from './ui.js';
import { store, api } from './store.js';
import { songs, songById, loadSongs, sortSongs, stageOf } from './songs.js';

export const photos = { list: [], at: -1 };
export const photoById = id => photos.list.find(p => p.id === id) || null;
export const thumbUrl = p => `/api/photos/${p.id}/thumb`;
export const viewUrl = p => `/api/photos/${p.id}/view`;
export const originalUrl = p => `/api/photos/${p.id}/original`;
// The photo to download: the JPEG the studio PC made from an iPhone photo, else the file as sent.
export const downloadUrl = p => `/api/photos/${p.id}/${p.jpg ? 'jpeg' : 'original'}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Loads the list. With `ifChanged`, only when the server says something changed since the last load.
export async function loadPhotos({ ifChanged = false } = {}) {
  if (ifChanged && photos.at >= 0 && (store.mine.photosAt ?? photos.at) === photos.at) return false;
  takePhotos(await api('GET', '/api/photos'));
  return true;
}
export function takePhotos(r) {
  photos.list = r.photos;
  photos.at = r.photosAt;
  store.mine.photosAt = r.photosAt;
  store.mine.photoCount = r.photos.length;
  store.emit('photos');
}
export async function photoCall(method, url, body) {
  const r = await api(method, url, body);
  takePhotos(r);
  return r;
}

// Newest first by the day it was taken, then by when it was added.
export const dayOf = p => p.takenOn || localDay(p.at);
const localDay = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const sortPhotos = list => [...list].sort((a, z) => dayOf(z).localeCompare(dayOf(a)) || z.at - a.at);
// The songs a photo is on.
export const songsWith = id => songs.list.filter(s => s.photoIds.includes(id));

// ---------- sending photos ----------
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif' };
const typeOf = f => (f.type && Object.values(TYPES).includes(f.type) ? f.type : TYPES[(f.name.split('.').pop() || '').toLowerCase()] || f.type || '');

// The day a photo was taken, from the camera's EXIF data in a JPEG. Null if it isn't there.
async function exifDate(file) {
  if (typeOf(file) !== 'image/jpeg') return null;
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    for (let o = 2; o + 10 < v.byteLength;) {
      const marker = v.getUint16(o), len = v.getUint16(o + 2);
      if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) { // "Exif"
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
        const find = (dir, tag) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12; return -1; };
        const str = e => { const n = u32(e + 4), at = n > 4 ? t + u32(e + 8) : e + 8; let s = ''; for (let i = 0; i < Math.min(n, 32); i++) s += String.fromCharCode(v.getUint8(at + i)); return s; };
        const ifd0 = t + u32(t + 4);
        let s = '';
        const sub = find(ifd0, 0x8769);
        if (sub >= 0) { const e = find(t + u32(sub + 8), 0x9003); if (e >= 0) s = str(e); } // when it was taken
        if (!s) { const e = find(ifd0, 0x0132); if (e >= 0) s = str(e); }                // when it was last changed
        const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s);
        return m && m[1] >= '1990' && m[2] >= '01' && m[2] <= '12' ? `${m[1]}-${m[2]}-${m[3]}` : null;
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      o += 2 + len;
    }
  } catch { /* not readable: fall back */ }
  return null;
}

// iPhone photos (HEIC/HEIF) go to the studio PC as they are, and it turns them into JPEGs.
const isHeif = f => ['image/heic', 'image/heif'].includes(typeOf(f));
const CANT_OPEN = new Error('cant-open');

// The browser makes the copies the Vault shows: up to 2048 pixels for looking at, and 640 for the
// grid. The original is kept exactly as it was.
async function prepare(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw CANT_OPEN; }
  const w = bmp.width, h = bmp.height;
  const copy = (max, q) => {
    const s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#111015';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', q));
  };
  const view = await copy(2048, 0.88), thumb = await copy(640, 0.8);
  bmp.close?.();
  if (!view || !thumb) throw new Error(`“${file.name}” couldn’t be prepared. Try another photo.`);
  return { w, h, view, thumb };
}

function send(body, meta, onProgress, onSent = () => {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/photos');
    x.setRequestHeader('X-Vault', '1');
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.setRequestHeader('X-Photo', encodeURIComponent(JSON.stringify(meta)));
    x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.upload.onload = () => onSent();
    x.onload = () => {
      let data = {};
      try { data = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status >= 200 && x.status < 300) resolve(data);
      else reject(new Error(data.error || 'The photo didn’t upload. Try again.'));
    };
    x.onerror = () => reject(new Error('Can’t reach the studio PC. Is the Vault running?'));
    x.send(body);
  });
}

// Sends photos one at a time. `songId` puts them on that song too.
// `progress({ i, n, name, frac, converting })` is called as it goes. Resolves to the new photos' ids.
// Photos the browser can't open (iPhone HEIC on a computer) are sent alone, and the studio PC makes the JPEGs.
export async function uploadPhotos(files, { songId = null, progress = () => {} } = {}) {
  const list = [...files].filter(f => /^image\//.test(typeOf(f)));
  const skipped = files.length - list.length;
  const ids = [], failed = [];
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    const at = (frac, converting = false) => progress({ i, n: list.length, name: f.name, frac, converting });
    at(0);
    try {
      if (f.size > 40e6) throw new Error(`“${f.name}” is over 40 MB.`);
      const takenOn = (await exifDate(f)) || (f.lastModified ? localDay(f.lastModified) : null);
      const base = { name: f.name, type: typeOf(f), takenOn, songId };
      let ready = null;
      if (!isHeif(f)) ready = await prepare(f).catch(e => { if (e !== CANT_OPEN) throw e; return null; });
      const r = ready
        ? await send(new Blob([f, ready.view, ready.thumb]), { ...base, w: ready.w, h: ready.h, parts: [f.size, ready.view.size, ready.thumb.size] }, at)
        : await send(f, { ...base, convert: true, parts: [f.size] }, frac => at(frac * 0.8), () => at(0.8, true));
      takePhotos(r);
      ids.push(r.photo.id);
    } catch (e) { failed.push(e.message); }
  }
  progress(null);
  if (songId && ids.length) await loadSongs().catch(() => {});
  if (skipped) toast(`${plural(skipped, 'file')} skipped: only photos go in the gallery.`, 'err');
  if (failed.length) toast(failed.length === 1 ? failed[0] : `${plural(failed.length, 'photo')} didn’t upload. ${failed[0]}`, 'err');
  return ids;
}

// A line that shows how sending is going. Updated in place, so nothing under a finger is redrawn.
export function uploadLine(el) {
  return st => {
    if (!st) { el.hidden = true; return; }
    el.hidden = false;
    el.querySelector('.ph-up-t').textContent = `${st.converting ? 'Turning into a JPEG' : 'Adding'} ${st.n > 1 ? `${st.i + 1} of ${st.n}: ` : ''}${st.name}`;
    el.querySelector('.ph-up-bar i').style.width = `${Math.round(((st.i + st.frac) / st.n) * 100)}%`;
  };
}
export const uploadLineHtml = id => html`<div class="ph-up" id="${id}" hidden role="status"><span class="spinner"></span><span class="ph-up-t"></span><span class="ph-up-bar"><i></i></span></div>`;

// A hidden file chooser that sends what was picked.
export function choosePhotos(onFiles) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.addEventListener('change', () => { if (input.files.length) onFiles([...input.files]); });
  input.click();
}

// ---------- choosing photos for a song ----------
// Tick photos from the gallery, or send new ones (those go on the song straight away).
// Resolves to the ids ticked, or null if canceled.
export function pickPhotos({ title, body = '', exclude = new Set(), songId = null }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'ppick-dialog';
    d.innerHTML = html`<h2>${title}</h2>${body ? html`<p>${body}</p>` : ''}
      <div class="ppick-bar">
        <label class="search"><span class="sr">Search</span>${icon('search', 16)}<input type="search" placeholder="Search captions and names"></label>
        <button type="button" class="btn" data-up>${icon('upload', 15)} Upload new</button>
      </div>
      ${uploadLineHtml('ppUp')}
      <div class="ppick" role="group" aria-label="Photos in the gallery"></div>
      <div class="acts"><span class="faint small ppick-n"></span><button class="btn ghost" type="button" value="no">Cancel</button><button class="btn primary" type="button" value="yes" disabled>Add photos</button></div>`.s;
    const grid = d.querySelector('.ppick'), q = d.querySelector('input[type="search"]'), ok = d.querySelector('[value="yes"]');
    const picked = new Set();
    let chosen = null, busy = false;
    const draw = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const pool = sortPhotos(photos.list.filter(p => !exclude.has(p.id)));
      const hits = pool.filter(p => words.every(w => [p.caption, p.name, p.byName, fmtDate(dayOf(p), { month: 'long', year: 'numeric' })].join(' ').toLowerCase().includes(w)));
      grid.innerHTML = !pool.length ? html`<p class="faint small ppick-none">${photos.list.length ? 'Every photo in the gallery is on this song already.' : 'The gallery is empty.'} Upload new photos to add them.</p>`.s
        : !hits.length ? html`<p class="faint small ppick-none">Nothing matches.</p>`.s
        : html`${hits.map(p => html`<button type="button" class="ppick-tile" data-pick="${p.id}" aria-pressed="${picked.has(p.id)}" title="${p.caption || p.name}">
            <img src="${thumbUrl(p)}" alt="${p.caption || 'Photo'}" loading="lazy" decoding="async"><span class="ppick-tick">${icon('check', 14)}</span></button>`)}`.s;
    };
    const count = () => {
      ok.disabled = !picked.size;
      ok.textContent = picked.size ? `Add ${plural(picked.size, 'photo')}` : 'Add photos';
    };
    draw();
    count();
    q.addEventListener('input', draw);
    const line = uploadLine(d.querySelector('#ppUp'));
    d.addEventListener('click', e => {
      const t = e.target.closest('[data-pick]');
      if (t) {
        const id = t.dataset.pick;
        if (picked.has(id)) picked.delete(id); else picked.add(id);
        t.setAttribute('aria-pressed', String(picked.has(id)));
        return count();
      }
      if (e.target.closest('[data-up]') && !busy) {
        return choosePhotos(async files => {
          busy = true;
          const ids = await uploadPhotos(files, { songId, progress: line });
          busy = false;
          if (!ids.length) return;
          // With a song, new photos are on it already: done, unless some gallery photos are ticked too.
          if (songId) { toast(`${plural(ids.length, 'photo')} added to the song.`); for (const id of ids) exclude.add(id); if (!picked.size) { chosen = []; d.close(); return; } }
          else for (const id of ids) picked.add(id);
          draw(); count();
        });
      }
      const v = e.target.closest('button')?.value;
      if (v === 'yes') { chosen = [...picked]; d.close(); }
      else if (v === 'no') d.close();
    });
    d.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    d.addEventListener('close', () => { resolve(chosen); d.remove(); });
    document.body.append(d);
    d.showModal();
    loadPhotos({ ifChanged: true }).then(changed => { if (changed) draw(); }).catch(() => {});
  });
}

// ---------- the photo viewer ----------
// Big photo, with arrows (and ← → keys, or a swipe) through `ids`. The caption and date can be
// changed here, and which songs it's on. With `songId`, it can also become that song's cover.
export function photoViewer(id, { ids = null, songId = null } = {}) {
  let cur = id;
  const order = () => (ids ? ids() : sortPhotos(photos.list).map(p => p.id)).filter(x => photoById(x));
  const d = document.createElement('dialog');
  d.className = 'pv-dialog';
  d.innerHTML = html`<div class="pv">
    <div class="pv-stage">
      <img class="pv-img" alt="">
      <button type="button" class="pv-nav prev" data-step="-1" aria-label="Previous photo">${icon('left', 22)}</button>
      <button type="button" class="pv-nav next" data-step="1" aria-label="Next photo">${icon('right', 22)}</button>
      <span class="pv-pos"></span>
    </div>
    <div class="pv-side">
      <div class="pv-top"><h2>Photo</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <div class="field"><label for="pvCap">Caption</label><textarea id="pvCap" rows="3" maxlength="500" placeholder="Who, where, what’s happening"></textarea></div>
      <div class="field"><label for="pvDay">Taken on</label><input id="pvDay" type="date"></div>
      <p class="pv-by faint small"></p>
      <div class="field"><span class="label">On songs</span><div class="pv-songs"></div>
        <select id="pvAdd" aria-label="Put it on a song"></select></div>
      <div class="pv-cover"></div>
      <div class="pv-acts">
        <a class="btn sm" id="pvDl">${icon('download', 15)} <span>Download</span></a>
        <button type="button" class="btn ghost sm danger-text" data-del>${icon('trash', 15)} Delete</button>
      </div>
      <p class="pv-orig faint small"></p>
      <span class="saved pv-saved" role="status"></span>
    </div>
  </div>`.s;
  const $ = s => d.querySelector(s);
  const cap = $('#pvCap'), day = $('#pvDay'), img = $('.pv-img');
  const saved = $('.pv-saved');
  const flashSaved = () => { saved.innerHTML = html`${icon('check', 13)} Saved`.s; clearTimeout(saved.t); saved.t = setTimeout(() => { saved.textContent = ''; }, 2000); };

  function draw(full = true) {
    const p = photoById(cur);
    if (!p) { toast('That photo is gone. Someone may have removed it.', 'err'); return d.close(); }
    const list = order(), at = list.indexOf(cur);
    if (full) {
      img.src = viewUrl(p);
      img.style.backgroundImage = `url("${thumbUrl(p)}")`;
      img.alt = p.caption || 'Photo';
      if (document.activeElement !== cap) cap.value = p.caption;
      day.value = p.takenOn || '';
      $('#pvDl').href = downloadUrl(p);
      $('#pvDl span').textContent = p.jpg ? 'Download JPEG' : 'Download original';
      $('.pv-orig').innerHTML = p.jpg ? html`Turned into a JPEG from an iPhone photo. <a href="${originalUrl(p)}">Download the iPhone file (${p.ext.slice(1).toUpperCase()})</a>`.s : '';
    }
    $('.pv-pos').textContent = list.length > 1 ? `${at + 1} of ${list.length}` : '';
    $('.prev').hidden = $('.next').hidden = list.length < 2;
    $('.pv-by').textContent = `Added by ${p.by === store.me.id ? 'you' : p.byName} ${timeAgo(p.at)}${p.name ? ` · ${p.name}` : ''}${p.w ? ` · ${p.w} × ${p.h}` : ''}`;
    const on = songsWith(p.id);
    $('.pv-songs').innerHTML = on.length ? html`${on.map(s => html`<span class="tchip tsong" data-c="${stageOf(s.stage).c}"><a href="#/songs/${s.id}">${icon('song', 13)}<span>${s.title}</span></a><button type="button" data-off="${s.id}" aria-label="Take it off ${s.title}" title="Take it off this song">${icon('x', 12)}</button></span>`)}`.s
      : html`<span class="faint small">Not on a song yet.</span>`.s;
    const left = songs.list.filter(s => !s.photoIds.includes(p.id));
    const add = $('#pvAdd');
    add.hidden = !left.length;
    add.innerHTML = html`<option value="">+ Put it on a song…</option>${sortSongs(left).map(s => html`<option value="${s.id}">${s.title}${s.stage === 'shelved' ? ' (shelved)' : ''}</option>`)}`.s;
    const song = songId && songById(songId);
    $('.pv-cover').innerHTML = !song || !song.photoIds.includes(p.id) ? ''
      : song.photoIds[0] === p.id ? html`<p class="pv-is-cover">${icon('star', 14)} The cover of “${song.title}”</p>`.s
      : html`<button type="button" class="btn sm" data-cover>${icon('star', 15)} Make it the song’s cover</button>`.s;
  }

  function step(n) {
    const list = order();
    if (list.length < 2) return;
    saveCap.flush();
    cur = list[(list.indexOf(cur) + n + list.length) % list.length];
    draw();
  }

  const saveCap = debounce(async () => {
    const p = photoById(cur);
    if (!p || cap.value.trim() === p.caption) return;
    try { await photoCall('PATCH', `/api/photos/${p.id}`, { caption: cap.value }); flashSaved(); }
    catch (e) { toast(e.message, 'err'); }
  }, 800);
  cap.addEventListener('input', () => saveCap());
  cap.addEventListener('blur', () => saveCap.flush());
  day.addEventListener('change', async () => {
    try { await photoCall('PATCH', `/api/photos/${cur}`, { takenOn: day.value || null }); flashSaved(); draw(false); }
    catch (e) { toast(e.message, 'err'); }
  });

  async function setSongs(songIds) {
    try { await api('PUT', `/api/photos/${cur}/songs`, { songIds }); await loadSongs(); flashSaved(); draw(false); }
    catch (e) { toast(e.message, 'err'); }
  }
  $('#pvAdd').addEventListener('change', e => {
    const v = e.target.value;
    if (v) setSongs([...songsWith(cur).map(s => s.id), v]);
  });

  d.addEventListener('click', async e => {
    if (e.target === d || e.target.closest('[data-close]')) return d.close();
    const st = e.target.closest('[data-step]');
    if (st) return step(Number(st.dataset.step));
    const off = e.target.closest('[data-off]');
    if (off) return setSongs(songsWith(cur).map(s => s.id).filter(x => x !== off.dataset.off));
    if (e.target.closest('a[href^="#/"]')) return d.close();
    if (e.target.closest('[data-cover]')) {
      const s = songById(songId);
      try { await api('PATCH', `/api/songs/${s.id}`, { photoIds: [cur, ...s.photoIds.filter(x => x !== cur)] }); await loadSongs(); toast('That’s the song’s cover now.'); draw(false); }
      catch (x) { toast(x.message, 'err'); }
      return;
    }
    if (e.target.closest('[data-del]')) {
      const on = songsWith(cur);
      if (!await confirmDialog({ title: 'Delete this photo?', body: `It leaves the gallery for everyone${on.length ? ` and comes off ${plural(on.length, 'song')}` : ''}. The studio PC keeps a copy in its trash.`, ok: 'Delete', danger: true })) return;
      const list = order(), next = list[list.indexOf(cur) + 1] || list[list.indexOf(cur) - 1];
      try {
        await photoCall('DELETE', `/api/photos/${cur}`);
        if (on.length) await loadSongs().catch(() => {});
        toast('Photo deleted.');
        if (next && photoById(next)) { cur = next; draw(); } else d.close();
      } catch (x) { toast(x.message, 'err'); }
    }
  });

  const onKey = e => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  };
  d.addEventListener('keydown', onKey);
  // A sideways swipe on the photo moves to the next one.
  let sx = null, sy = null;
  const stage = $('.pv-stage');
  stage.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
  stage.addEventListener('pointerup', e => {
    if (sx == null) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  });

  const unsub = store.subscribe(what => { if ((what === 'photos' || what === 'songs') && d.open) draw(false); });
  d.addEventListener('close', () => { saveCap.flush(); unsub(); d.remove(); });
  document.body.append(d);
  draw();
  d.showModal();
  $('[data-close]').focus();
  if (!songs.list.length) loadSongs().then(() => draw(false)).catch(() => {});
}
