// Band notes: every note on every recording and song, from everyone, newest first.
// A note is a moment (a note at a time in the recording), a recording's Notes text, or a note on a song.
import { html, icon, $, fmtTime, timeAgo, initials, idColor } from '../ui.js';
import { store } from '../store.js';
import { player } from '../player.js';
import { songs, loadSongs } from '../songs.js';

const PAGE = 30;
const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function bandNotes() {
  const out = [];
  for (const i of store.items) {
    for (const m of i.moments) out.push({ key: `m${m.id}`, item: i, title: i.title, t: m.t, text: m.text, by: m.by, byName: m.byName, at: m.at || i.createdAt, href: `#/item/${i.id}?m=${m.id}` });
    if (i.notes?.trim() && i.notesAt) out.push({ key: `n${i.id}`, item: i, title: i.title, t: null, text: i.notes.trim(), by: i.notesBy, byName: i.notesByName, at: i.notesAt, href: `#/item/${i.id}?notes=1` });
  }
  // Notes on songs, once the songs have loaded (Songs, Tasks, Home and this screen load them).
  for (const sg of songs.list) for (const n of sg.notes) out.push({ key: `s${n.id}`, item: null, song: sg, title: sg.title, t: null, text: n.text, by: n.by, byName: n.byName, at: n.at, href: `#/songs/${sg.id}?n=${n.id}` });
  return out.sort((a, z) => z.at - a.at);
}

export default function NotesView(root) {
  let who = 'all', q = '', shown = PAGE, drawn = '';
  root.innerHTML = html`<div class="page notes-page">
    <div class="page-head"><div><h1>Band notes</h1><p>Every note on every recording and song, newest first. Add one on a recording’s page (a <b>moment</b> at a time in it, or its <b>Notes</b>) or on a song’s page.</p></div></div>
    <div class="toolbar notes-bar">
      <label class="search"><span class="sr">Search notes</span>${icon('search', 16)}<input type="search" id="nq" placeholder="Search notes and titles"></label>
      <div class="seg" role="group" aria-label="Whose notes">
        <button type="button" data-who="all" aria-pressed="true">Everyone</button><button type="button" data-who="others" aria-pressed="false">Others</button><button type="button" data-who="mine" aria-pressed="false">Mine</button>
      </div>
    </div>
    <div id="nlist"></div>
  </div>`.s;

  function render() {
    const me = store.me.id;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = bandNotes().filter(x => (who === 'all' || (who === 'mine') === (x.by === me))
      && words.every(w => `${x.text} ${x.title} ${x.byName || ''}`.toLowerCase().includes(w)));
    const markup = html`${all.length ? html`<div class="card nlist notes-full">${all.slice(0, shown).map(x => html`<div class="note-row">
        <span class="avatar sm" data-c="${idColor(x.by || 'x')}" aria-hidden="true">${initials(x.byName || '?')}</span>
        <a class="nmain" href="${x.href}">
          <span class="nhead"><b>${x.title}</b>${x.t != null ? html`<span class="nat num">${fmtTime(x.t)}</span>` : html`<span class="nat">${x.song ? 'Song' : 'Notes'}</span>`}</span>
          <span class="nx">${short(x.text, 400)}</span>
          <span class="ns">${x.by === me ? 'You' : x.byName || 'Someone'} · ${timeAgo(x.at)}</span>
        </a>
        ${x.t != null && x.item?.kind === 'audio' ? html`<button type="button" class="icon-btn nplay" data-from="${x.item.id}" data-t="${x.t}" aria-label="Play from ${fmtTime(x.t)}" title="Play from ${fmtTime(x.t)}">${icon('play', 14)}</button>` : ''}
      </div>`)}</div>
      ${all.length > shown ? html`<button class="btn more-btn" data-more>Show more</button>` : ''}`
      : html`<div class="empty"><span style="color:var(--cyan)">${icon('note', 34)}</span><h2>${q || who !== 'all' ? 'No notes match' : 'No notes yet'}</h2><p>${q || who !== 'all' ? 'Try another search, or show everyone’s.' : 'Open a recording and add a moment when something good happens, or write in its Notes. The whole band sees it here.'}</p></div>`}`.s;
    if (markup === drawn) return;
    drawn = markup;
    $('#nlist', root).innerHTML = markup;
  }

  root.addEventListener('input', e => { if (e.target.id === 'nq') { q = e.target.value.trim(); shown = PAGE; render(); } });
  root.addEventListener('click', e => {
    const w = e.target.closest('[data-who]');
    if (w) {
      who = w.dataset.who; shown = PAGE;
      for (const b of root.querySelectorAll('[data-who]')) b.setAttribute('aria-pressed', String(b === w));
      return render();
    }
    if (e.target.closest('[data-more]')) { shown += PAGE; return render(); }
    const from = e.target.closest('[data-from]');
    if (from) { const i = store.byId(from.dataset.from); if (i) player.play(i, { at: Number(from.dataset.t) }); }
  });
  render();
  loadSongs().catch(() => {});
  const unsub = store.subscribe(what => {
    if (what === 'songs') render();
    if (what === 'items') { render(); loadSongs({ ifChanged: true }).catch(() => {}); }
  });
  return { destroy() { unsub(); } };
}
