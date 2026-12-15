// Library: everything the band has recorded, grouped by recording date.
import { html, icon, $, fmtTime, fmtDate, fmtLength, timeAgo, accessPill, CATEGORIES } from '../ui.js';
import { store } from '../store.js';
import { player } from '../player.js';

const narrow = () => matchMedia('(max-width: 820px)').matches;
const monthName = ym => new Date(`${ym}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

const saved = () => { try { return JSON.parse(sessionStorage.getItem('vault.filters')) || {}; } catch { return {}; } };

export default function LibraryView(root) {
  const f = { q: '', kind: 'all', where: 'all', category: 'all', year: 'all', ...saved() };
  const save = () => sessionStorage.setItem('vault.filters', JSON.stringify(f));
  const folders = (() => { try { return JSON.parse(sessionStorage.getItem('vault.folders')) || {}; } catch { return {}; } })();
  const shown = {};  // how each folder was last drawn
  let recent = [];

  root.innerHTML = html`<div class="page library">
    <div class="page-head">
      <div><h1>Library</h1><p>Every recording the band has added. Everything is private to the band until you put it on the fan app.</p></div>
      <a class="btn primary" href="#/upload">${icon('upload', 16)} Add recordings</a>
    </div>
    <div class="stats" id="stats"></div>
    <div class="toolbar">
      <label class="search"><span class="sr">Search the library</span>${icon('search', 16)}<input type="search" id="q" placeholder="Search titles, tags and notes" value="${f.q}"></label>
      <div class="seg" role="group" aria-label="Type" id="kind">
        ${[['all', 'All'], ['audio', 'Audio'], ['video', 'Video']].map(([v, l]) => html`<button data-v="${v}" aria-pressed="${f.kind === v}">${l}</button>`)}
      </div>
      <div class="seg" role="group" aria-label="Where it is" id="where">
        ${[['all', 'All'], ['private', 'Band only'], ['fan', 'On fan app']].map(([v, l]) => html`<button data-v="${v}" aria-pressed="${f.where === v}">${l}</button>`)}
      </div>
      <select id="category" aria-label="Kind of recording">
        <option value="all">All kinds</option>
        ${Object.entries(CATEGORIES).map(([v, l]) => html`<option value="${v}" ${f.category === v ? 'selected' : ''}>${l}s</option>`)}
      </select>
      <select id="year" aria-label="Year"></select>
    </div>
    <div id="list"></div>
  </div>`.s;

  function filtered() {
    const q = f.q.trim().toLowerCase();
    return store.items.filter(i =>
      (f.kind === 'all' || i.kind === f.kind) &&
      (f.where === 'all' || (f.where === 'private' ? i.fan.access === 'off' : i.fan.access !== 'off')) &&
      (f.category === 'all' || i.category === f.category) &&
      (f.year === 'all' || i.recordedOn.startsWith(f.year)) &&
      (!q || [i.title, i.notes, i.tags.join(' '), i.files.original.name, CATEGORIES[i.category]].join(' ').toLowerCase().includes(q))
    ).sort((a, z) => z.recordedOn.localeCompare(a.recordedOn) || a.createdAt - z.createdAt);
  }

  function renderYears() {
    const years = [...new Set(store.items.map(i => i.recordedOn.slice(0, 4)))].sort().reverse();
    if (f.year !== 'all' && !years.includes(f.year)) f.year = 'all';
    $('#year', root).innerHTML = html`<option value="all">All years</option>${years.map(y => html`<option value="${y}" ${f.year === y ? 'selected' : ''}>${y}</option>`)}`.s;
  }

  function renderStats() {
    const all = store.items;
    const secs = all.reduce((n, i) => n + (i.duration || 0), 0);
    const onFan = all.filter(i => i.fan.access !== 'off').length;
    const sessions = new Set(all.map(i => i.recordedOn)).size;
    $('#stats', root).innerHTML = html`
      <div class="stat"><b>${all.length}</b><span>recordings</span></div>
      <div class="stat"><b>${sessions}</b><span>session days</span></div>
      <div class="stat"><b>${secs >= 3600 ? Math.round(secs / 3600) + ' hr' : Math.round(secs / 60) + ' min'}</b><span>of music</span></div>
      <div class="stat"><b>${onFan}</b><span>on the fan app</span></div>`.s;
    $('#stats', root).hidden = !all.length;
  }

  function statusBit(i) {
    if (i.status === 'queued' || i.status === 'processing') return html`<span class="pill" title="${i.statusNote}"><span class="spinner"></span>Processing</span>`;
    if (i.status === 'error') return html`<span class="pill error" title="${i.statusNote}">${icon('info', 13)}Needs a look</span>`;
    return accessPill(i.fan.access);
  }

  function renderList() {
    const list = $('#list', root);
    if (!store.items.length) {
      list.innerHTML = html`<div class="empty">
        <div class="ring">${icon('upload', 28)}</div>
        <h2>The Vault is empty</h2>
        <p>Drop audio or video anywhere on this page, or whole folders from the old Drive. Recording dates are read from folder and file names like 2026-11-03.</p>
        <a class="btn primary" href="#/upload">${icon('upload', 16)} Add recordings</a>
      </div>`.s;
      return;
    }
    const rows = filtered();
    if (!rows.length) {
      list.innerHTML = html`<div class="empty"><h2>Nothing matches</h2><p>Try another search or clear the filters.</p><button class="btn" id="clear">Clear filters</button></div>`.s;
      return;
    }
    const searching = !!f.q.trim();
    // The newest uploads stay pinned at the top, unless you're searching.
    const pin = narrow() ? 3 : 5;
    recent = searching || rows.length <= pin ? [] : [...rows].sort((a, z) => z.createdAt - a.createdAt).slice(0, pin);
    // Folders: one per month, with the session days inside.
    const months = new Map();
    for (const i of rows) {
      const m = i.recordedOn.slice(0, 7);
      if (!months.has(m)) months.set(m, new Map());
      const days = months.get(m);
      if (!days.has(i.recordedOn)) days.set(i.recordedOn, []);
      days.get(i.recordedOn).push(i);
    }
    const firstMonth = months.keys().next().value;
    list.innerHTML = html`
      ${recent.length ? html`<section class="recent">
        <div class="day-head"><h2>${icon('upload', 14)} Recent uploads</h2><span>Newest first</span></div>
        ${recent.map(i => row(i, 'recent', html`Added ${timeAgo(i.createdAt)} · ${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })}`))}
      </section>` : ''}
      ${[...months].map(([m, days]) => {
        const its = [...days.values()].flat();
        const open = searching || (m in folders ? folders[m] : (narrow() ? m === firstMonth : true));
        shown[m] = open;
        return html`<details class="month" data-month="${m}" ${open ? 'open' : ''}>
          <summary><span class="m-name">${monthName(m)}</span><span class="m-meta">${days.size} ${days.size === 1 ? 'day' : 'days'} · ${its.length} ${its.length === 1 ? 'recording' : 'recordings'}${its.some(x => x.duration) ? ' · ' + fmtLength(its.reduce((n, x) => n + (x.duration || 0), 0)) : ''}</span></summary>
          ${[...days].map(([day, dayItems]) => html`<section class="day">
            <div class="day-head"><h2>${fmtDate(day)}</h2><span>${dayItems.length} ${dayItems.length === 1 ? 'recording' : 'recordings'}${dayItems.some(x => x.duration) ? ' · ' + fmtLength(dayItems.reduce((n, x) => n + (x.duration || 0), 0)) : ''}</span></div>
            ${dayItems.map(i => row(i, 'main', html`${CATEGORIES[i.category]}<span class="s-dur">${i.duration ? ' · ' + fmtTime(i.duration) : ''}</span><span class="s-file"> · ${i.files.original.name}</span>`))}
          </section>`)}
        </details>`;
      })}`.s;
  }

  function row(i, listName, sub) {
    const on = player.item?.id === i.id, playing = on && player.playing;
    const quiet = i.fan.access === 'off' && i.status !== 'queued' && i.status !== 'processing' && i.status !== 'error';
    return html`<div class="lrow ${on ? 'playing' : ''}" data-id="${i.id}" data-list="${listName}">
      <button class="play-btn ${playing ? 'on' : ''}" data-act="play" aria-label="${playing ? 'Pause' : 'Play'} ${i.title}">${icon(playing ? 'pause' : 'play', 14)}</button>
      <a class="main" href="#/item/${i.id}"><span class="t">${i.title}</span><span class="s">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span class="s-tx">${sub}</span></span></a>
      <span class="tags">${i.tags.slice(0, 2).map(t => html`<span class="tag">${t}</span>`)}</span>
      <span class="dur">${i.duration ? fmtTime(i.duration) : ''}</span>
      <span class="where ${quiet ? 'quiet' : ''}">${statusBit(i)}</span>
    </div>`;
  }

  function render() { renderStats(); renderYears(); renderList(); }

  root.addEventListener('input', e => {
    if (e.target.id === 'q') { f.q = e.target.value; save(); renderList(); }
  });
  root.addEventListener('change', e => {
    if (e.target.id === 'category' || e.target.id === 'year') { f[e.target.id] = e.target.value; save(); renderList(); }
  });
  root.addEventListener('click', e => {
    const seg = e.target.closest('.seg button');
    if (seg) {
      const key = seg.parentElement.id;
      f[key] = seg.dataset.v;
      seg.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === seg)));
      save();
      renderList();
      return;
    }
    if (e.target.closest('#clear')) {
      Object.assign(f, { q: '', kind: 'all', where: 'all', category: 'all', year: 'all' });
      save();
      $('#q', root).value = '';
      $('#category', root).value = 'all';
      root.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === 'all')));
      renderYears();
      renderList();
      return;
    }
    const btn = e.target.closest('[data-act="play"]');
    if (btn) {
      const id = btn.closest('[data-id]').dataset.id;
      const item = store.byId(id);
      if (player.item?.id === id) return player.toggle();
      // Next up: what follows it in the same list (Recent uploads, or the folders).
      const list = btn.closest('[data-list]').dataset.list === 'recent' ? recent : filtered();
      player.play(item, { queue: list.slice(list.findIndex(i => i.id === id) + 1).filter(i => i.kind === 'audio').map(i => i.id) });
    }
  });
  // Remember which month folders are open, so a refresh doesn't fold them back up.
  root.addEventListener('toggle', e => {
    const d = e.target;
    // Browsers also send "toggle" for folders drawn open; only a real change by you is remembered.
    if (!d.matches?.('details.month') || f.q.trim() || d.open === shown[d.dataset.month]) return;
    shown[d.dataset.month] = d.open;
    folders[d.dataset.month] = d.open;
    sessionStorage.setItem('vault.folders', JSON.stringify(folders));
  }, true);

  render();
  const unsub = store.subscribe(what => { if (what === 'items') render(); });
  const unplay = player.on(() => {
    for (const row of root.querySelectorAll('.lrow')) {
      const on = player.item?.id === row.dataset.id;
      row.classList.toggle('playing', on);
      const b = row.querySelector('[data-act="play"]');
      const playing = on && player.playing;
      if (b.classList.contains('on') !== playing) { b.classList.toggle('on', playing); b.innerHTML = icon(playing ? 'pause' : 'play', 14).s; }
    }
  });
  return { destroy() { unsub(); unplay(); } };
}
