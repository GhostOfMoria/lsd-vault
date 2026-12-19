// Songs: what the band is writing. #/songs lists them by stage; #/songs/<id> is one song's page,
// with its stage, tempo (and a tap-tempo button), key, time signature, doc link, recordings, photos
// from the gallery (the first is the cover), tasks and notes.
// #/songs/<id>?n=<note id> highlights one note (notifications and Band notes link here).
import { html, icon, $, $$, toast, go, timeAgo, fmtDate, fmtTime, initials, idColor, confirmDialog, promptDialog, debounce } from '../ui.js';
import { store } from '../store.js';
import { player } from '../player.js';
import { pickRecording } from '../pickers.js';
import { tasks, loadTasks, groups, taskRow, taskClick, taskDialog } from '../tasks.js';
import { STAGES, stageOf, songs, songById, loadSongs, songCall, bpmText, factsOf, sortSongs } from '../songs.js';
import { photoById, loadPhotos, thumbUrl, pickPhotos, photoViewer, uploadPhotos, uploadLine, uploadLineHtml } from '../photos.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const KEYS = ['C', 'C♯', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const KEY_LIST = [...KEYS.map(k => `${k} major`), ...KEYS.map(k => `${k} minor`), 'D dorian', 'E phrygian', 'A dorian', 'G mixolydian', 'B locrian'];
const METERS = ['4/4', '3/4', '6/8', '12/8', '5/4', '7/8', '7/4', '9/8', '2/4', 'Changes'];

export default function SongsRoute(root, route) {
  return route.id ? SongPage(root, route) : SongList(root, route);
}

// ---------- a new song ----------
function newSongDialog() {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'task-dialog';
    d.innerHTML = html`<form method="dialog" novalidate>
      <h2>New song</h2>
      <div class="fields">
        <div class="field"><label for="ns-t">Name</label><input id="ns-t" type="text" maxlength="120" placeholder="A working title is fine"></div>
        <div class="field"><span class="label" id="ns-sl">Where it’s at</span>
          <div class="stage-pick" role="radiogroup" aria-labelledby="ns-sl">${STAGES.filter(s => s.id !== 'shelved').map((s, i) => html`<label class="stage-opt" data-c="${s.c}"><input type="radio" name="ns-s" value="${s.id}" ${i === 0 ? 'checked' : ''}><span><b>${s.name}</b><small>${s.hint}</small></span></label>`)}</div></div>
      </div>
      <p class="err-text" role="alert"></p>
      <div class="acts"><button type="button" class="btn ghost" data-no>Cancel</button><button class="btn primary">Add song</button></div>
    </form>`.s;
    const err = d.querySelector('.err-text');
    let made = null, busy = false;
    d.querySelector('[data-no]').addEventListener('click', () => d.close());
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const title = d.querySelector('#ns-t').value.trim();
      if (!title) { err.textContent = 'Give the song a name. A working title is fine.'; return d.querySelector('#ns-t').focus(); }
      busy = true;
      try { made = (await songCall('POST', '/api/songs', { title, stage: d.querySelector('[name="ns-s"]:checked').value })).song; d.close(); }
      catch (x) { err.textContent = x.message; }
      busy = false;
    });
    d.addEventListener('close', () => { resolve(made); d.remove(); });
    document.body.append(d);
    d.showModal();
    d.querySelector('#ns-t').focus();
  });
}
async function addSong() {
  const s = await newSongDialog();
  if (s) go(`#/songs/${s.id}`);
}

// A song's cover: its first photo still in the gallery.
const coverOf = s => s.photoIds.map(photoById).find(Boolean) || null;

// ---------- #/songs ----------
function SongList(root) {
  let ready = false, q = '', showShelved = false, drawn = '';
  root.innerHTML = html`<div class="page songs-page">
    <div class="page-head">
      <div><h1>Songs</h1><p>What the band is writing. Each song keeps its tempo, key, doc, recordings, notes and tasks in one place.</p></div>
      <div class="head-acts"><button class="btn primary" id="sNew">${icon('plus', 16)} New song</button></div>
    </div>
    <div class="toolbar" id="sbar" hidden><label class="search"><span class="sr">Search songs</span>${icon('search', 16)}<input type="search" id="sq" placeholder="Search names, keys and notes"></label></div>
    <div id="slist"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
  </div>`.s;

  const openTasks = id => tasks.list.filter(t => !t.done && t.songId === id).length;
  function card(s) {
    const st = stageOf(s.stage), facts = factsOf(s), n = openTasks(s.id), cover = coverOf(s);
    return html`<a class="scard ${cover ? 'has-cover' : ''}" href="#/songs/${s.id}" data-c="${st.c}">
      ${cover ? html`<img class="sc-cover" src="${thumbUrl(cover)}" alt="" loading="lazy" decoding="async">` : ''}
      <b class="sc-t">${s.title}</b>
      <span class="sc-facts ${facts.length ? '' : 'faint'}">${facts.length ? facts.join(' · ') : 'No tempo or key yet'}</span>
      <span class="sc-meta">
        <span title="Open tasks" class="${n ? 'on' : ''}">${icon('tasks', 14)}${n}</span>
        <span title="Notes">${icon('note', 14)}${s.notes.length}</span>
        <span title="Recordings">${icon('wave', 14)}${s.itemIds.length}</span>
        ${s.photoIds.length ? html`<span title="Photos">${icon('image', 14)}${s.photoIds.length}</span>` : ''}
        ${s.docUrl ? html`<span title="Has a doc" class="on">${icon('doc', 14)}Doc</span>` : ''}
      </span>
      <span class="sc-up">Changed ${timeAgo(s.updatedAt)}${s.updatedByName ? ` by ${s.updatedBy === store.me.id ? 'you' : s.updatedByName}` : ''}</span>
    </a>`;
  }

  function render() {
    if (!ready) return;
    $('#sbar', root).hidden = songs.list.length < 6;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = s => words.every(w => [s.title, s.key, s.meter, bpmText(s.bpm), stageOf(s.stage).name, ...s.notes.map(n => n.text)].join(' ').toLowerCase().includes(w));
    const list = sortSongs(songs.list.filter(hit));
    const shelved = list.filter(s => s.stage === 'shelved');
    const markup = html`${!songs.list.length ? html`<div class="empty"><span style="color:var(--pink)">${icon('song', 34)}</span><h2>No songs yet</h2><p>Add the first song the band is working on. Give it a working title, then add its tempo, key, a link to its doc, notes and tasks.</p><button class="btn primary" data-new>${icon('plus', 16)} New song</button></div>`
      : !list.length ? html`<p class="faint small">No songs match.</p>` : html`
      <div class="sboard">${STAGES.filter(st => st.id !== 'shelved').map(st => {
        const these = list.filter(s => s.stage === st.id);
        return html`<section class="sgroup ${these.length ? '' : 'is-empty'}">
          <h2 class="tg-h"><span class="sdot" data-c="${st.c}"></span>${st.name}<span class="hcount">${these.length}</span></h2>
          <p class="sg-hint">${st.hint}</p>
          <div class="sgrid">${these.length ? these.map(card) : html`<p class="sg-none">Nothing here right now</p>`}</div></section>`;
      })}</div>
      ${shelved.length ? html`<section class="sgroup">
        <button type="button" class="tg-h tg-fold" data-shelved aria-expanded="${showShelved}"><span class="sdot" data-c="7"></span>Shelved<span class="hcount">${shelved.length}</span>${icon('down', 16)}</button>
        ${showShelved || words.length ? html`<div class="sgrid">${shelved.map(card)}</div>` : ''}</section>` : ''}`}`.s;
    if (markup === drawn) return;
    drawn = markup;
    $('#slist', root).innerHTML = markup;
  }

  root.addEventListener('click', e => {
    if (e.target.closest('#sNew, [data-new]')) return addSong();
    if (e.target.closest('[data-shelved]')) { showShelved = !showShelved; render(); }
  });
  root.addEventListener('input', e => { if (e.target.id === 'sq') { q = e.target.value.trim(); render(); } });

  Promise.all([loadSongs(), loadTasks().catch(() => {}), loadPhotos().catch(() => {})]).then(() => { ready = true; render(); })
    .catch(err => { $('#slist', root).innerHTML = html`<p class="err-text">${err.message}</p>`.s; });
  const unsub = store.subscribe(what => {
    if (what === 'songs' || what === 'tasks' || what === 'photos') render();
    if (what === 'items' && ready) { loadSongs({ ifChanged: true }).catch(() => {}); loadTasks({ ifChanged: true }).catch(() => {}); loadPhotos({ ifChanged: true }).catch(() => {}); }
  });
  return { destroy() { unsub(); } };
}

// ---------- #/songs/<id> ----------
function SongPage(root, route) {
  const id = route.id;
  let flash = route.query.get('n');
  let ready = false, gone = false, showDone = false, editing = null;
  const drawn = {};
  const song = () => songById(id);

  root.innerHTML = html`<div class="page song-page">
    <a class="crumb" href="#/songs">← Songs</a>
    <div id="sbody"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
    <span class="saved disc-saved" id="ssaved" role="status"></span>
  </div>`.s;

  // Puts markup in a part of the page only when it changed, so nothing is swapped under a finger.
  function put(sel, markup) {
    const el = $(sel, root);
    if (!el || drawn[sel] === markup) return;
    drawn[sel] = markup;
    el.innerHTML = markup;
  }

  function layout() {
    $('#sbody', root).innerHTML = html`
      <div class="song-head" id="shead"></div>
      <div class="stage-bar" role="group" aria-label="Where the song is at" id="sstages"></div>
      <div class="song-grid">
        <section class="card song-facts" aria-labelledby="sf-h">
          <h2 id="sf-h" class="card-h">Details</h2>
          <div class="sf-grid">
            <div class="field"><label for="sBpm">Tempo (BPM)</label>
              <div class="bpm-row"><input id="sBpm" type="number" inputmode="decimal" min="20" max="400" step="0.1" placeholder="120">
              <button type="button" class="btn tap" id="sTap" title="Tap along to the beat to find the tempo">${icon('metronome', 15)} Tap</button></div>
              <span class="hint" id="sTapHint">Or tap along to the beat.</span></div>
            <div class="field"><label for="sKey">Key</label><input id="sKey" type="text" maxlength="40" list="sKeys" placeholder="E minor" autocomplete="off">
              <datalist id="sKeys">${KEY_LIST.map(k => html`<option value="${k}">`)}</datalist></div>
            <div class="field"><label for="sMeter">Time signature</label><input id="sMeter" type="text" maxlength="40" list="sMeters" placeholder="4/4" autocomplete="off">
              <datalist id="sMeters">${METERS.map(k => html`<option value="${k}">`)}</datalist></div>
            <div class="field sf-doc"><label for="sDoc">Song doc</label>
              <div class="doc-row"><input id="sDoc" type="url" inputmode="url" placeholder="Paste a link to the song’s doc" autocomplete="off"><a class="btn" id="sDocOpen" target="_blank" rel="noopener noreferrer" hidden>${icon('external', 15)} Open</a></div>
              <span class="hint">Where the song’s form, chords or lyrics are written down, like a Google Doc.</span>
              <p class="err-text small" id="sDocErr" role="alert"></p></div>
          </div>
        </section>
        <section class="card song-tasks" aria-labelledby="st-h">
          <div class="card-top"><h2 id="st-h" class="card-h">Tasks <span class="hcount" id="stCount">0</span></h2><button type="button" class="btn sm" id="stNew">${icon('plus', 14)} Add a task</button></div>
          <div id="stList"></div>
        </section>
        <section class="card song-recs" aria-labelledby="sr-h">
          <div class="card-top"><h2 id="sr-h" class="card-h">Recordings <span class="hcount" id="srCount">0</span></h2><button type="button" class="btn sm" id="srAdd">${icon('plus', 14)} Link one</button></div>
          <div id="srList"></div>
        </section>
        <section class="card song-photos" aria-labelledby="sp-h" data-own-drop>
          <div class="card-top"><h2 id="sp-h" class="card-h">Photos <span class="hcount" id="spCount">0</span></h2><button type="button" class="btn sm" id="spAdd">${icon('plus', 14)} Add photos</button></div>
          ${uploadLineHtml('spUp')}
          <div id="spList"></div>
        </section>
        <section class="card song-notes" aria-labelledby="sn-h">
          <h2 id="sn-h" class="card-h">Notes <span class="hcount" id="snCount">0</span></h2>
          <div class="sn-comp">
            <textarea id="snText" rows="3" maxlength="4000" placeholder="A lyric idea, the form, a change to try at rehearsal…"></textarea>
            <div class="sn-acts"><span class="faint small">The whole band sees it.</span><button type="button" class="btn primary sm" id="snAdd">Add note</button></div>
          </div>
          <div id="snList"></div>
        </section>
      </div>
      <div class="song-danger"><button type="button" class="btn ghost danger-text" id="sDel">${icon('trash', 15)} Delete this song</button></div>`.s;
    fillFields(true);
  }

  // ---------- the parts ----------
  function renderHead() {
    const s = song(), st = stageOf(s.stage), facts = factsOf(s);
    root.querySelector('.song-page').dataset.c = st.c;
    put('#shead', html`<div class="sh-main">
        ${coverOf(s) ? html`<button type="button" class="sh-cover" data-photo="${coverOf(s).id}" aria-label="See the song’s cover"><img src="${thumbUrl(coverOf(s))}" alt=""></button>` : html`<span class="sh-ic" aria-hidden="true">${icon('song', 26)}</span>`}
        <div><h1>${s.title} <button type="button" class="icon-btn sh-edit" id="sRename" aria-label="Rename the song" title="Rename">${icon('edit', 16)}</button></h1>
        <p class="sh-sub">${facts.length ? html`<b>${facts.join(' · ')}</b> · ` : ''}Started by ${s.createdBy === store.me.id ? 'you' : s.createdByName} ${timeAgo(s.createdAt)}</p></div>
      </div>
      ${s.docUrl ? html`<a class="btn" href="${s.docUrl}" target="_blank" rel="noopener noreferrer">${icon('doc', 15)} Open the doc</a>` : ''}`.s);
    put('#sstages', html`${STAGES.map(x => html`<button type="button" class="stage-btn" data-stage="${x.id}" data-c="${x.c}" aria-pressed="${x.id === s.stage}" title="${x.hint}">${x.name}</button>`)}`.s);
    // On a phone the stages scroll sideways: keep the current one in view.
    const bar = $('#sstages', root), on = bar.querySelector('[aria-pressed="true"]');
    if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }

  // Fields someone is typing in are never overwritten; the rest follow what the band saved.
  function fillFields(force = false) {
    const s = song();
    const set = (sel, v) => { const el = $(sel, root); if (el && (force || document.activeElement !== el) && !dirty.has(sel)) el.value = v; };
    set('#sBpm', s.bpm ?? '');
    set('#sKey', s.key);
    set('#sMeter', s.meter);
    set('#sDoc', s.docUrl);
    const open = $('#sDocOpen', root);
    open.hidden = !s.docUrl;
    if (s.docUrl) open.href = s.docUrl;
  }

  function renderTasks() {
    const mine = tasks.list.filter(t => t.songId === id);
    const g = groups(mine);
    const open = [...g.mine, ...g.free, ...g.others];
    $('#stCount', root).textContent = open.length;
    put('#stList', html`${open.length ? html`<div class="tlist">${open.map(t => taskRow(t, { song: false, take: !t.assignees.length }))}</div>`
        : html`<p class="faint small">${g.done.length ? 'Nothing left to do. ' : ''}Add what needs doing for this song: parts to learn, lyrics to finish, a demo to record.</p>`}
      ${g.done.length ? html`<button type="button" class="linkish st-done" data-showdone aria-expanded="${showDone}">${showDone ? 'Hide' : 'Show'} ${plural(g.done.length, 'done task')}</button>
        ${showDone ? html`<div class="tlist">${g.done.map(t => taskRow(t, { song: false }))}</div>` : ''}` : ''}`.s);
  }

  function renderRecs() {
    const s = song();
    const list = s.itemIds.map(x => store.byId(x)).filter(Boolean);
    $('#srCount', root).textContent = list.length;
    put('#srList', list.length ? html`<div class="srecs">${list.map(i => html`<div class="srec" data-rec="${i.id}">
        ${i.kind === 'audio' ? html`<button type="button" class="play-btn sm" data-play="${i.id}" aria-label="Play ${i.title}">${icon('play', 14)}</button>`
          : html`<a class="play-btn sm" href="#/item/${i.id}?play=1" aria-label="Watch ${i.title}">${icon('play', 14)}</a>`}
        <a class="srec-tx" href="#/item/${i.id}"><b>${i.title}</b><span>${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })}${i.duration ? ` · ${fmtTime(i.duration)}` : ''}</span></a>
        <button type="button" class="icon-btn" data-unlink="${i.id}" aria-label="Unlink ${i.title}" title="Unlink">${icon('x', 15)}</button>
      </div>`)}</div>`.s
      : html`<p class="faint small">Link the jams, demos and takes of this song, so they’re all in one place.</p>`.s);
    showPlaying();
  }
  function showPlaying() {
    for (const b of $$('[data-play]', root)) {
      const on = player.item?.id === b.dataset.play && player.playing;
      if (b.dataset.on === String(on)) continue;
      b.dataset.on = String(on);
      b.classList.toggle('on', on);
      b.innerHTML = icon(on ? 'pause' : 'play', 14).s;
    }
  }

  function renderPhotos() {
    const list = song().photoIds.map(photoById).filter(Boolean);
    $('#spCount', root).textContent = list.length;
    put('#spList', list.length ? html`<div class="sphotos">${list.map((p, i) => html`<div class="sphoto">
        <button type="button" class="sphoto-img" data-photo="${p.id}" aria-label="${p.caption || 'See this photo'}" title="${p.caption || ''}"><img src="${thumbUrl(p)}" alt="${p.caption || 'Photo'}" loading="lazy" decoding="async"></button>
        ${i === 0 ? html`<span class="sphoto-cover">Cover</span>` : ''}
        <button type="button" class="icon-btn sphoto-x" data-unphoto="${p.id}" aria-label="Take this photo off the song" title="Take it off this song">${icon('x', 14)}</button>
      </div>`)}</div>
      ${list.length > 1 ? html`<p class="faint small sp-hint">The first photo is the song’s cover. Open another one to make it the cover.</p>` : ''}`.s
      : html`<p class="faint small">Put photos from the gallery on this song: the band playing it, a flyer, a lyric sheet. The first one becomes its cover.</p>`.s);
  }

  function renderNotes() {
    const s = song();
    $('#snCount', root).textContent = s.notes.length;
    if (editing) return; // don't redraw under a note being edited
    const me = store.me.id;
    put('#snList', s.notes.length ? html`<div class="snotes">${s.notes.map(n => html`<div class="snote" id="note-${n.id}" data-note="${n.id}">
        <span class="avatar sm" data-c="${idColor(n.by || 'x')}" aria-hidden="true">${initials(n.byName || '?')}</span>
        <div class="snote-b">
          <div class="snote-h"><b>${n.by === me ? 'You' : n.byName}</b><span class="faint">${timeAgo(n.at)}${n.editedAt ? ' · edited' : ''}</span>
            ${n.by === me || store.me.role === 'infra' ? html`<span class="snote-acts">${n.by === me ? html`<button type="button" class="linkish" data-nedit>Edit</button>` : ''}<button type="button" class="linkish danger-text" data-ndel>Delete</button></span>` : ''}</div>
          <p class="snote-x">${n.text}</p>
        </div></div>`)}</div>`.s
      : html`<p class="faint small">No notes yet. Write down ideas, the form, lyrics, or what to try next time.</p>`.s);
    if (flash) {
      const el = $(`#note-${CSS.escape(flash)}`, root);
      if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else toast('That note is gone. Someone may have removed it.', 'err');
      flash = null;
    }
  }

  function renderAll() {
    if (!ready) return;
    if (!song()) {
      if (gone) return;
      gone = true;
      $('#sbody', root).innerHTML = html`<div class="empty"><h2>Not found</h2><p>This song isn’t in the Vault any more. Someone may have removed it.</p><a class="btn" href="#/songs">See all songs</a></div>`.s;
      return;
    }
    renderHead(); fillFields(); renderTasks(); renderRecs(); renderPhotos(); renderNotes();
  }

  // ---------- saving the details as you type ----------
  const dirty = new Set();
  let busy = 0;
  function saving(p) {
    const el = $('#ssaved', root);
    busy++;
    clearTimeout(el.t);
    el.innerHTML = html`<span class="spinner"></span> Saving…`.s;
    return p.then(() => {
      if (--busy) return;
      el.innerHTML = html`${icon('check', 13)} Saved`.s;
      el.t = setTimeout(() => { el.textContent = ''; }, 2500);
    }, e => {
      busy--;
      el.textContent = '';
      throw e;
    });
  }
  const patch = body => saving(songCall('PATCH', `/api/songs/${id}`, body)).then(renderAll);
  function saveField(sel, key, value) {
    dirty.delete(sel);
    return patch({ [key]: value }).catch(e => { toast(e.message, 'err'); });
  }
  const bpmValue = () => {
    const v = $('#sBpm', root).value.trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 20 && n <= 400 ? n : undefined;
  };
  const saveBpm = debounce(() => { const n = bpmValue(); if (n !== undefined && n !== song()?.bpm) saveField('#sBpm', 'bpm', n); else if (n !== undefined) dirty.delete('#sBpm'); }, 900);
  const saveKey = debounce(() => saveField('#sKey', 'key', $('#sKey', root).value), 900);
  const saveMeter = debounce(() => saveField('#sMeter', 'meter', $('#sMeter', root).value), 900);
  async function saveDoc() {
    const v = $('#sDoc', root).value.trim();
    const err = $('#sDocErr', root);
    if (v === (song()?.docUrl || '')) { dirty.delete('#sDoc'); err.textContent = ''; return; }
    try { await saving(songCall('PATCH', `/api/songs/${id}`, { docUrl: v })); dirty.delete('#sDoc'); err.textContent = ''; renderAll(); fillFields(true); }
    catch (e) { err.textContent = e.message; }
  }
  function flushAll() { saveBpm.flush(); saveKey.flush(); saveMeter.flush(); }

  root.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'sBpm') { dirty.add('#sBpm'); saveBpm(); }
    else if (t.id === 'sKey') { dirty.add('#sKey'); saveKey(); }
    else if (t.id === 'sMeter') { dirty.add('#sMeter'); saveMeter(); }
    else if (t.id === 'sDoc') { dirty.add('#sDoc'); $('#sDocErr', root).textContent = ''; }
  });
  root.addEventListener('change', e => {
    // Picking from the suggestions, or leaving a field, saves at once.
    if (e.target.id === 'sKey') saveKey.flush();
    else if (e.target.id === 'sMeter') saveMeter.flush();
    else if (e.target.id === 'sDoc') saveDoc();
  });
  root.addEventListener('focusout', e => {
    if (e.target.id === 'sBpm') {
      saveBpm.flush();
      if (bpmValue() === undefined) { toast('Tempo is a number of beats per minute, from 20 to 400.', 'err'); dirty.delete('#sBpm'); fillFields(true); }
    }
  });
  root.addEventListener('keydown', e => {
    if (e.target.id === 'sDoc' && e.key === 'Enter') { e.preventDefault(); saveDoc(); }
    if (e.target.id === 'snText' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addNote(); }
  });

  // ---------- tap tempo ----------
  // Tap along to the beat: the average of the last 8 taps. A pause of 2 seconds starts over.
  let taps = [];
  const tapSave = debounce(() => { const n = Number($('#sBpm', root).value); if (n >= 20 && n <= 400) saveField('#sBpm', 'bpm', n); }, 1500);
  function tap() {
    const now = performance.now();
    if (taps.length && now - taps.at(-1) > 2000) taps = [];
    taps.push(now);
    taps = taps.slice(-9);
    const hint = $('#sTapHint', root);
    if (taps.length < 2) { hint.textContent = 'Keep tapping along…'; return; }
    const bpm = Math.round(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1)));
    if (bpm < 20 || bpm > 400) return;
    $('#sBpm', root).value = bpm;
    dirty.add('#sBpm');
    hint.textContent = taps.length < 5 ? `${bpm} BPM so far. Keep tapping…` : `${bpm} BPM from your last ${taps.length} taps.`;
    tapSave();
  }

  // ---------- notes ----------
  let noteBusy = false;
  async function addNote() {
    const ta = $('#snText', root);
    if (!ta.value.trim() || noteBusy) { if (!ta.value.trim()) ta.focus(); return; }
    noteBusy = true;
    try {
      await songCall('POST', `/api/songs/${id}/notes`, { text: ta.value });
      ta.value = '';
      renderAll();
    } catch (e) { toast(e.message, 'err'); }
    noteBusy = false;
  }
  function editNote(nid) {
    const n = song().notes.find(x => x.id === nid);
    const el = $(`#note-${CSS.escape(nid)} .snote-x`, root);
    if (!n || !el) return;
    editing = nid;
    el.closest('.snote').classList.add('editing');
    el.outerHTML = html`<div class="snote-edit"><textarea rows="4" maxlength="4000">${n.text}</textarea><div class="sn-acts"><button type="button" class="btn ghost sm" data-ncancel>Cancel</button><button type="button" class="btn primary sm" data-nsave>Save</button></div></div>`.s;
    $(`#note-${CSS.escape(nid)} textarea`, root).focus();
  }
  function stopEditing() { editing = null; drawn['#snList'] = null; renderNotes(); }

  // ---------- clicks ----------
  root.addEventListener('click', async e => {
    if (!song()) return;
    const st = e.target.closest('[data-stage]');
    if (st) {
      if (st.dataset.stage === song().stage) return;
      flushAll();
      return patch({ stage: st.dataset.stage }).catch(x => toast(x.message, 'err'));
    }
    if (e.target.closest('#sTap')) return tap();
    if (e.target.closest('#sRename')) {
      const v = await promptDialog({ title: 'Rename the song', body: 'Everyone in the band sees the new name.', label: 'Name', value: song().title });
      if (v != null && v.trim() && v.trim() !== song().title) patch({ title: v }).catch(x => toast(x.message, 'err'));
      return;
    }
    if (e.target.closest('#stNew')) return taskDialog(null, { songId: id });
    if (e.target.closest('[data-showdone]')) { showDone = !showDone; return renderTasks(); }
    if (await taskClick(e)) return;
    if (e.target.closest('#srAdd')) {
      const pick = await pickRecording({ title: 'Link a recording', body: `A jam, demo or take of “${song().title}”.`, exclude: new Set(song().itemIds) });
      if (pick) patch({ itemIds: [...song().itemIds, pick] }).catch(x => toast(x.message, 'err'));
      return;
    }
    if (e.target.closest('#spAdd')) {
      const pick = await pickPhotos({ title: 'Add photos', body: `Tick photos from the gallery for “${song().title}”, or upload new ones.`, exclude: new Set(song().photoIds), songId: id });
      if (pick?.length) patch({ photoIds: [...song().photoIds, ...pick] }).catch(x => toast(x.message, 'err'));
      return;
    }
    const ph = e.target.closest('[data-photo]');
    if (ph) return photoViewer(ph.dataset.photo, { ids: () => song()?.photoIds || [], songId: id });
    const unp = e.target.closest('[data-unphoto]');
    if (unp) return patch({ photoIds: song().photoIds.filter(x => x !== unp.dataset.unphoto) }).catch(x => toast(x.message, 'err'));
    const un = e.target.closest('[data-unlink]');
    if (un) return patch({ itemIds: song().itemIds.filter(x => x !== un.dataset.unlink) }).catch(x => toast(x.message, 'err'));
    const pl = e.target.closest('[data-play]');
    if (pl) {
      if (player.item?.id === pl.dataset.play) return player.toggle();
      const list = song().itemIds.map(x => store.byId(x)).filter(i => i?.kind === 'audio');
      const at = list.findIndex(i => i.id === pl.dataset.play);
      return player.play(list[at], { queue: list.slice(at + 1).map(i => i.id) });
    }
    if (e.target.closest('#snAdd')) return addNote();
    const note = e.target.closest('[data-note]');
    if (note) {
      const nid = note.dataset.note;
      if (e.target.closest('[data-nedit]')) return editNote(nid);
      if (e.target.closest('[data-ncancel]')) return stopEditing();
      if (e.target.closest('[data-nsave]')) {
        const text = note.querySelector('textarea').value;
        try { await songCall('PATCH', `/api/songs/${id}/notes/${nid}`, { text }); stopEditing(); renderAll(); }
        catch (x) { toast(x.message, 'err'); }
        return;
      }
      if (e.target.closest('[data-ndel]')) {
        if (!await confirmDialog({ title: 'Delete this note?', body: 'It goes away for everyone.', ok: 'Delete', danger: true })) return;
        try { await songCall('DELETE', `/api/songs/${id}/notes/${nid}`); if (editing === nid) editing = null; renderAll(); }
        catch (x) { toast(x.message, 'err'); }
        return;
      }
    }
    if (e.target.closest('#sDel')) {
      const s = song();
      const n = tasks.list.filter(t => t.songId === id && !t.done).length;
      if (!await confirmDialog({ title: `Delete “${s.title}”?`, body: `Its details and ${plural(s.notes.length, 'note')} go away for everyone.${n ? ` Its ${plural(n, 'open task')} stay on the task list, without the song.` : ''} The recordings stay in the Library. If you’re just putting it aside, choose Shelved instead.`, ok: 'Delete song', danger: true })) return;
      try { await songCall('DELETE', `/api/songs/${id}`); await loadTasks().catch(() => {}); toast('Song deleted.'); go('#/songs'); }
      catch (x) { toast(x.message, 'err'); }
    }
  });

  // On a computer, photos dropped on the Photos card go into the gallery and onto this song.
  const dropCard = e => (song() && [...(e.dataTransfer?.types || [])].includes('Files') ? e.target.closest?.('.song-photos') : null);
  root.addEventListener('dragover', e => { const c = dropCard(e); if (c) { e.preventDefault(); c.classList.add('dropping'); } });
  root.addEventListener('dragleave', e => { const c = e.target.closest?.('.song-photos'); if (c && !c.contains(e.relatedTarget)) c.classList.remove('dropping'); });
  root.addEventListener('drop', e => {
    const c = dropCard(e);
    if (!c) return;
    e.preventDefault();
    c.classList.remove('dropping');
    uploadPhotos([...e.dataTransfer.files], { songId: id, progress: uploadLine($('#spUp', root)) });
  });

  Promise.all([loadSongs(), loadTasks().catch(() => {}), loadPhotos().catch(() => {})]).then(() => {
    ready = true;
    if (song()) layout();
    renderAll();
  }).catch(err => { $('#sbody', root).innerHTML = html`<p class="err-text">${err.message}</p>`.s; });

  const unsub = store.subscribe(what => {
    if (!ready || gone) return;
    if (what === 'songs') renderAll();
    if (what === 'tasks' && song()) renderTasks();
    if (what === 'photos' && song()) { renderHead(); renderPhotos(); }
    if (what === 'items') {
      loadSongs({ ifChanged: true }).catch(() => {});
      loadTasks({ ifChanged: true }).catch(() => {});
      loadPhotos({ ifChanged: true }).catch(() => {});
      if (song()) renderRecs();
    }
  });
  const unplay = player.on(showPlaying);
  return { destroy() { flushAll(); unsub(); unplay(); } };
}
