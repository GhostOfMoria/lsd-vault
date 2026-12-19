// #/gallery: the band's photos, newest first by the month they were taken.
// #/gallery?p=<id> opens one photo (notifications link here; with several ids, the first still there); ?song=<id> (or "-") shows one song's photos.
import { html, icon, $, fmtDate, toast } from '../ui.js';
import { store } from '../store.js';
import { songs, songById, loadSongs, sortSongs } from '../songs.js';
import { photos, photoById, loadPhotos, sortPhotos, dayOf, songsWith, thumbUrl, uploadPhotos, uploadLine, uploadLineHtml, choosePhotos, photoViewer } from '../photos.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function GalleryView(root, route) {
  let ready = false, q = '', song = route.query.get('song') || '', drawn = '', busy = false;
  let open = route.query.get('p');

  root.innerHTML = html`<div class="page gallery-page" data-own-drop>
    <div class="page-head">
      <div><h1>Gallery</h1><p>The band’s photos: shoots, gigs, gear, flyers. Only the band sees them. Put a photo on a song here or on the song’s page.</p></div>
      <div class="head-acts"><button class="btn primary" id="gAdd">${icon('upload', 16)} Add photos</button></div>
    </div>
    ${uploadLineHtml('gUp')}
    <div class="toolbar" id="gbar" hidden>
      <label class="search"><span class="sr">Search photos</span>${icon('search', 16)}<input type="search" id="gq" placeholder="Search captions, names and months"></label>
      <label class="tsong-bar"><span class="sr">Song</span><select id="gsong"></select></label>
      <span class="faint small" id="gcount"></span>
    </div>
    <div id="glist"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
    <div class="gdrop" aria-hidden="true"><span>${icon('upload', 30)}Drop photos to add them</span></div>
  </div>`.s;
  const line = uploadLine($('#gUp', root));

  // The list as it's filtered now, in order: also what the viewer's arrows go through.
  function shown() {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sortPhotos(photos.list.filter(p => {
      const on = songsWith(p.id);
      if (song === '-' ? on.length : song && !on.some(s => s.id === song)) return false;
      const hay = [p.caption, p.name, p.byName, fmtDate(dayOf(p), { month: 'long', day: 'numeric', year: 'numeric' }), ...on.map(s => s.title)].join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    }));
  }

  function render() {
    if (!ready) return;
    const all = photos.list.length;
    $('#gbar', root).hidden = !all;
    // Only songs that have photos are worth filtering by.
    const withPhotos = sortSongs(songs.list.filter(s => s.photoIds.some(id => photoById(id))));
    if (song && song !== '-' && !songById(song)) song = '';
    const sel = $('#gsong', root);
    const opts = html`<option value="">All photos</option><option value="-" ${song === '-' ? 'selected' : ''}>Not on a song</option>${withPhotos.map(s => html`<option value="${s.id}" ${s.id === song ? 'selected' : ''}>${s.title}</option>`)}`.s;
    if (sel.dataset.o !== opts) { sel.dataset.o = opts; sel.innerHTML = opts; }
    const list = shown();
    $('#gcount', root).textContent = all ? (list.length === all ? plural(all, 'photo') : `${list.length} of ${all}`) : '';
    // Grouped by the month they were taken.
    const months = [];
    for (const p of list) {
      const m = dayOf(p).slice(0, 7);
      if (months.at(-1)?.m !== m) months.push({ m, list: [] });
      months.at(-1).list.push(p);
    }
    const markup = !all ? html`<div class="empty"><span data-c="6" style="color:var(--c)">${icon('photos', 34)}</span><h2>No photos yet</h2><p>Add band photos, gig shots, gear and flyers. Then put them on the songs they go with.</p><button class="btn primary" data-add>${icon('upload', 16)} Add photos</button><p class="faint small">On a computer you can also drop photos on this page.</p></div>`.s
      : !list.length ? html`<p class="faint small">No photos match.</p>`.s
      : html`${months.map(g => html`<section class="gmonth">
          <h2 class="tg-h">${fmtDate(g.m + '-01', { month: 'long', year: 'numeric' })}<span class="hcount">${g.list.length}</span></h2>
          <div class="ggrid">${g.list.map(p => { const on = songsWith(p.id); return html`<button type="button" class="gtile" data-photo="${p.id}" title="${p.caption || p.name}">
            <img src="${thumbUrl(p)}" alt="${p.caption || 'Photo'}" loading="lazy" decoding="async">
            ${on.length ? html`<span class="gtile-songs" title="${on.map(s => s.title).join(', ')}">${icon('song', 12)}${on.length > 1 ? on.length : on[0].title}</span>` : ''}
            ${p.caption ? html`<span class="gtile-cap">${p.caption}</span>` : ''}
          </button>`; })}</div></section>`)}`.s;
    if (markup !== drawn) { drawn = markup; $('#glist', root).innerHTML = markup; }
    if (open) {
      const id = open.split(',').find(x => photoById(x));
      open = null;
      if (id) photoViewer(id, { ids: () => shown().map(p => p.id) });
      else toast('That photo is gone. Someone may have removed it.', 'err');
    }
  }

  async function add(files) {
    if (busy || !files.length) return;
    busy = true;
    $('#gAdd', root).disabled = true;
    await uploadPhotos(files, { progress: line });
    busy = false;
    $('#gAdd', root).disabled = false;
  }

  // The filter goes in the address (without redrawing the screen), so Back and links keep it.
  function setSong(v) {
    song = v;
    history.replaceState(null, '', v ? `#/gallery?song=${encodeURIComponent(v)}` : '#/gallery');
    render();
  }

  root.addEventListener('click', e => {
    if (e.target.closest('#gAdd, [data-add]')) return choosePhotos(add);
    const t = e.target.closest('[data-photo]');
    if (t) photoViewer(t.dataset.photo, { ids: () => shown().map(p => p.id) });
  });
  root.addEventListener('input', e => { if (e.target.id === 'gq') { q = e.target.value.trim(); render(); } });
  root.addEventListener('change', e => { if (e.target.id === 'gsong') setSong(e.target.value); });

  // Dropping photos from the computer.
  const page = root.querySelector('.gallery-page');
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  root.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; page.classList.add('dropping'); });
  root.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  root.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; page.classList.remove('dropping'); } });
  root.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    page.classList.remove('dropping');
    add([...e.dataTransfer.files]);
  });

  Promise.all([loadPhotos(), loadSongs().catch(() => {})]).then(() => { ready = true; render(); })
    .catch(err => { $('#glist', root).innerHTML = html`<p class="err-text">${err.message}</p>`.s; });
  const unsub = store.subscribe(what => {
    if (what === 'photos' || what === 'songs') render();
    if (what === 'items' && ready) { loadPhotos({ ifChanged: true }).catch(() => {}); loadSongs({ ifChanged: true }).catch(() => {}); }
  });
  return { destroy() { unsub(); } };
}
