// Folders the band makes to keep the Library tidy.
// They exist only inside the Vault: the files on the studio PC stay in their date folders.
import { html, icon, promptDialog, toast } from './ui.js';
import { store, api, refreshItems } from './store.js';

export const folderOf = id => (id && store.folders.find(f => f.id === id)) || null;
// The folder a recording is in (null: the top of the Library).
export const itemFolder = i => folderOf(i.folderId)?.id || null;

// The folders from the top of the Library down to `id`.
export function trail(id) {
  const out = [];
  for (let f = folderOf(id); f && out.length < 100; f = folderOf(f.parentId)) out.unshift(f);
  return out;
}
export const pathName = id => trail(id).map(f => f.name).join(' / ');

const byName = (a, z) => a.name.localeCompare(z.name, undefined, { numeric: true, sensitivity: 'base' });
export const childFolders = id => store.folders.filter(f => (folderOf(f.parentId)?.id || null) === (id || null)).sort(byName);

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
export const folderOptions = (selected, top = 'Library (no folder)') => html`
  <option value="" ${selected ? '' : 'selected'}>${top}</option>
  ${tree().map(({ f }) => html`<option value="${f.id}" ${f.id === selected ? 'selected' : ''}>${pathName(f.id)}</option>`)}`;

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
export function pickFolder({ title, body = '', current = null, skip = new Set(), ok = 'Move here' }) {
  return new Promise(resolve => {
    let chosen = folderOf(current)?.id || '';
    const d = document.createElement('dialog');
    d.className = 'fpick-dialog';
    const draw = () => {
      d.innerHTML = html`<form method="dialog">
        <h2>${title}</h2>${body ? html`<p>${body}</p>` : ''}
        <div class="fpick" role="radiogroup" aria-label="Folders">
          <label class="fpick-row"><input type="radio" name="fp" value="" ${chosen ? '' : 'checked'}>${icon('library', 16)}<span>Library <span class="faint">(no folder)</span></span></label>
          ${tree(skip).map(({ f, depth }) => html`<label class="fpick-row" style="padding-left:${12 + depth * 20}px"><input type="radio" name="fp" value="${f.id}" ${f.id === chosen ? 'checked' : ''}>${icon('folder', 16)}<span>${f.name}</span></label>`)}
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
