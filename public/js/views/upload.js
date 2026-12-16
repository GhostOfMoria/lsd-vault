// Upload: drop files or folders, watch them arrive.
import { html, icon, $, fmtBytes, fmtDate } from '../ui.js';
import { store } from '../store.js';
import { uploads, entriesFromDrop, entriesFromInput } from '../uploads.js';
import { folderOf, folderOptions, newFolder } from '../folders.js';

export default function UploadView(root, route) {
  const asked = route?.query?.get('folder');
  if (asked !== null && asked !== undefined) uploads.folderId = folderOf(asked)?.id || null;

  root.innerHTML = html`<div class="page">
    <div class="page-head"><div><h1>Upload</h1><p>Add recordings from your computer or phone. Uploads are private to the band, and the original files are kept exactly as they are.</p></div></div>
    <div class="field upfold"><label for="upFolder">Put new uploads in</label>
      <div class="fold-pick"><select id="upFolder"></select><button class="btn" type="button" id="upNew">${icon('plus', 15)} New folder</button></div>
    </div>
    <div class="dropzone" id="zone">
      <div class="ring-icon">${icon('upload', 28)}</div>
      <h2>Drop audio, video or whole folders here</h2>
      <p>WAV, FLAC, AIFF, MP3, M4A, MP4, MOV and more. The recording date is read from folder or file names like <b>2026-11-03</b> or <b>11-03-26</b>. Otherwise the file’s own date is used, and you can change it later.</p>
      <div class="acts">
        <label class="btn primary">${icon('plus', 16)} Choose files<input type="file" id="pickFiles" multiple accept="audio/*,video/*,.wav,.flac,.aif,.aiff,.mkv" hidden></label>
        <label class="btn">${icon('folder', 16)} Choose a folder<input type="file" id="pickFolder" webkitdirectory multiple hidden></label>
      </div>
    </div>
    <div class="notice" style="margin-top:16px">${icon('info', 16)}<span><b>Moving the old Drive library?</b> Download a year’s folder from Drive, unzip it, and drop the whole folder here. Files already in the Vault are skipped automatically.</span></div>
    <div class="upsum" id="summary"></div>
    <div class="uplist" id="list"></div>
  </div>`.s;

  // ---------- which folder ----------
  let foldKey = '';
  function renderFolders() {
    if (uploads.folderId && !folderOf(uploads.folderId)) uploads.folderId = null;
    const sel = $('#upFolder', root);
    const key = JSON.stringify([uploads.folderId, store.folders]);
    if (key === foldKey || document.activeElement === sel) return;
    foldKey = key;
    sel.innerHTML = folderOptions(uploads.folderId, 'Library (no folder)').s;
  }
  $('#upFolder', root).addEventListener('change', e => { uploads.folderId = e.target.value || null; e.target.blur(); renderFolders(); });
  $('#upNew', root).addEventListener('click', async () => {
    const f = await newFolder(uploads.folderId);
    if (f) { uploads.folderId = f.id; renderFolders(); }
  });

  // ---------- adding files ----------
  const zone = $('#zone', root);
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', async e => {
    e.preventDefault();
    e.stopPropagation();
    zone.classList.remove('over');
    document.getElementById('dropOverlay').hidden = true;
    uploads.add(await entriesFromDrop(e.dataTransfer));
  });
  for (const id of ['pickFiles', 'pickFolder']) {
    $(`#${id}`, root).addEventListener('change', e => { uploads.add(entriesFromInput(e.target)); e.target.value = ''; });
  }

  root.addEventListener('click', e => {
    const c = e.target.closest('[data-cancel]'); if (c) uploads.cancel(Number(c.dataset.cancel));
    const r = e.target.closest('[data-retry]'); if (r) uploads.retry(Number(r.dataset.retry));
    if (e.target.closest('#clearDone')) uploads.clearDone();
    if (e.target.closest('#cancelAll')) uploads.cancelAll();
  });

  // ---------- the list ----------
  function statusText(u) {
    switch (u.status) {
      case 'checking': return 'Checking…';
      case 'waiting': return 'Waiting';
      case 'uploading': {
        const secs = (performance.now() - u.started) / 1000;
        const rate = secs > 1 ? u.loaded / secs : 0;
        return `${Math.floor((u.loaded / u.total) * 100)}%${rate ? ` · ${fmtBytes(rate)}/s` : ''}`;
      }
      case 'done': return html`<a href="#/item/${u.item.id}">Open</a>`;
      case 'skipped': return html`<a href="#/item/${u.existingId}">Already in the Vault</a>`;
      case 'canceled': return 'Canceled';
      case 'error': return html`<span style="color:var(--red)">${u.error}</span>`;
      default: return '';
    }
  }

  function where(u) {
    if (u.item) return ` · recorded ${fmtDate(u.item.recordedOn)}${u.item.dateFrom === 'file' ? ' (from the file’s date)' : ''}`;
    const from = u.path !== u.file.name ? ` · ${u.path.split('/').slice(0, -1).join(' / ')}` : '';
    const into = u.folderId && folderOf(u.folderId) ? ` · into “${folderOf(u.folderId).name}”` : '';
    return from + into;
  }

  function parts(u) {
    const pct = u.status === 'done' || u.status === 'skipped' ? 100 : Math.floor((u.loaded / u.total) * 100);
    const act = ['checking', 'waiting', 'uploading'].includes(u.status) ? 'cancel' : u.status === 'error' ? 'retry' : '';
    return {
      n: html`<b>${u.file.name}</b><span>${fmtBytes(u.total)}${where(u)}</span>`.s,
      bar: `width:${pct}%;${u.status === 'error' ? 'background:var(--red)' : u.status === 'skipped' || u.status === 'canceled' ? 'background:var(--faint)' : ''}`,
      st: html`${statusText(u)}`.s,
      act,
      actHtml: act === 'cancel' ? html`<button class="icon-btn" data-cancel="${u.id}" aria-label="Cancel ${u.file.name}" title="Cancel">${icon('x', 15)}</button>`.s
        : act === 'retry' ? html`<button class="icon-btn" data-retry="${u.id}" aria-label="Try ${u.file.name} again" title="Try again">${icon('refresh', 15)}</button>`.s : ''
    };
  }

  // Rows are updated in place, never redrawn, so the Cancel button stays put under your finger
  // while the progress bar moves.
  const drawn = new Map();  // upload id -> { el, p }
  let lastSummary = '';
  function render() {
    const list = uploads.list;
    const done = list.filter(u => u.status === 'done').length;
    const active = uploads.active;
    const summary = list.length || uploads.skippedOther ? html`
      <span class="muted">${active ? `${active} uploading or waiting · ` : ''}${done} added${uploads.skippedOther ? ` · ${uploads.skippedOther} other files skipped (not audio or video)` : ''}</span>
      <span class="upsum-acts">
        ${active > 1 ? html`<button class="btn ghost sm" id="cancelAll">${icon('x', 14)} Cancel all</button>` : ''}
        ${list.some(u => ['done', 'skipped', 'canceled'].includes(u.status)) ? html`<button class="btn ghost sm" id="clearDone">Clear finished</button>` : ''}
      </span>`.s : '';
    if (summary !== lastSummary) { $('#summary', root).innerHTML = summary; lastSummary = summary; }

    const box = $('#list', root);
    const want = [...list].reverse();
    const keep = new Set(want.map(u => u.id));
    for (const [id, r] of drawn) if (!keep.has(id)) { r.el.remove(); drawn.delete(id); }
    let before = box.firstChild;
    for (const u of want) {
      let r = drawn.get(u.id);
      if (!r) {
        const el = document.createElement('div');
        el.className = 'uprow';
        el.innerHTML = '<span class="n"></span><div class="bar" aria-hidden="true"><i></i></div><span class="st"></span><span class="act"></span>';
        r = { el, p: {} };
        drawn.set(u.id, r);
      }
      const p = parts(u);
      const [n, bar, st, act] = r.el.children;
      if (p.n !== r.p.n) n.innerHTML = p.n;
      if (p.bar !== r.p.bar) bar.firstChild.style.cssText = p.bar;
      if (p.st !== r.p.st) st.innerHTML = p.st;
      if (p.actHtml !== r.p.actHtml) act.innerHTML = p.actHtml;
      r.p = p;
      if (r.el !== before) box.insertBefore(r.el, before);
      before = r.el.nextSibling;
    }
  }
  renderFolders();
  render();
  const off = uploads.on(render);
  const unsub = store.subscribe(what => { if (what === 'items') renderFolders(); });
  const t = setInterval(() => { if (uploads.active) render(); }, 1000);
  return { destroy() { off(); unsub(); clearInterval(t); } };
}
