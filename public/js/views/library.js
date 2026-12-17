// Library: the band's folders, then one entry per recording session (date).
// #/library is the top; #/library/<folder id> opens one of the band's folders.
// Inside an open session: its session folders (made with + Folder), then the rest of its recordings.
import { html, raw, icon, $, fmtTime, fmtDate, fmtLength, timeAgo, accessPill, confirmDialog, promptDialog, toast, go, starBtn, folderArt, dayColor, idColor, CATEGORIES } from '../ui.js';
import { store, api, refreshItems } from '../store.js';
import { player } from '../player.js';
import { folderOf, itemFolder, homeFolder, sessionFolder, trail, pathName, childFolders, within, pickFolder, sessionFolderDialog } from '../folders.js';

const narrow = () => matchMedia('(max-width: 820px)').matches;
const canDrag = () => matchMedia('(pointer: fine)').matches;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const lengthOf = list => fmtLength(list.reduce((n, x) => n + (x.duration || 0), 0));
const byName = (a, z) => a.name.localeCompare(z.name, undefined, { numeric: true, sensitivity: 'base' });
const byTime = (a, z) => a.createdAt - z.createdAt;

const load = key => { try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; } };

// Opens a session (and one of its folders) next time the Library is drawn.
export function openInLibrary(day, folderId = null) {
  const o = load('vault.open');
  o[`s:${day}`] = true;
  if (folderId) o[`f:${folderId}`] = true;
  sessionStorage.setItem('vault.open', JSON.stringify(o));
}

export default function LibraryView(root, route) {
  const here = route.id || null;  // the open folder
  // A session folder has no page of its own: show it open inside its session instead.
  const showInSession = sf => {
    openInLibrary(sf.day, sf.id);
    setTimeout(() => go(sf.parentId && folderOf(sf.parentId) ? `#/library/${sf.parentId}` : '#/library', { replace: true }));
  };
  if (folderOf(here)?.day) { showInSession(folderOf(here)); return { destroy() {} }; }
  const f = { q: '', kind: 'all', where: 'all', category: 'all', year: 'all', ...load('vault.filters') };
  const save = () => sessionStorage.setItem('vault.filters', JSON.stringify(f));
  // Which sessions ("s:<date>") and session folders ("f:<id>") are open. Remembered while browsing.
  const open = load('vault.open');
  let recent = [], rows = [], drawn = '', firstDay = null;
  // Select mode: tick recordings and folders, then move them.
  const sel = { on: false, items: new Set(), folders: new Set() };

  root.innerHTML = html`<div class="page library">
    <nav class="crumb fcrumbs" id="crumbs" aria-label="Folders" hidden></nav>
    <div class="page-head">
      <div id="head"></div>
      <div class="head-acts">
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
    );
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
      $('#head', root).innerHTML = html`<h1>Library</h1><p>Every recording the band has added, one entry per session. Open a session to add folders to it. Everything is private to the band until you put it on the fan app.</p>`.s;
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
      <div class="stat"><b>${sessions}</b><span>${sessions === 1 ? 'session' : 'sessions'}</span></div>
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
    for (const x of store.folders) if (!x.day) for (const p of trail(x.parentId)) if (c.has(p.id)) c.get(p.id).folders++;
    return c;
  }

  // One entry per recording date: { day, folders: [{ f, items }], loose: [items] }, newest first.
  function sessionsOf(list, browsing) {
    const map = new Map();
    const get = day => { if (!map.has(day)) map.set(day, { day, folders: new Map(), loose: [] }); return map.get(day); };
    // While browsing, a session folder shows even when nothing is in it yet.
    if (browsing) for (const x of store.folders) if (x.day && (folderOf(x.parentId)?.id || null) === here) get(x.day).folders.set(x.id, { f: x, items: [] });
    for (const i of list) {
      const s = get(i.recordedOn), sf = sessionFolder(i);
      if (!sf) { s.loose.push(i); continue; }
      if (!s.folders.has(sf.id)) s.folders.set(sf.id, { f: sf, items: [] });
      s.folders.get(sf.id).items.push(i);
    }
    return [...map.values()].sort((a, z) => z.day.localeCompare(a.day)).map(s => {
      const folders = [...s.folders.values()].sort((a, z) => byName(a.f, z.f));
      for (const x of folders) x.items.sort(byTime);
      s.loose.sort(byTime);
      return { day: s.day, folders, loose: s.loose, all: [...folders.flatMap(x => x.items), ...s.loose] };
    });
  }

  const isOpen = (key, fallback) => (filtering() ? true : key in open ? open[key] : fallback);

  function renderList() {
    const list = $('#list', root);
    const put = markup => { if (markup !== drawn) { drawn = markup; list.innerHTML = markup; } };
    if (gone()) {
      return put(html`<div class="empty"><h2>This folder isn’t in the Vault any more</h2><p>Someone in the band may have deleted it. Its recordings moved up one level.</p><a class="btn" href="#/library">Back to the Library</a></div>`.s);
    }
    if (!store.items.length && !store.folders.length) {
      return put(html`<div class="empty">
        <div class="ring">${icon('upload', 28)}</div>
        <h2>The Vault is empty</h2>
        <p>Drop audio or video anywhere on this page, or whole folders from the old Drive. Recording dates are read from folder and file names like 2026-11-03.</p>
        <a class="btn primary" href="#/upload">${icon('upload', 16)} Add recordings</a>
      </div>`.s);
    }
    const browsing = !filtering();
    const q = f.q.trim().toLowerCase();
    // Browsing shows this folder's own contents. Searching and filters look inside every folder below it.
    const sessions = sessionsOf(browsing ? scope().filter(i => homeFolder(i) === here) : filtered(scope()), browsing);
    // The order things are drawn in, so "next up" in the player follows the screen.
    rows = sessions.flatMap(s => s.all);
    const fl = browsing ? childFolders(here)
      : q ? store.folders.filter(x => !x.day && x.id !== here && (!here || within(x.id, here)) && x.name.toLowerCase().includes(q)) : [];
    if (!sessions.length && !fl.length) {
      return put(browsing
        ? html`<div class="empty"><div class="ring">${icon('folder', 28)}</div><h2>This folder is empty</h2>
            <p>Open another folder or the Library, press <b>Select</b>, tick recordings and choose <b>Move to…</b>. Or add new recordings straight into this folder.</p>
            <a class="btn primary" href="#/upload?folder=${encodeURIComponent(here)}">${icon('upload', 16)} Add recordings here</a></div>`.s
        : html`<div class="empty"><h2>Nothing matches</h2><p>Try another search or clear the filters.</p><button class="btn" id="clear">Clear filters</button></div>`.s);
    }
    // The newest uploads stay pinned at the top of the Library, unless you're searching or filtering.
    const pin = narrow() ? 3 : 5;
    recent = !browsing || here || store.items.length <= pin ? [] : [...store.items].sort((a, z) => z.createdAt - a.createdAt).slice(0, pin);
    firstDay = sessions[0]?.day || null;
    const c = counts();
    let year = null;
    put(html`
      ${recent.length ? html`<section class="recent">
        <div class="day-head"><h2>${icon('upload', 14)} Recent uploads</h2><span>Newest first</span></div>
        ${recent.map(i => row(i, 'recent', html`Added ${timeAgo(i.createdAt)} · ${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })}${itemFolder(i) ? html`<span class="s-fold"> · ${icon('folder', 12)} ${folderOf(itemFolder(i)).name}</span>` : ''}`))}
      </section>` : ''}
      ${fl.length ? html`${sessions.length ? html`<div class="sec-label">Folders</div>` : ''}<section class="folders" aria-label="Folders">
        ${fl.map(x => folderRow(x, c.get(x.id), !browsing && x.parentId !== here ? pathName(x.parentId) : ''))}
      </section>` : ''}
      ${sessions.length && fl.length ? html`<div class="sec-label">Sessions</div>` : ''}
      <div class="sessions">
        ${sessions.map(s => {
          const y = s.day.slice(0, 4);
          const label = y !== year && browsing && f.year === 'all' ? html`<div class="yr" aria-hidden="true">${y}</div>` : '';
          year = y;
          return html`${label}${session(s, browsing)}`;
        })}
      </div>`.s);
  }

  function session(s, browsing) {
    const on = isOpen(`s:${s.day}`, s.day === firstDay);
    const bits = [plural(s.all.length, 'recording'), s.all.some(x => x.duration) ? lengthOf(s.all) : '', s.folders.length ? plural(s.folders.length, 'folder') : ''].filter(Boolean).map(b => b.replace(/ /g, '\u00a0')).join(' · ');
    const allPicked = s.loose.every(i => sel.items.has(i.id)) && s.folders.every(x => sel.folders.has(x.f.id));
    return html`<section class="sess ${on ? 'open' : ''}" data-day="${s.day}" data-c="${dayColor(s.day)}">
      <div class="sess-head">
        <button class="sess-tog" type="button" data-tog="s:${s.day}" aria-expanded="${on}">
          <span class="sess-cal" aria-hidden="true"><small>${fmtDate(s.day, { month: 'short' })}</small><b>${+s.day.slice(8, 10)}</b></span>
          <span class="sess-tx">
            <span class="sess-name">${fmtDate(s.day, { weekday: 'long' })} session</span>
            <span class="sess-meta">${fmtDate(s.day, { month: 'short', day: 'numeric', year: 'numeric' })} · ${bits}</span>
          </span>
          <span class="tw" aria-hidden="true"></span>
        </button>
        ${sel.on ? html`<button class="linkish" type="button" data-pick-day="${s.day}">${allPicked && s.all.length ? 'Untick session' : 'Select session'}</button>`
          : browsing ? html`<button class="btn sm sess-add" type="button" data-add-folder="${s.day}" title="Make a folder in this session">${icon('plus', 14)} Folder</button>` : ''}
      </div>
      <div class="sess-body" ${on ? '' : 'hidden'}>
        ${s.folders.map(x => sessionFolderBlock(x, browsing))}
        ${s.loose.map(i => row(i, 'main', sub(i, browsing)))}
        ${!s.all.length ? html`<p class="faint small sess-none">No recordings from this day are left outside its folders.</p>` : ''}
      </div>
    </section>`;
  }

  function sessionFolderBlock({ f: x, items: its }, browsing) {
    const on = isOpen(`f:${x.id}`, false);
    const where = !browsing && x.parentId !== here && x.parentId ? html` <span class="faint">in ${pathName(x.parentId)}</span>` : '';
    return html`<div class="sfold ${on ? 'open' : ''} ${sel.folders.has(x.id) ? 'picked' : ''}" data-sfold="${x.id}" data-day="${x.day}">
      <div class="sfold-head">
        ${sel.on ? pickBox('folder', x.id, x.name) : ''}
        <button class="sfold-tog" type="button" data-tog="f:${x.id}" aria-expanded="${on}">
          ${folderArt(34)}
          <span class="sfold-tx">
            <span class="sfold-name">${x.name}${where}</span>
            <span class="sfold-meta">${its.length ? plural(its.length, 'recording') : 'Empty'}${its.some(i => i.duration) ? ' · ' + lengthOf(its) : ''}</span>
          </span>
          <span class="tw" aria-hidden="true"></span>
        </button>
        ${browsing && !sel.on ? html`<button class="btn ghost sm" type="button" data-edit-folder="${x.id}">Edit</button>` : ''}
      </div>
      <div class="sfold-body" ${on ? '' : 'hidden'}>
        ${its.map(i => row(i, 'main', sub(i, browsing)))}
        ${!its.length ? html`<p class="faint small sess-none">Empty. Press <b>Edit</b> to choose recordings from this session${canDrag() ? ', or drag them here' : ''}.</p>` : ''}
      </div>
    </div>`;
  }

  function sub(i, browsing) {
    const home = homeFolder(i);
    return html`${CATEGORIES[i.category]}<span class="s-dur">${i.duration ? ' · ' + fmtTime(i.duration) : ''}</span>${!browsing && home !== here ? html`<span class="s-fold"> · ${icon('folder', 12)} ${pathName(home).replace(here ? pathName(here) + ' / ' : '', '')}</span>` : ''}<span class="s-file"> · ${i.files.original.name}</span>`;
  }

  function pickBox(kind, id, label) {
    const on = (kind === 'item' ? sel.items : sel.folders).has(id);
    return html`<label class="pick"><input type="checkbox" data-pick="${kind}" value="${id}" ${on ? 'checked' : ''}><span class="sr">Select ${label}</span></label>`;
  }

  function folderRow(x, n, where) {
    const its = n?.items || [];
    const bits = [n?.folders ? plural(n.folders, 'folder') : '', its.length ? plural(its.length, 'recording') : 'Empty', its.some(i => i.duration) ? lengthOf(its) : ''].filter(Boolean).join(' · ');
    return html`<div class="lrow frow ${sel.folders.has(x.id) ? 'picked' : ''}" data-folder="${x.id}" data-c="${idColor(x.id)}">
      ${sel.on ? pickBox('folder', x.id, x.name) : folderArt(40)}
      <a class="main" href="#/library/${x.id}" draggable="false"><span class="t">${x.name}</span><span class="s"><span class="s-tx">${where ? where + ' · ' : ''}${bits}</span></span></a>
      <span class="chev" aria-hidden="true"></span>
    </div>`;
  }

  function row(i, listName, sub) {
    const on = player.item?.id === i.id, playing = on && player.playing;
    const quiet = i.fan.access === 'off' && i.status !== 'queued' && i.status !== 'processing' && i.status !== 'error';
    return html`<div class="lrow ${on ? 'playing' : ''} ${sel.items.has(i.id) ? 'picked' : ''}" data-id="${i.id}" data-list="${listName}" ${!sel.on && canDrag() ? raw('draggable="true"') : ''}>
      ${sel.on ? pickBox('item', i.id, i.title) : html`<button class="play-btn ${playing ? 'on' : ''}" data-act="play" aria-label="${playing ? 'Pause' : 'Play'} ${i.title}">${icon(playing ? 'pause' : 'play', 14)}</button>`}
      <a class="main" href="#/item/${i.id}" draggable="false"><span class="t">${i.title}</span><span class="s">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span class="s-tx">${sub}</span></span></a>
      <span class="tags">${i.tags.slice(0, 2).map(t => html`<span class="tag">${t}</span>`)}</span>
      ${starBtn(i.id)}
      <span class="dur">${i.duration ? fmtTime(i.duration) : ''}</span>
      <span class="where ${quiet ? 'quiet' : ''}">${statusBit(i)}</span>
    </div>`;
  }

  // Opening and closing changes the screen in place: nothing is redrawn under your finger.
  function setOpen(key, on) {
    const b = root.querySelector(`[data-tog="${CSS.escape(key)}"]`);
    if (!b) return;
    const box = b.closest('.sess, .sfold');
    box.classList.toggle('open', on);
    b.setAttribute('aria-expanded', String(on));
    box.querySelector(':scope > .sess-body, :scope > .sfold-body').hidden = !on;
    if (filtering()) return;
    open[key] = on;
    sessionStorage.setItem('vault.open', JSON.stringify(open));
    drawn = '';  // the next redraw must keep this
  }

  // ---------- session folders ----------
  // The session's recordings that a folder there can hold (while browsing: the ones shown in it).
  const sessionItems = day => store.items.filter(i => i.recordedOn === day && homeFolder(i) === here).sort(byTime);

  async function addFolder(day) {
    const made = await sessionFolderDialog({ day, parentId: here, list: sessionItems(day) });
    if (!made) return;
    open[`s:${day}`] = true;
    open[`f:${made.id}`] = true;
    sessionStorage.setItem('vault.open', JSON.stringify(open));
    renderList();
    const n = store.items.filter(i => i.folderId === made.id).length;
    toast(`Made the folder “${made.name}”${n ? ` with ${plural(n, 'recording')}` : ''}.`);
  }

  async function editFolder(id) {
    const x = folderOf(id);
    if (!x) return;
    const saved = await sessionFolderDialog({ day: x.day, parentId: x.parentId || null, folder: x, list: sessionItems(x.day) });
    if (saved) toast('Folder saved.');
  }

  // ---------- drag and drop (mouse only): a recording onto a folder, or back into its session ----------
  let dragId = null;
  function dropTarget(e) {
    const it = store.byId(dragId);
    if (!it) return null;
    const sfold = e.target.closest('.sfold');
    if (sfold) return sfold.dataset.day === it.recordedOn && it.folderId !== sfold.dataset.sfold ? { el: sfold, to: sfold.dataset.sfold } : null;
    const sess = e.target.closest('.sess');
    if (sess) return sess.dataset.day === it.recordedOn && sessionFolder(it) && !filtering() ? { el: sess, to: here } : null;
    const fr = e.target.closest('.frow[data-folder]');
    if (fr) return fr.dataset.folder !== itemFolder(it) ? { el: fr, to: fr.dataset.folder } : null;
    return null;
  }
  let over = null;
  const mark = el => { if (over === el) return; over?.classList.remove('drop-ok'); over = el; el?.classList.add('drop-ok'); };
  root.addEventListener('dragstart', e => {
    const r = e.target.closest?.('.lrow[data-id]');
    if (!r || sel.on) return;
    dragId = r.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-vault-item', dragId);
    r.classList.add('dragging');
  });
  root.addEventListener('dragend', () => { root.querySelector('.lrow.dragging')?.classList.remove('dragging'); dragId = null; mark(null); });
  root.addEventListener('dragover', e => {
    if (!dragId) return;
    const t = dropTarget(e);
    mark(t?.el || null);
    if (t) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
  });
  root.addEventListener('drop', async e => {
    if (!dragId) return;
    const t = dropTarget(e), it = store.byId(dragId);
    mark(null);
    if (!t || !it) return;
    e.preventDefault();
    try {
      await api('POST', '/api/library/move', { items: [it.id], to: t.to || null });
      if (folderOf(t.to)?.day) { open[`f:${t.to}`] = true; sessionStorage.setItem('vault.open', JSON.stringify(open)); }
      await refreshItems();
      toast(`Moved “${it.title}” to ${t.to ? `“${folderOf(t.to)?.name}”` : 'the session'}.`);
    } catch (er) { toast(er.message, 'err'); }
  });

  // ---------- select mode ----------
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
    // The same recording can show twice (Recent uploads and its session): keep both boxes in step.
    for (const box of root.querySelectorAll(`input[data-pick="${kind}"]`)) {
      if (box.value !== id) continue;
      box.checked = on;
      box.closest('.lrow, .sfold')?.classList.toggle('picked', on);
    }
    renderSelbar();
  }

  async function moveSelected() {
    const fos = [...sel.folders];
    // A recording inside a folder that's moving goes along with it.
    const items = [...sel.items].filter(id => { const i = store.byId(id); return i && !fos.some(fid => within(itemFolder(i), fid)); });
    const what = [items.length && plural(items.length, 'recording'), fos.length && plural(fos.length, 'folder')].filter(Boolean).join(' and ');
    // Recordings from one session (and no folders) can also go into that session's folders.
    const days = new Set(items.map(id => store.byId(id)?.recordedOn));
    const day = !fos.length && days.size === 1 ? [...days][0] : null;
    const to = await pickFolder({ title: `Move ${what || 'nothing'}`, body: 'Pick a folder. Only the Vault changes: the files on the studio PC stay where they are.', current: here, skip: new Set(fos), day });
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
    const tog = e.target.closest('[data-tog]');
    if (tog) return setOpen(tog.dataset.tog, tog.getAttribute('aria-expanded') !== 'true');
    const add = e.target.closest('[data-add-folder]');
    if (add) return addFolder(add.dataset.addFolder);
    const edit = e.target.closest('[data-edit-folder]');
    if (edit) return editFolder(edit.dataset.editFolder);
    if (e.target.closest('#selectMode')) return setSelect(!sel.on);
    if (e.target.closest('#selDone')) return setSelect(false);
    if (e.target.closest('#selMove')) return moveSelected();
    if (e.target.closest('#selAll')) {
      for (const box of root.querySelectorAll('input[data-pick]')) (box.dataset.pick === 'item' ? sel.items : sel.folders).add(box.value);
      for (const i of rows) sel.items.add(i.id);
      renderList(); renderSelbar();
      return;
    }
    const day = e.target.closest('[data-pick-day]');
    if (day) {
      // A session's own recordings and its folders (whatever is inside them goes along).
      const box = day.closest('.sess');
      const picks = [...box.querySelectorAll('.sfold-head input[data-pick], .sess-body > .lrow input[data-pick]')];
      const all = picks.every(p => p.checked);
      for (const p of picks) toggle(p.dataset.pick, p.value, !all);
      day.textContent = all ? 'Select session' : 'Untick session';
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
      // Next up: what follows it in the same list (Recent uploads, or the sessions).
      const list = btn.closest('[data-list]').dataset.list === 'recent' ? recent : rows;
      player.play(item, { queue: list.slice(list.findIndex(i => i.id === id) + 1).filter(i => i.kind === 'audio').map(i => i.id) });
    }
  });

  render();
  // A folder someone else just made may not be here yet: ask the studio PC once.
  if (gone()) refreshItems().catch(() => {});
  const unsub = store.subscribe(what => {
    if (what !== 'items') return;
    // Forget picks of things that are gone.
    for (const id of sel.items) if (!store.byId(id)) sel.items.delete(id);
    for (const id of sel.folders) if (!folderOf(id)) sel.folders.delete(id);
    // Someone opened a session folder's address: show it in place.
    if (folderOf(here)?.day) return showInSession(folderOf(here));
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
