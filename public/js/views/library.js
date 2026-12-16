// Library: the band's folders, then the recordings grouped by recording date.
// #/library is the top; #/library/<folder id> opens a folder.
import { html, icon, $, fmtTime, fmtDate, fmtLength, timeAgo, accessPill, confirmDialog, promptDialog, toast, go, starBtn, CATEGORIES } from '../ui.js';
import { store, api, refreshItems } from '../store.js';
import { player } from '../player.js';
import { folderOf, itemFolder, trail, pathName, childFolders, within, newFolder, pickFolder } from '../folders.js';

const narrow = () => matchMedia('(max-width: 820px)').matches;
const monthName = ym => new Date(`${ym}-15T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const lengthOf = list => fmtLength(list.reduce((n, x) => n + (x.duration || 0), 0));

const saved = () => { try { return JSON.parse(sessionStorage.getItem('vault.filters')) || {}; } catch { return {}; } };

export default function LibraryView(root, route) {
  const here = route.id || null;  // the open folder
  const f = { q: '', kind: 'all', where: 'all', category: 'all', year: 'all', ...saved() };
  const save = () => sessionStorage.setItem('vault.filters', JSON.stringify(f));
  const folders = (() => { try { return JSON.parse(sessionStorage.getItem('vault.folders')) || {}; } catch { return {}; } })();
  const shown = {};  // how each month was last drawn
  let recent = [], rows = [];
  // Select mode: tick recordings and folders, then move them.
  const sel = { on: false, items: new Set(), folders: new Set() };

  root.innerHTML = html`<div class="page library">
    <nav class="crumb fcrumbs" id="crumbs" aria-label="Folders" hidden></nav>
    <div class="page-head">
      <div id="head"></div>
      <div class="head-acts">
        <button class="btn" id="newFolder">${icon('folder', 16)} New folder</button>
        <a class="btn primary" href="#/upload${here ? `?folder=${encodeURIComponent(here)}` : ''}">${icon('upload', 16)} <span class="lbl">Add recordings</span></a>
      </div>
    </div>
    <div class="stats" id="stats"></div>
    <div class="toolbar">
      <label class="search"><span class="sr">Search the library</span>${icon('search', 16)}<input type="search" id="q" placeholder="${here ? 'Search this folder' : 'Search titles, tags, notes and folders'}" value="${f.q}"></label>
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
      <button class="btn" id="selectMode" aria-pressed="false">${icon('check', 15)} Select</button>
    </div>
    <div id="list"></div>
    <div class="selbar" id="selbar" hidden></div>
  </div>`.s;

  const gone = () => here && !folderOf(here);
  // Everything in the open folder, at any depth (the whole Library at the top).
  const scope = () => (here ? store.items.filter(i => within(itemFolder(i), here)) : store.items);
  const filtering = () => !!f.q.trim() || f.kind !== 'all' || f.where !== 'all' || f.category !== 'all' || f.year !== 'all';

  function filtered(list) {
    const q = f.q.trim().toLowerCase();
    return list.filter(i =>
      (f.kind === 'all' || i.kind === f.kind) &&
      (f.where === 'all' || (f.where === 'private' ? i.fan.access === 'off' : i.fan.access !== 'off')) &&
      (f.category === 'all' || i.category === f.category) &&
      (f.year === 'all' || i.recordedOn.startsWith(f.year)) &&
      (!q || [i.title, i.notes, i.tags.join(' '), i.files.original.name, CATEGORIES[i.category], pathName(itemFolder(i))].join(' ').toLowerCase().includes(q))
    ).sort((a, z) => z.recordedOn.localeCompare(a.recordedOn) || a.createdAt - z.createdAt);
  }

  function renderHead() {
    const crumbs = $('#crumbs', root);
    crumbs.hidden = !here;
    if (gone()) {
      crumbs.innerHTML = html`<a href="#/library">Library</a>`.s;
      $('#head', root).innerHTML = html`<h1>Folder not found</h1>`.s;
      return;
    }
    if (!here) {
      $('#head', root).innerHTML = html`<h1>Library</h1><p>Every recording the band has added. Everything is private to the band until you put it on the fan app.</p>`.s;
      return;
    }
    const t = trail(here);
    crumbs.innerHTML = html`<a href="#/library">Library</a>${t.slice(0, -1).map(x => html`<span aria-hidden="true">/</span><a href="#/library/${x.id}">${x.name}</a>`)}`.s;
    $('#head', root).innerHTML = html`<h1 class="fhead">${icon('folder', 24)}<span>${t.at(-1).name}</span></h1>
      <div class="facts">
        <button class="btn ghost sm" data-fact="rename">Rename</button>
        <button class="btn ghost sm" data-fact="move">Move</button>
        <button class="btn ghost sm" data-fact="delete">Delete folder</button>
      </div>`.s;
  }

  function renderYears() {
    const years = [...new Set(scope().map(i => i.recordedOn.slice(0, 4)))].sort().reverse();
    if (f.year !== 'all' && !years.includes(f.year)) f.year = 'all';
    $('#year', root).innerHTML = html`<option value="all">All years</option>${years.map(y => html`<option value="${y}" ${f.year === y ? 'selected' : ''}>${y}</option>`)}`.s;
  }

  function renderStats() {
    const all = scope();
    const secs = all.reduce((n, i) => n + (i.duration || 0), 0);
    const onFan = all.filter(i => i.fan.access !== 'off').length;
    const sessions = new Set(all.map(i => i.recordedOn)).size;
    $('#stats', root).innerHTML = html`
      <div class="stat"><b>${all.length}</b><span>${all.length === 1 ? 'recording' : 'recordings'}</span></div>
      <div class="stat"><b>${sessions}</b><span>${sessions === 1 ? 'session day' : 'session days'}</span></div>
      <div class="stat"><b>${secs >= 3600 ? Math.round(secs / 3600) + ' hr' : Math.round(secs / 60) + ' min'}</b><span>of music</span></div>
      <div class="stat"><b>${onFan}</b><span>on the fan app</span></div>`.s;
    $('#stats', root).hidden = !all.length || gone();
  }

  function statusBit(i) {
    if (i.status === 'queued' || i.status === 'processing') return html`<span class="pill" title="${i.statusNote}"><span class="spinner"></span>Processing</span>`;
    if (i.status === 'error') return html`<span class="pill error" title="${i.statusNote}">${icon('info', 13)}Needs a look</span>`;
    return accessPill(i.fan.access);
  }

  // How many recordings and folders sit inside each folder, at any depth.
  function counts() {
    const c = new Map(store.folders.map(x => [x.id, { items: [], folders: 0 }]));
    for (const i of store.items) for (const x of trail(itemFolder(i))) c.get(x.id)?.items.push(i);
    for (const x of store.folders) for (const p of trail(x.parentId)) if (c.has(p.id)) c.get(p.id).folders++;
    return c;
  }

  function renderList() {
    const list = $('#list', root);
    if (gone()) {
      list.innerHTML = html`<div class="empty"><h2>This folder isn’t in the Vault any more</h2><p>Someone in the band may have deleted it. Its recordings moved up one level.</p><a class="btn" href="#/library">Back to the Library</a></div>`.s;
      return;
    }
    if (!store.items.length && !store.folders.length) {
      list.innerHTML = html`<div class="empty">
        <div class="ring">${icon('upload', 28)}</div>
        <h2>The Vault is empty</h2>
        <p>Drop audio or video anywhere on this page, or whole folders from the old Drive. Recording dates are read from folder and file names like 2026-11-03.</p>
        <a class="btn primary" href="#/upload">${icon('upload', 16)} Add recordings</a>
      </div>`.s;
      return;
    }
    const browsing = !filtering();
    const q = f.q.trim().toLowerCase();
    // Browsing shows this folder's own contents. Searching and filters look inside every folder below it.
    rows = browsing ? scope().filter(i => itemFolder(i) === here).sort((a, z) => z.recordedOn.localeCompare(a.recordedOn) || a.createdAt - z.createdAt)
      : filtered(scope());
    const fl = browsing ? childFolders(here)
      : q ? store.folders.filter(x => x.id !== here && (!here || within(x.id, here)) && x.name.toLowerCase().includes(q)) : [];
    if (!rows.length && !fl.length) {
      list.innerHTML = browsing
        ? html`<div class="empty"><div class="ring">${icon('folder', 28)}</div><h2>This folder is empty</h2>
            <p>Open another folder or the Library, press <b>Select</b>, tick recordings and choose <b>Move</b>. Or add new recordings straight into this folder.</p>
            <a class="btn primary" href="#/upload?folder=${encodeURIComponent(here)}">${icon('upload', 16)} Add recordings here</a></div>`
          .s
        : html`<div class="empty"><h2>Nothing matches</h2><p>Try another search or clear the filters.</p><button class="btn" id="clear">Clear filters</button></div>`.s;
      return;
    }
    // The newest uploads stay pinned at the top of the Library, unless you're searching or filtering.
    const pin = narrow() ? 3 : 5;
    recent = !browsing || here || store.items.length <= pin ? [] : [...store.items].sort((a, z) => z.createdAt - a.createdAt).slice(0, pin);
    // One section per month, with the session days inside.
    const months = new Map();
    for (const i of rows) {
      const m = i.recordedOn.slice(0, 7);
      if (!months.has(m)) months.set(m, new Map());
      const days = months.get(m);
      if (!days.has(i.recordedOn)) days.set(i.recordedOn, []);
      days.get(i.recordedOn).push(i);
    }
    const firstMonth = months.keys().next().value;
    const c = counts();
    const sub = i => html`${CATEGORIES[i.category]}<span class="s-dur">${i.duration ? ' · ' + fmtTime(i.duration) : ''}</span>${!browsing && itemFolder(i) !== here ? html`<span class="s-fold"> · ${icon('folder', 12)} ${pathName(itemFolder(i)).replace(here ? pathName(here) + ' / ' : '', '')}</span>` : ''}<span class="s-file"> · ${i.files.original.name}</span>`;
    list.innerHTML = html`
      ${recent.length ? html`<section class="recent">
        <div class="day-head"><h2>${icon('upload', 14)} Recent uploads</h2><span>Newest first</span></div>
        ${recent.map(i => row(i, 'recent', html`Added ${timeAgo(i.createdAt)} · ${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })}${itemFolder(i) ? html`<span class="s-fold"> · ${icon('folder', 12)} ${folderOf(itemFolder(i)).name}</span>` : ''}`))}
      </section>` : ''}
      ${fl.length ? html`<section class="folders" aria-label="Folders">
        ${fl.map(x => folderRow(x, c.get(x.id), !browsing && x.parentId !== here ? pathName(x.parentId) : ''))}
      </section>` : ''}
      ${rows.length && fl.length && browsing ? html`<div class="sec-label">${here ? 'In this folder' : 'Not in a folder'}</div>` : ''}
      ${[...months].map(([m, days]) => {
        const its = [...days.values()].flat();
        const open = !browsing || (m in folders ? folders[m] : (narrow() ? m === firstMonth : true));
        shown[m] = open;
        return html`<details class="month" data-month="${m}" ${open ? 'open' : ''}>
          <summary><span class="m-name">${monthName(m)}</span><span class="m-meta">${plural(days.size, 'day')} · ${plural(its.length, 'recording')}${its.some(x => x.duration) ? ' · ' + lengthOf(its) : ''}</span></summary>
          ${[...days].map(([day, dayItems]) => html`<section class="day" data-day="${day}">
            <div class="day-head"><h2>${fmtDate(day)}</h2><span>${plural(dayItems.length, 'recording')}${dayItems.some(x => x.duration) ? ' · ' + lengthOf(dayItems) : ''}</span>
              ${sel.on ? html`<button class="linkish" data-pick-day="${day}">Select day</button>` : ''}</div>
            ${dayItems.map(i => row(i, 'main', sub(i)))}
          </section>`)}
        </details>`;
      })}`.s;
  }

  function pickBox(kind, id, label) {
    const on = (kind === 'item' ? sel.items : sel.folders).has(id);
    return html`<label class="pick"><input type="checkbox" data-pick="${kind}" value="${id}" ${on ? 'checked' : ''}><span class="sr">Select ${label}</span></label>`;
  }

  function folderRow(x, n, where) {
    const its = n?.items || [];
    const bits = [n?.folders ? plural(n.folders, 'folder') : '', its.length ? plural(its.length, 'recording') : 'Empty', its.some(i => i.duration) ? lengthOf(its) : ''].filter(Boolean).join(' · ');
    return html`<div class="lrow frow ${sel.folders.has(x.id) ? 'picked' : ''}" data-folder="${x.id}">
      ${sel.on ? pickBox('folder', x.id, x.name) : html`<span class="fold-ic">${icon('folder', 18)}</span>`}
      <a class="main" href="#/library/${x.id}"><span class="t">${x.name}</span><span class="s"><span class="s-tx">${where ? where + ' · ' : ''}${bits}</span></span></a>
      <span class="chev" aria-hidden="true"></span>
    </div>`;
  }

  function row(i, listName, sub) {
    const on = player.item?.id === i.id, playing = on && player.playing;
    const quiet = i.fan.access === 'off' && i.status !== 'queued' && i.status !== 'processing' && i.status !== 'error';
    return html`<div class="lrow ${on ? 'playing' : ''} ${sel.items.has(i.id) ? 'picked' : ''}" data-id="${i.id}" data-list="${listName}">
      ${sel.on ? pickBox('item', i.id, i.title) : html`<button class="play-btn ${playing ? 'on' : ''}" data-act="play" aria-label="${playing ? 'Pause' : 'Play'} ${i.title}">${icon(playing ? 'pause' : 'play', 14)}</button>`}
      <a class="main" href="#/item/${i.id}"><span class="t">${i.title}</span><span class="s">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span class="s-tx">${sub}</span></span></a>
      <span class="tags">${i.tags.slice(0, 2).map(t => html`<span class="tag">${t}</span>`)}</span>
      ${starBtn(i.id)}
      <span class="dur">${i.duration ? fmtTime(i.duration) : ''}</span>
      <span class="where ${quiet ? 'quiet' : ''}">${statusBit(i)}</span>
    </div>`;
  }

  function renderSelbar() {
    const bar = $('#selbar', root);
    bar.hidden = !sel.on;
    if (!sel.on) return;
    const n = sel.items.size + sel.folders.size;
    const what = [sel.items.size && plural(sel.items.size, 'recording'), sel.folders.size && plural(sel.folders.size, 'folder')].filter(Boolean).join(', ');
    bar.innerHTML = html`<span class="sel-n">${n ? `${what} selected` : 'Tick what you want to move'}</span>
      <span class="sel-acts">
        <button class="btn ghost sm" id="selAll">Select all</button>
        <button class="btn primary sm" id="selMove" ${n ? '' : 'disabled'}>${icon('folder', 14)} Move to…</button>
        <button class="btn sm" id="selDone">Done</button>
      </span>`.s;
  }

  function setSelect(on) {
    sel.on = on;
    if (!on) { sel.items.clear(); sel.folders.clear(); }
    const b = $('#selectMode', root);
    b.setAttribute('aria-pressed', String(on));
    root.querySelector('.library').classList.toggle('selecting', on);
    renderList();
    renderSelbar();
  }

  function toggle(kind, id, on) {
    const set = kind === 'item' ? sel.items : sel.folders;
    if (on) set.add(id); else set.delete(id);
    // The same recording can show twice (Recent uploads and its day): keep both boxes in step.
    for (const box of root.querySelectorAll(`input[data-pick="${kind}"]`)) {
      if (box.value !== id) continue;
      box.checked = on;
      box.closest('.lrow')?.classList.toggle('picked', on);
    }
    renderSelbar();
  }

  async function moveSelected() {
    const items = [...sel.items], fos = [...sel.folders];
    const what = [items.length && plural(items.length, 'recording'), fos.length && plural(fos.length, 'folder')].filter(Boolean).join(' and ');
    const to = await pickFolder({ title: `Move ${what}`, body: 'Pick a folder. Only the Vault changes: the files on the studio PC stay where they are.', current: here, skip: new Set(fos) });
    if (to === undefined) return;
    try {
      await api('POST', '/api/library/move', { items, folders: fos, to });
      await refreshItems();
      toast(`Moved ${what} to ${to ? `“${folderOf(to)?.name}”` : 'the Library'}.`);
      setSelect(false);
    } catch (e) { toast(e.message, 'err'); }
  }

  async function folderAction(act) {
    const folder = folderOf(here);
    if (!folder) return;
    if (act === 'rename') {
      const name = await promptDialog({ title: 'Rename folder', body: '', label: 'Folder name', value: folder.name, ok: 'Rename' });
      if (name == null || !name.trim() || name.trim() === folder.name) return;
      try { await api('PATCH', `/api/folders/${here}`, { name }); await refreshItems(); } catch (e) { toast(e.message, 'err'); }
    } else if (act === 'move') {
      const to = await pickFolder({ title: `Move “${folder.name}”`, body: 'Everything inside it moves too.', current: folder.parentId, skip: new Set([here]) });
      if (to === undefined || to === (folder.parentId || null)) return;
      try { await api('POST', '/api/library/move', { folders: [here], to }); await refreshItems(); toast(`Moved to ${to ? `“${folderOf(to)?.name}”` : 'the top of the Library'}.`); }
      catch (e) { toast(e.message, 'err'); }
    } else if (act === 'delete') {
      const up = folderOf(folder.parentId);
      const ok = await confirmDialog({
        title: `Delete the folder “${folder.name}”?`,
        body: `No recordings are deleted. Everything inside moves up to ${up ? `“${up.name}”` : 'the top of the Library'}.`,
        ok: 'Delete folder', danger: true
      });
      if (!ok) return;
      try {
        const { parentId } = await api('DELETE', `/api/folders/${here}`);
        await refreshItems();
        toast(`Deleted “${folder.name}”.`);
        go(parentId ? `#/library/${parentId}` : '#/library', { replace: true });
      } catch (e) { toast(e.message, 'err'); }
    }
  }

  function render() { renderHead(); renderStats(); renderYears(); renderList(); renderSelbar(); }

  root.addEventListener('input', e => {
    if (e.target.id === 'q') { f.q = e.target.value; save(); renderList(); }
  });
  root.addEventListener('change', e => {
    if (e.target.id === 'category' || e.target.id === 'year') { f[e.target.id] = e.target.value; save(); renderList(); }
    if (e.target.matches('input[data-pick]')) toggle(e.target.dataset.pick, e.target.value, e.target.checked);
  });
  root.addEventListener('click', async e => {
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
    if (e.target.closest('#newFolder')) {
      const made = await newFolder(here);
      if (made) toast(`Made the folder “${made.name}”.`);
      return;
    }
    if (e.target.closest('#selectMode')) return setSelect(!sel.on);
    if (e.target.closest('#selDone')) return setSelect(false);
    if (e.target.closest('#selMove')) return moveSelected();
    if (e.target.closest('#selAll')) {
      for (const i of rows) sel.items.add(i.id);
      for (const r of root.querySelectorAll('.frow[data-folder]')) sel.folders.add(r.dataset.folder);
      renderList(); renderSelbar();
      return;
    }
    const day = e.target.closest('[data-pick-day]');
    if (day) {
      const ids = rows.filter(i => i.recordedOn === day.dataset.pickDay).map(i => i.id);
      const all = ids.every(id => sel.items.has(id));
      for (const id of ids) toggle('item', id, !all);
      return;
    }
    const fact = e.target.closest('[data-fact]');
    if (fact) return folderAction(fact.dataset.fact);
    // While selecting, tapping a row ticks it instead of opening it.
    if (sel.on) {
      const r = e.target.closest('.lrow');
      if (r && !e.target.closest('label.pick')) {
        e.preventDefault();
        const box = r.querySelector('input[data-pick]');
        if (box) toggle(box.dataset.pick, box.value, !box.checked);
      }
      return;
    }
    const btn = e.target.closest('[data-act="play"]');
    if (btn) {
      const id = btn.closest('[data-id]').dataset.id;
      const item = store.byId(id);
      if (player.item?.id === id) return player.toggle();
      // Next up: what follows it in the same list (Recent uploads, or the folders).
      const list = btn.closest('[data-list]').dataset.list === 'recent' ? recent : rows;
      player.play(item, { queue: list.slice(list.findIndex(i => i.id === id) + 1).filter(i => i.kind === 'audio').map(i => i.id) });
    }
  });
  // Remember which months are open, so a refresh doesn't fold them back up.
  root.addEventListener('toggle', e => {
    const d = e.target;
    // Browsers also send "toggle" for months drawn open; only a real change by you is remembered.
    if (!d.matches?.('details.month') || filtering() || d.open === shown[d.dataset.month]) return;
    shown[d.dataset.month] = d.open;
    folders[d.dataset.month] = d.open;
    sessionStorage.setItem('vault.folders', JSON.stringify(folders));
  }, true);

  render();
  // A folder someone else just made may not be here yet: ask the studio PC once.
  if (gone()) refreshItems().catch(() => {});
  const unsub = store.subscribe(what => {
    if (what !== 'items') return;
    // Forget picks of things that are gone.
    for (const id of sel.items) if (!store.byId(id)) sel.items.delete(id);
    for (const id of sel.folders) if (!folderOf(id)) sel.folders.delete(id);
    render();
  });
  const unplay = player.on(() => {
    for (const row of root.querySelectorAll('.lrow[data-id]')) {
      const on = player.item?.id === row.dataset.id;
      row.classList.toggle('playing', on);
      const b = row.querySelector('[data-act="play"]');
      if (!b) continue;
      const playing = on && player.playing;
      if (b.classList.contains('on') !== playing) { b.classList.toggle('on', playing); b.innerHTML = icon(playing ? 'pause' : 'play', 14).s; }
    }
  });
  return { destroy() { unsub(); unplay(); } };
}
