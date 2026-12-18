// One recording: listen, mark moments, edit details, cut clips, publish.
import { html, icon, $, $$, fmtTime, fmtDate, fmtBytes, timeAgo, parseTime, waveColors, debounce, toast, confirmDialog, go, starBtn, shareBtn, ACCESS, CATEGORIES, PLATFORMS } from '../ui.js';
import { store, api, putItem, patchItem, syncSoon, refreshPosts, refreshItems, playCounter } from '../store.js';
import { player } from '../player.js';
import { folderOf, itemFolder, homeFolder, sessionFolder, folderOptions, newFolder } from '../folders.js';
import { openInLibrary } from './library.js';
import { fromPeaks, loadWave, drawWave } from '/fan/wave.js';

const PREVIEWS = [[30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [300, '5 minutes'], [600, '10 minutes']];
const DATE_FROM = { name: 'Read from the folder or file name.', file: 'Taken from the file’s date. Check it’s right.', manual: 'Set by hand.' };
const ACCESS_HELP = {
  off: 'Only band members can see or hear it.',
  free: 'Anyone on the fan app can play it, in standard quality.',
  members: 'Members get the full recording in hi-fi. Everyone else hears a preview.',
  sale: 'Fans can buy a hi-fi download. Everyone else hears a preview.'
};

export default function ItemView(root, route) {
  let item = store.byId(route.id);
  if (!item) {
    root.innerHTML = html`<div class="page"><a class="crumb" href="#/library">← Library</a><div class="empty"><h2>Not found</h2><p>This recording isn’t in the Vault any more.</p></div></div>`.s;
    return;
  }
  const isVideo = item.kind === 'video';
  // The waveform: the 200-value summary at once, then the detailed one when it has loaded.
  let wv = fromPeaks(item.peaks);
  let wvKey = '';
  function useDetailedWave() {
    const key = `${item.peaks}|${item.waveAt}`;
    if (key === wvKey) return;
    wvKey = key;
    if (!(item.waveAt > 0)) { wv = fromPeaks(item.peaks) || wv; return; }
    const url = `/api/items/${encodeURIComponent(item.id)}/wave?v=${item.waveAt}`;
    const got = loadWave(url, w => { if (w && wvKey === key) { wv = w; paint(); } });
    wv = got || fromPeaks(item.peaks) || wv;
  }
  let video = null;
  let timeEdited = false;

  root.innerHTML = html`<div class="page">
    <a class="crumb" id="back" href="#/library">← Library</a>
    <div class="title-row"><label class="sr" for="title">Title</label>
    <input class="title-input" id="title" value="${item.title}" maxlength="200">${starBtn(item.id, 22)}${shareBtn(item.id, 21)}</div>
    <div class="meta" id="meta"></div>
    <div class="item-grid">
      <div>
        <div class="stage">
          ${isVideo ? html`<video id="video" controls playsinline preload="metadata"></video><div class="wave-wrap" id="wave" style="height:64px;margin-top:14px" hidden><canvas></canvas></div>` : html`<div class="wave-wrap" id="wave" role="slider" tabindex="0" aria-label="Position in the recording" aria-valuemin="0"><canvas></canvas></div>`}
          <div class="controls">
            ${isVideo ? '' : html`<button class="play-btn big" id="bigPlay" aria-label="Play">${icon('play', 22)}</button>`}
            <span class="time num"><b id="cur">0:00</b> / <span id="dur">${fmtTime(item.duration)}</span></span>
            <span class="spacer"></span>
            ${isVideo ? html`<select id="vq" aria-label="Video quality" style="width:auto"><option value="best">Best quality</option><option value="saver">Data saver</option></select>` : ''}
            <span id="qualityPill"></span>
          </div>
        </div>
        <div class="card moments">
          <div class="card-head"><div><h2>Moments</h2><p>Mark the good parts so the band can find them later.</p></div></div>
          <form class="moment-add" id="momentForm">
            <label class="sr" for="mt">Time</label><input id="mt" type="text" inputmode="numeric" class="num" value="0:00" aria-label="Time">
            <label class="sr" for="mx">What happens here</label><input id="mx" type="text" maxlength="300" placeholder="What happens here? (bass drops in, great solo…)">
            <button class="btn">${icon('pin', 15)} Add</button>
          </form>
          <div id="moments"></div>
        </div>
        <section class="card">
          <div class="card-head"><h2>Details</h2><span class="saved" id="saved"></span></div>
          <div class="fields">
            <div class="row-2">
              <div class="field"><label for="date">Recorded on</label><input id="date" type="date" value="${item.recordedOn}"></div>
              <div class="field"><label for="cat">Kind</label><select id="cat">${Object.entries(CATEGORIES).map(([v, l]) => html`<option value="${v}" ${item.category === v ? 'selected' : ''}>${l}</option>`)}</select></div>
            </div>
            <span class="hint faint small" id="dateHint">${DATE_FROM[item.dateFrom] || ''}</span>
            <div class="field"><label for="fold">Folder</label>
              <div class="fold-pick"><select id="fold"></select><button class="btn" type="button" id="foldNew">${icon('plus', 15)} New folder</button></div>
            </div>
            <div class="field"><label for="tags">Tags</label><input id="tags" type="text" value="${item.tags.join(', ')}" placeholder="groove, spacey, new song idea"><span class="hint">Separate with commas.</span></div>
            <div class="field"><label for="notes">Notes</label><textarea id="notes" maxlength="5000" placeholder="Who played what, the vibe, ideas to work on…">${item.notes}</textarea></div>
          </div>
        </section>
        <section class="card" id="filesCard"></section>
      </div>
      <div>
        <section class="card" id="fanCard"></section>
        <section class="card" id="shareCard"></section>
        <section class="card" id="clipCard"></section>
        <section class="card">
          <div class="card-head"><div><h2>Remove</h2><p>Moves the file to the Vault’s trash folder on the studio PC. Nothing is erased.</p></div></div>
          <button class="btn danger" id="trash">${icon('trash', 15)} Move to trash</button>
        </section>
      </div>
    </div>
  </div>`.s;

  const saved = $('#saved', root);
  const showSaved = () => { saved.innerHTML = html`${icon('check', 13)} Saved`.s; clearTimeout(showSaved.t); showSaved.t = setTimeout(() => { saved.textContent = ''; }, 2500); };
  async function save(body) {
    try { item = await patchItem(item.id, body); showSaved(); renderLive(); return true; }
    catch (e) { toast(e.message, 'err'); return false; }
  }

  // ---------- playback ----------
  const isCurrent = () => player.item?.id === item.id;
  const now = () => (isVideo ? video?.currentTime || 0 : isCurrent() ? player.time : 0);
  const length = () => (isVideo ? (Number.isFinite(video?.duration) ? video.duration : item.duration) : isCurrent() ? player.duration : item.duration) || 0;
  const wave = $('#wave', root);
  const canvas = wave?.querySelector('canvas');

  let selected = null;  // the moment picked on the waveform, the bar or the list
  let marksKey = '';    // the markers are only rebuilt when the moments change, not on every tick
  let scrub = null;     // { id, p } while a finger or mouse drags along the waveform
  function paint() {
    if (!canvas || wave.hidden) return;
    const len = length();
    // Full color until it plays; then the part still to come is dimmer.
    const active = scrub != null || (isVideo ? !!video && video.currentTime > 0 : isCurrent());
    drawWave(canvas, wv, { progress: scrub != null ? scrub.p : active && len ? now() / len : null, colors: waveColors() });
    const key = `${Math.round(len)}|${selected}|${item.moments.map(m => `${m.id}@${m.t}`).join(',')}`;
    if (key !== marksKey) {
      marksKey = key;
      wave.querySelectorAll('.mk').forEach(m => m.remove());
      if (len) for (const m of item.moments) {
        if (m.t > len) continue;
        const mk = document.createElement('button');
        mk.type = 'button';
        mk.tabIndex = -1;  // the list below has the same jumps for the keyboard
        mk.className = m.id === selected ? 'mk on' : 'mk';
        mk.dataset.mk = m.id;
        mk.style.left = `${(m.t / len) * 100}%`;
        mk.title = `${fmtTime(m.t)}  ${m.text}`;
        mk.setAttribute('aria-label', `Moment at ${fmtTime(m.t)}: ${m.text}`);
        wave.append(mk);
      }
    }
    if (!isVideo) { wave.setAttribute('aria-valuemax', String(Math.round(len))); wave.setAttribute('aria-valuenow', String(Math.round(now()))); wave.setAttribute('aria-valuetext', `${fmtTime(now())} of ${fmtTime(len)}`); }
  }
  function tick() {
    $('#cur', root).textContent = fmtTime(scrub ? scrub.p * length() : now());
    $('#dur', root).textContent = fmtTime(length());
    if (!timeEdited && document.activeElement !== $('#mt', root)) $('#mt', root).value = fmtTime(now());
    const bp = $('#bigPlay', root);
    if (bp) {
      const playing = isCurrent() && player.playing;
      if (bp.dataset.state !== String(playing)) { bp.dataset.state = String(playing); bp.innerHTML = icon(playing ? 'pause' : 'play', 22).s; bp.setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
    }
    paint();
  }
  function seekTo(t) {
    if (isVideo) { if (video) video.currentTime = t; return; }
    if (isCurrent()) player.seek(t); else player.play(item, { at: t });
  }
  // Picking a moment jumps to it and highlights its note in the list.
  function selectMoment(id, { seek = true } = {}) {
    const m = item.moments.find(x => x.id === id);
    if (!m) return;
    selected = id;
    if (seek) seekTo(m.t);
    let row = null;
    for (const el of root.querySelectorAll('.moment')) {
      const on = el.dataset.id === id;
      el.classList.toggle('on', on);
      el.classList.remove('flash');
      if (on) row = el;
    }
    if (row) {
      void row.offsetWidth;  // restart the flash animation
      row.classList.add('flash');
      row.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    paint();
  }
  const onBarMoment = e => { if (e.detail.itemId === item.id) selectMoment(e.detail.momentId, { seek: false }); };
  document.addEventListener('vault:moment', onBarMoment);

  if (wave) {
    // Tap to jump, or drag along the waveform; the jump happens when you let go.
    // Up-and-down finger moves still scroll the page (touch-action: pan-y in the CSS).
    const fraction = x => { const r = wave.getBoundingClientRect(); return r.width ? Math.min(1, Math.max(0, (x - r.left) / r.width)) : 0; };
    wave.addEventListener('pointerdown', e => {
      if (e.target.closest('.mk') || e.button > 0 || !length()) return;
      try { wave.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      scrub = { id: e.pointerId, p: fraction(e.clientX) };
      wave.classList.add('scrubbing');
      tick();
    });
    wave.addEventListener('pointermove', e => {
      if (!scrub || e.pointerId !== scrub.id) return;
      scrub.p = fraction(e.clientX);
      tick();
    });
    const release = e => {
      if (!scrub || e.pointerId !== scrub.id) return;
      const { p } = scrub;
      scrub = null;
      wave.classList.remove('scrubbing');
      if (e.type === 'pointerup') seekTo(p * length());
      tick();
    };
    wave.addEventListener('pointerup', release);
    wave.addEventListener('pointercancel', release);
    wave.addEventListener('click', e => {
      const mk = e.target.closest('.mk');
      if (mk) return selectMoment(mk.dataset.mk);
      // Not loaded yet (no length to aim at): just start playing.
      if (!length() && !isVideo) player.play(item);
    });
    wave.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { e.preventDefault(); seekTo(now() + 5); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); seekTo(Math.max(0, now() - 5)); }
    });
  }
  $('#bigPlay', root)?.addEventListener('click', () => player.toggle(item));

  if (isVideo) {
    video = $('#video', root);
    const q = localStorage.getItem('vault.quality') || 'best';
    $('#vq', root).value = q;
    const setSrc = (quality, keepTime) => {
      const t = keepTime ? video.currentTime : 0;
      const wasPlaying = !video.paused;
      video.src = `/media/${item.id}/play?q=${quality}`;
      if (item.files.poster) video.poster = `/media/${item.id}/poster`;
      if (t) video.addEventListener('loadedmetadata', () => { video.currentTime = t; if (wasPlaying) video.play().catch(() => {}); }, { once: true });
    };
    setSrc(q, false);
    $('#vq', root).addEventListener('change', e => { localStorage.setItem('vault.quality', e.target.value); setSrc(e.target.value, true); });
    video.addEventListener('play', () => document.dispatchEvent(new CustomEvent('vault:video-start')));
    // Videos count as plays too, the same way as the listening bar.
    const plays = playCounter();
    plays.start(item.id);
    video.addEventListener('timeupdate', () => { if (!video.paused) plays.tick(video.currentTime, length()); });
    video.addEventListener('seeking', () => plays.seeked());
    video.addEventListener('ended', () => plays.again());
    for (const ev of ['timeupdate', 'seeked', 'loadedmetadata']) video.addEventListener(ev, tick);
    video.addEventListener('loadedmetadata', () => { if (!item.duration && Number.isFinite(video.duration)) patchItem(item.id, { duration: video.duration }).catch(() => {}); });
    video.addEventListener('error', () => { if (video.error) toast('This video can’t play in the browser yet. Installing ffmpeg on the studio PC makes a playable copy.', 'err'); });
    if (route.query.get('play')) video.play().catch(() => {});
    if (wv) wave.hidden = false;
  }
  document.addEventListener('vault:audio-start', pauseVideo);
  function pauseVideo() { video?.pause(); }

  // ---------- moments ----------
  function renderMoments() {
    $('#moments', root).innerHTML = item.moments.length ? html`${item.moments.map(m => html`<div class="moment ${m.id === selected ? 'on' : ''}" data-id="${m.id}">
      <button class="at num" data-seek="${m.t}" aria-label="Jump to ${fmtTime(m.t)}">${fmtTime(m.t)}</button>
      <span>${m.text}<span class="by">${m.byName}</span></span>
      <button class="icon-btn" data-del-moment="${m.id}" aria-label="Delete this moment">${icon('x', 15)}</button>
    </div>`)}`.s : html`<p class="faint small">No moments yet. Play the recording and add one when something good happens.</p>`.s;
  }
  $('#mt', root).addEventListener('input', () => { timeEdited = true; });
  $('#momentForm', root).addEventListener('submit', async e => {
    e.preventDefault();
    const t = parseTime($('#mt', root).value);
    const text = $('#mx', root).value.trim();
    if (!Number.isFinite(t)) return toast('Use a time like 12:30.', 'err');
    if (!text) return $('#mx', root).focus();
    try {
      const { item: it } = await api('POST', `/api/items/${item.id}/moments`, { t, text });
      item = it; putItem(it);
      $('#mx', root).value = '';
      timeEdited = false;
      renderMoments(); paint();
    } catch (err) { toast(err.message, 'err'); }
  });

  // ---------- fan app ----------
  function renderFan() {
    const a = item.fan.access;
    const gated = a === 'members' || a === 'sale';
    const hasPreview = !!item.files.preview;
    const canPreview = item.kind === 'audio' && /\.(wav|wave)$/i.test(item.files.original.path) || !!store.system?.tools?.ffmpeg;
    const hifi = item.files.hifi?.label || (item.kind === 'audio' ? item.quality?.audio : item.quality?.video);
    $('#fanCard', root).innerHTML = html`
      <div class="card-head"><div><h2>Fan app</h2><p>${a === 'off' ? 'Private to the band.' : `On the fan app since ${new Date(item.fan.publishedAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.`}</p></div><span class="pf-dot pf-fan" aria-hidden="true"></span></div>
      <div class="access" role="radiogroup" aria-label="Who can play this on the fan app">
        ${Object.entries(ACCESS).map(([v, x]) => html`<label><input type="radio" name="access" value="${v}" ${a === v ? 'checked' : ''}><span><b>${v === 'off' ? 'Band only' : x.label.replace(' on fan app', '')}</b><span>${ACCESS_HELP[v]}</span></span></label>`)}
      </div>
      ${gated ? html`<div class="fields" style="margin-top:14px">
        <div class="row-2">
          <div class="field"><label for="pv">Free preview</label><select id="pv"><option value="0" ${!item.fan.previewSec ? 'selected' : ''}>No preview</option>${PREVIEWS.map(([s, l]) => html`<option value="${s}" ${item.fan.previewSec === s ? 'selected' : ''}>First ${l}</option>`)}</select></div>
          ${a === 'sale' ? html`<div class="field"><label for="price">Price (USD)</label><input id="price" type="number" min="0.5" max="1000" step="0.5" value="${item.fan.price ?? ''}" placeholder="7.00"></div>` : ''}
        </div>
        <span class="small ${hasPreview ? 'muted' : 'faint'}">${item.fan.previewSec ? (hasPreview ? html`${icon('check', 13)} Preview ready (${fmtTime(item.files.preview.sec)})` : canPreview ? html`<span class="spinner"></span> Making the preview…` : 'Install ffmpeg on the studio PC to make previews of this kind of file.') : 'Fans who aren’t members won’t hear any of it.'}</span>
      </div>` : ''}
      ${a !== 'off' ? html`<div style="margin-top:14px;display:grid;gap:10px">
        <label class="switch"><span><b class="small">Feature on the fan home screen</b><br><span class="faint small">Only one recording is featured at a time.</span></span><input type="checkbox" id="feat" ${item.fan.featured ? 'checked' : ''}></label>
        ${hifi ? html`<div class="notice">${icon('hifi', 16)}<span>${gated ? 'Members get' : 'Hi-fi version'}: <b>${hifi}</b>${item.files.listen ? html`. Standard: ${item.files.listen.label}` : ''}.</span></div>` : ''}
        ${gated ? html`<p class="faint small">Fan sign-in and payments are the next build step. Until then the fan app plays only the preview.</p>` : ''}
      </div>` : ''}`.s;
  }
  $('#fanCard', root).addEventListener('change', async e => {
    if (e.target.name === 'access') {
      const access = e.target.value;
      const body = { access };
      if ((access === 'members' || access === 'sale') && item.fan.previewSec == null) body.previewSec = 300;
      if (await save({ fan: body })) toast(access === 'off' ? 'Now private to the band.' : `On the fan app: ${ACCESS[access].label.replace(' on fan app', '').toLowerCase()}.`);
      renderFan();
      checkPreviewSoon();
    }
    if (e.target.id === 'pv') { await save({ fan: { previewSec: Number(e.target.value) } }); renderFan(); checkPreviewSoon(); }
    if (e.target.id === 'price') { await save({ fan: { price: e.target.value } }); }
    if (e.target.id === 'feat') { await save({ fan: { featured: e.target.checked } }); }
  });

  // Previews are made in the background; look again shortly.
  function checkPreviewSoon() {
    for (const ms of [1200, 4000, 10000]) setTimeout(() => refreshItems().catch(() => {}), ms);
  }

  // ---------- share to platforms ----------
  function renderShare() {
    const posts = store.posts.filter(p => p.itemId === item.id);
    const state = pf => {
      const ps = posts.filter(p => p.platform === pf);
      const open = ps.find(p => p.status !== 'posted');
      if (open) return { id: open.id, text: open.status === 'ready' ? 'Ready to post' : 'Draft' };
      if (ps.length) return { id: ps[0].id, text: 'Posted' };
      return { id: null, text: 'Start a post' };
    };
    $('#shareCard', root).innerHTML = html`
      <div class="card-head"><div><h2>Share to platforms</h2><p>${isVideo ? 'Prepare a post with the file and a caption that points to the full jam.' : 'These platforms need video. Share a video or clip from this session instead.'}</p></div></div>
      <div class="platforms">
        ${Object.entries(PLATFORMS).map(([k, p]) => { const s = state(k); return html`<button class="platform-btn" data-pf="${k}" data-post="${s.id || ''}" ${isVideo ? '' : 'disabled'}><span class="pf-dot pf-${k}" aria-hidden="true">${p.short}</span><span><b>${p.label}</b><span>${s.text}</span></span></button>`; })}
      </div>`.s;
  }
  $('#shareCard', root).addEventListener('click', async e => {
    const b = e.target.closest('[data-pf]');
    if (!b || b.disabled) return;
    try {
      let id = b.dataset.post;
      if (!id) { const { post } = await api('POST', '/api/posts', { itemId: item.id, platform: b.dataset.pf }); id = post.id; await refreshPosts(); }
      go(`#/publish?post=${id}`);
    } catch (err) { toast(err.message, 'err'); }
  });

  // ---------- clips ----------
  function renderClip() {
    const wav = item.kind === 'audio' && /\.(wav|wave)$/i.test(item.files.original.path);
    const can = wav || !!store.system?.tools?.ffmpeg;
    $('#clipCard', root).innerHTML = html`
      <div class="card-head"><div><h2>Make a clip</h2><p>Cut a short piece to share. The clip becomes its own recording in the Library.</p></div></div>
      <form class="fields" id="clipForm">
        <div class="row-2">
          <div class="field"><label for="cs">Start</label><input id="cs" class="num" type="text" value="${fmtTime(now())}"></div>
          <div class="field"><label for="ce">End</label><input id="ce" class="num" type="text" value="${fmtTime(Math.min(now() + 60, length() || now() + 60))}"></div>
        </div>
        <button type="button" class="btn ghost sm" id="useNow" style="justify-self:start">${icon('pin', 14)} Start at the current position</button>
        <div class="field"><label for="ct">Clip title</label><input id="ct" type="text" maxlength="200" placeholder="${item.title} (clip)"></div>
        ${isVideo ? html`<label class="switch"><span><b class="small">Vertical 9:16</b><br><span class="faint small">For TikTok, Reels and Shorts. Crops the middle of the frame.</span></span><input type="checkbox" id="cv"></label>` : ''}
        <button class="btn" ${can && item.status === 'ready' ? '' : 'disabled'}>${icon('scissors', 15)} Cut clip</button>
        ${can ? '' : html`<p class="faint small">Cutting this kind of file needs ffmpeg on the studio PC. See Settings.</p>`}
      </form>`.s;
  }
  $('#clipCard', root).addEventListener('click', e => {
    if (e.target.closest('#useNow')) {
      $('#cs', root).value = fmtTime(now());
      $('#ce', root).value = fmtTime(Math.min(now() + 60, length() || now() + 60));
    }
  });
  $('#clipCard', root).addEventListener('submit', async e => {
    e.preventDefault();
    const start = parseTime($('#cs', root).value), end = parseTime($('#ce', root).value);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return toast('Use times like 1:05:30 or 12:30.', 'err');
    try {
      const { item: clip } = await api('POST', `/api/items/${item.id}/clip`, { start, end, title: $('#ct', root).value, vertical: !!$('#cv', root)?.checked });
      putItem(clip);
      syncSoon();
      toast(`Cutting “${clip.title}”. It’s in the Library.`);
    } catch (err) { toast(err.message, 'err'); }
  });

  // ---------- files and status ----------
  function renderFiles() {
    const f = item.files;
    const row = (label, ref, variant, extra) => ref ? html`<div class="file"><span class="fi"><b>${label}</b><span>${[extra, fmtBytes(ref.size)].filter(Boolean).join(' · ')}</span></span><a class="btn sm" href="/media/${item.id}/${variant}?download=1" download>${icon('download', 14)} Download</a></div>` : '';
    const busy = item.status === 'queued' || item.status === 'processing';
    $('#filesCard', root).innerHTML = html`
      <div class="card-head"><div><h2>Files</h2><p>The original is never changed.</p></div>${busy ? '' : html`<button class="btn ghost sm" id="reprocess" title="Read the file again and remake the copies">${icon('refresh', 14)} Redo</button>`}</div>
      ${busy ? html`<div class="notice" style="margin-bottom:10px"><span class="spinner"></span><span>${item.statusNote || 'Processing…'}</span></div>` : ''}
      ${item.status === 'error' ? html`<div class="notice warn" style="margin-bottom:10px">${icon('info', 16)}<span><b>Something went wrong.</b> ${item.statusNote}</span></div>` : ''}
      ${item.status === 'ready' && item.statusNote ? html`<div class="notice warn" style="margin-bottom:10px">${icon('info', 16)}<span>${item.statusNote}</span></div>` : ''}
      <div class="files">
        ${row('Original', f.original, 'original', [f.original.name, item.kind === 'audio' ? item.quality?.audio : item.quality?.video].filter(Boolean).join(' · '))}
        ${row('Hi-fi copy', f.hifi, 'hifi', f.hifi?.label)}
        ${row('Standard copy', f.listen, 'listen', f.listen?.label)}
        ${row('Fan preview', f.preview, 'preview', f.preview ? `first ${fmtTime(f.preview.sec)}` : '')}
      </div>`.s;
    const qp = $('#qualityPill', root);
    const label = f.hifi?.label || (item.kind === 'audio' ? item.quality?.audio : item.quality?.video);
    qp.innerHTML = label ? html`<span class="pill hifi" title="Quality of the best version">${icon('hifi', 13)}${label}</span>`.s : '';
  }
  $('#filesCard', root).addEventListener('click', async e => {
    if (!e.target.closest('#reprocess')) return;
    try { const { item: it } = await api('POST', `/api/items/${item.id}/reprocess`); item = it; putItem(it); syncSoon(); renderFiles(); }
    catch (err) { toast(err.message, 'err'); }
  });

  function renderMeta() {
    $('#meta', root).innerHTML = html`
      <span>${icon(isVideo ? 'film' : 'wave', 15)}${isVideo ? 'Video' : 'Audio'}${item.video ? ` · ${item.video.width}×${item.video.height}` : ''}</span>
      <span class="date">${fmtDate(item.recordedOn, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
      ${item.duration ? html`<span>${fmtTime(item.duration)}</span>` : ''}
      <span>Added by ${item.createdByName} · ${timeAgo(item.createdAt)}</span>
      ${item.parentId && store.byId(item.parentId) ? html`<span>Clip from <a href="#/item/${item.parentId}">${store.byId(item.parentId).title}</a></span>` : ''}`.s;
  }

  // Parts that change on their own (processing, other band members) re-render here.
  // Form fields are left alone so nobody loses what they're typing.
  function renderLive() {
    renderMeta(); renderFan(); renderShare(); renderFiles(); renderMoments();
    if (!$('#clipCard form', root) || item.status !== root.dataset.lastStatus) renderClip();
    root.dataset.lastStatus = item.status;
    useDetailedWave();
    if (wv && wave) wave.hidden = false;
    $('#dateHint', root).textContent = DATE_FROM[item.dateFrom] || '';
    renderFolder();
    tick();
  }

  // The back link and the Folder menu follow the folder the recording is in.
  // A session folder lives inside its session, so the back link opens that session.
  let foldKey = '';
  function renderFolder() {
    const fid = itemFolder(item), home = homeFolder(item);
    const back = $('#back', root);
    back.href = home ? `#/library/${home}` : '#/library';
    back.textContent = `← ${home ? folderOf(home).name : 'Library'}`;
    const sel = $('#fold', root);
    const key = JSON.stringify([fid, item.recordedOn, store.folders]);
    if (key === foldKey || document.activeElement === sel) return;
    foldKey = key;
    sel.innerHTML = folderOptions(fid, 'Library (no folder)', item.recordedOn).s;
  }
  $('#back', root).addEventListener('click', () => openInLibrary(item.recordedOn, sessionFolder(item)?.id));

  // ---------- details ----------
  const title = $('#title', root);
  title.addEventListener('keydown', e => { if (e.key === 'Enter') title.blur(); if (e.key === 'Escape') { title.value = item.title; title.blur(); } });
  title.addEventListener('change', () => { if (title.value.trim() && title.value.trim() !== item.title) save({ title: title.value }); else title.value = item.title; });
  $('#date', root).addEventListener('change', e => { if (e.target.value) save({ recordedOn: e.target.value }); });
  $('#cat', root).addEventListener('change', e => save({ category: e.target.value }));
  $('#fold', root).addEventListener('change', e => { e.target.blur(); save({ folderId: e.target.value || null }); });
  $('#foldNew', root).addEventListener('click', async () => {
    // The new folder goes next to where the recording is now, and the recording moves into it.
    const f = await newFolder(homeFolder(item));
    if (f && await save({ folderId: f.id })) toast(`Moved to “${f.name}”.`);
  });
  $('#tags', root).addEventListener('change', e => save({ tags: e.target.value }));
  const saveNotes = debounce(() => save({ notes: $('#notes', root).value }), 900);
  $('#notes', root).addEventListener('input', saveNotes);
  $('#notes', root).addEventListener('blur', () => { if ($('#notes', root).value !== item.notes) saveNotes.flush(); });

  root.addEventListener('click', async e => {
    const s = e.target.closest('[data-seek]');
    if (s) { const mo = s.closest('.moment[data-id]'); if (mo) selectMoment(mo.dataset.id); else seekTo(Number(s.dataset.seek)); }
    const d = e.target.closest('[data-del-moment]');
    if (d) {
      try { const { item: it } = await api('DELETE', `/api/items/${item.id}/moments/${d.dataset.delMoment}`); item = it; putItem(it); renderMoments(); paint(); }
      catch (err) { toast(err.message, 'err'); }
    }
    if (e.target.closest('#trash')) {
      const ok = await confirmDialog({ title: `Move “${item.title}” to the trash?`, body: 'It leaves the Library and the fan app. The file stays in the Vault’s trash folder on the studio PC, so it can be brought back by hand.', ok: 'Move to trash', danger: true });
      if (!ok) return;
      try {
        if (isCurrent()) player.pause();
        await api('DELETE', `/api/items/${item.id}`);
        store.items = store.items.filter(i => i.id !== item.id);
        store.emit('items');
        toast('Moved to the trash.');
        go('#/library');
      } catch (err) { toast(err.message, 'err'); }
    }
  });

  renderLive();
  // Links from Home (Band notes, Notifications) open at a note: ?m=<moment id> or ?notes=1.
  const wantMoment = route.query.get('m');
  if (wantMoment) requestAnimationFrame(() => {
    if (item.moments.some(m => m.id === wantMoment)) selectMoment(wantMoment, { seek: false });
    else toast('That note was deleted.', 'err');
  });
  if (route.query.get('notes')) requestAnimationFrame(() => {
    const n = $('#notes', root);
    n.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    n.classList.add('flash');
  });
  const ro = new ResizeObserver(() => paint());
  window.addEventListener('vault:colors', paint);
  if (wave) ro.observe(wave);
  const unplay = player.on(tick);
  const unsub = store.subscribe(what => {
    if (what === 'posts') return renderShare();
    if (what === 'system') { renderClip(); renderFan(); return; }
    const fresh = store.byId(item.id);
    if (fresh && fresh !== item) { item = fresh; renderLive(); }
  });
  return {
    destroy() {
      unplay(); unsub(); ro.disconnect();
      document.removeEventListener('vault:audio-start', pauseVideo);
      document.removeEventListener('vault:moment', onBarMoment);
      window.removeEventListener('vault:colors', paint);
      if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    }
  };
}
