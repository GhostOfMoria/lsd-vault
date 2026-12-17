// Folders the band makes to keep the Library tidy.
// They exist only inside the Vault: the files on the studio PC stay in their date folders.
// Two kinds:
//  - the band's own folders (no day), which can hold anything, and
//  - session folders (folder.day = 'YYYY-MM-DD'), which sit inside one recording session in the
//    Library and only hold recordings from that date.
import { html, icon, promptDialog, toast, fmtDate, fmtTime } from './ui.js';
import { store, api, refreshItems } from './store.js';

export const folderOf = id => (id && store.folders.find(f => f.id === id)) || null;
// The folder a recording is in (null: the top of the Library).
export const itemFolder = i => folderOf(i.folderId)?.id || null;
// The session folder a recording is in, if any (only when the dates match).
export const sessionFolder = i => { const f = folderOf(i.folderId); return f?.day && f.day === i.recordedOn ? f : null; };
// Where a recording shows up when browsing: a session folder's recordings show in the folder around it.
export const homeFolder = i => { const f = folderOf(i.folderId); return f?.day ? (folderOf(f.parentId)?.id || null) : (f?.id || null); };
// The session folders of one date inside folder `parentId` (null: the top of the Library).
export const sessionFolders = (parentId, day) => store.folders.filter(f => f.day === day && (folderOf(f.parentId)?.id || null) === (parentId || null)).sort(byName);

// The folders from the top of the Library down to `id`.
export function trail(id) {
  const out = [];
  for (let f = folderOf(id); f && out.length < 100; f = folderOf(f.parentId)) out.unshift(f);
  return out;
}
export const pathName = id => trail(id).map(f => f.name).join(' / ');

function byName(a, z) { return a.name.localeCompare(z.name, undefined, { numeric: true, sensitivity: 'base' }); }
// The band's own folders inside `id`. Session folders show inside their session instead.
export const childFolders = id => store.folders.filter(f => !f.day && (folderOf(f.parentId)?.id || null) === (id || null)).sort(byName);

// True when folder `id` is `ancestorId` or somewhere inside it.
export function within(id, ancestorId) {
  for (let f = folderOf(id), n = 0; f && n < 100; f = folderOf(f.parentId), n++) if (f.id === ancestorId) return true;
  return false;
}

// Every folder in order, indented, leaving out `skip` and what's inside them.
export function tree(skip = new Set()) {
  const out = [];
  const walk = (parentId, depth) => {
    for (const f of childFolders(parentId)) {
      if (skip.has(f.id)) continue;
      out.push({ f, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

// Menu options with each folder's full path ("2019 / Basement"), so a closed menu still says where.
// With `day`, the session folders of that date are offered too.
export const folderOptions = (selected, top = 'Library (no folder)', day = null) => {
  const ses = day ? store.folders.filter(f => f.day === day).sort((a, z) => pathName(a.id).localeCompare(pathName(z.id))) : [];
  return html`
  <option value="" ${selected ? '' : 'selected'}>${top}</option>
  ${tree().map(({ f }) => html`<option value="${f.id}" ${f.id === selected ? 'selected' : ''}>${pathName(f.id)}</option>`)}
  ${ses.length ? html`<optgroup label="This session (${fmtDate(day, { month: 'short', day: 'numeric', year: 'numeric' })})">${ses.map(f => html`<option value="${f.id}" ${f.id === selected ? 'selected' : ''}>${pathName(f.id)}</option>`)}</optgroup>` : ''}`;
};

export async function newFolder(parentId) {
  const parent = folderOf(parentId);
  const name = await promptDialog({
    title: 'New folder',
    body: parent ? `It goes inside “${parent.name}”.` : 'It goes at the top of the Library.',
    label: 'Folder name', placeholder: 'Basement sessions', ok: 'Make folder'
  });
  if (name == null || !name.trim()) return null;
  try {
    const { folder } = await api('POST', '/api/folders', { name, parentId: parent?.id || null });
    await refreshItems();
    return folder;
  } catch (e) { toast(e.message, 'err'); return null; }
}

// Asks where to move things. Resolves to a folder id, null for the top of the Library, or undefined if canceled.
// With `day`, that session's folders are offered at the top.
export function pickFolder({ title, body = '', current = null, skip = new Set(), ok = 'Move here', day = null }) {
  return new Promise(resolve => {
    let chosen = folderOf(current)?.id || '';
    const ses = day ? store.folders.filter(f => f.day === day).sort(byName) : [];
    const d = document.createElement('dialog');
    d.className = 'fpick-dialog';
    const draw = () => {
      d.innerHTML = html`<form method="dialog">
        <h2>${title}</h2>${body ? html`<p>${body}</p>` : ''}
        <div class="folder-list" role="radiogroup" aria-label="Folders">
          <label class="fpick-row"><input type="radio" name="fp" value="" ${chosen ? '' : 'checked'}>${icon('library', 16)}<span>Library <span class="faint">(no folder)</span></span></label>
          ${tree(skip).map(({ f, depth }) => html`<label class="fpick-row" style="padding-left:${12 + depth * 20}px"><input type="radio" name="fp" value="${f.id}" ${f.id === chosen ? 'checked' : ''}>${icon('folder', 16)}<span>${f.name}</span></label>`)}
          ${ses.length ? html`<div class="fpick-gl">Folders in the ${fmtDate(day, { month: 'short', day: 'numeric' })} session</div>
            ${ses.map(f => html`<label class="fpick-row"><input type="radio" name="fp" value="${f.id}" ${f.id === chosen ? 'checked' : ''}>${icon('folder', 16)}<span>${f.name}${f.parentId ? html` <span class="faint">in ${pathName(f.parentId)}</span>` : ''}</span></label>`)}` : ''}
        </div>
        <div class="acts"><button class="btn ghost" type="button" data-new style="margin-right:auto">${icon('plus', 15)} New folder</button><button class="btn ghost" value="no" type="button">Cancel</button><button class="btn primary" value="yes">${ok}</button></div>
      </form>`.s;
      d.querySelector('input:checked')?.scrollIntoView({ block: 'nearest' });
    };
    draw();
    document.body.append(d);
    d.addEventListener('change', e => { if (e.target.name === 'fp') chosen = e.target.value; });
    d.addEventListener('click', async e => {
      if (e.target.closest('[value="no"]')) return d.close('no');
      if (!e.target.closest('[data-new]')) return;
      // The new folder goes inside the one that's picked, and is picked right away.
      const f = await newFolder(chosen || null);
      if (f) { chosen = f.id; draw(); }
    });
    d.addEventListener('close', () => { resolve(d.returnValue === 'yes' ? (chosen || null) : undefined); d.remove(); });
    d.showModal();
    d.querySelector('input:checked')?.focus();
  });
}

// Make a folder inside one session, or change one: its name and which of the session's recordings
// are in it, all in one place. `list` is the session's recordings. Resolves to the folder, or null.
export function sessionFolderDialog({ day, parentId = null, folder = null, list = [], tick = [] }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'sfold-dialog';
    const when = `${fmtDate(day, { weekday: 'long' })} session (${fmtDate(day, { month: 'short', day: 'numeric', year: 'numeric' })})`;
    const isIn = i => (folder ? i.folderId === folder.id : tick.includes(i.id));
    d.innerHTML = html`<form method="dialog">
      <h2>${folder ? 'Edit folder' : 'New folder'}</h2>
      <p>In the ${when}. Only recordings from this session can go in it.</p>
      <div class="field" style="margin-top:14px"><label for="sf-name">Folder name</label><input id="sf-name" type="text" required maxlength="80" value="${folder?.name || ''}" placeholder="Set 1, Warm-up, Keepers…"></div>
      ${list.length ? html`<div class="sf-head"><b>What goes in it</b><button class="linkish" type="button" data-all>Tick all</button></div>
      <div class="sf-list">
        ${list.map(i => {
          const other = sessionFolder(i);
          return html`<label class="sf-row"><input type="checkbox" value="${i.id}" ${isIn(i) ? 'checked' : ''}>
            <span class="sf-t"><b>${i.title}</b><span>${i.duration ? fmtTime(i.duration) : ''}${other && other.id !== folder?.id ? html` · now in “${other.name}”` : ''}</span></span></label>`;
        })}
      </div>` : ''}
      <p class="err-text" role="alert"></p>
      <div class="acts">
        ${folder ? html`<button class="btn danger" type="button" data-del style="margin-right:auto">Delete folder</button>` : ''}
        <button class="btn ghost" value="no" type="button">Cancel</button>
        <button class="btn primary" value="yes">${folder ? 'Save' : 'Make folder'}</button>
      </div>
    </form>`.s;
    document.body.append(d);
    const name = d.querySelector('#sf-name');
    const err = d.querySelector('.err-text');
    let busy = false;
    d.addEventListener('click', async e => {
      if (e.target.closest('[value="no"]')) return d.close('no');
      if (e.target.closest('[data-all]')) {
        const boxes = [...d.querySelectorAll('.sf-row input')];
        const on = !boxes.every(b => b.checked);
        boxes.forEach(b => { b.checked = on; });
        return;
      }
      if (e.target.closest('[data-del]')) {
        if (busy) return;
        busy = true;
        try {
          await api('DELETE', `/api/folders/${folder.id}`);
          await refreshItems();
          toast(`Deleted “${folder.name}”. Its recordings are back in the session.`);
          d.close('deleted');
          resolve(null);
        } catch (er) { err.textContent = er.message; busy = false; }
      }
    });
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const nm = name.value.trim();
      if (!nm) { err.textContent = 'Give the folder a name.'; return name.focus(); }
      busy = true;
      err.textContent = '';
      try {
        let f = folder;
        if (!f) f = (await api('POST', '/api/folders', { name: nm, parentId, day })).folder;
        else if (nm !== f.name) f = (await api('PATCH', `/api/folders/${f.id}`, { name: nm })).folder;
        const want = new Set([...d.querySelectorAll('.sf-row input:checked')].map(b => b.value));
        const into = list.filter(i => want.has(i.id) && i.folderId !== f.id).map(i => i.id);
        const out = list.filter(i => !want.has(i.id) && i.folderId === f.id).map(i => i.id);
        if (into.length) await api('POST', '/api/library/move', { items: into, to: f.id });
        if (out.length) await api('POST', '/api/library/move', { items: out, to: parentId || null });
        await refreshItems();
        d.close('yes');
        resolve(f);
      } catch (er) { err.textContent = er.message; busy = false; await refreshItems().catch(() => {}); }
    });
    d.addEventListener('close', () => { if (d.returnValue !== 'yes' && d.returnValue !== 'deleted') resolve(null); d.remove(); });
    d.showModal();
    if (!folder) name.focus();
  });
}
