// Upload: drop files or folders, watch them arrive.
import { html, icon, $, fmtBytes, fmtDate } from '../ui.js';
import { uploads, entriesFromDrop, entriesFromInput } from '../uploads.js';

export default function UploadView(root) {
  root.innerHTML = html`<div class="page">
    <div class="page-head"><div><h1>Upload</h1><p>Add recordings from your computer or phone. Uploads are private to the band, and the original files are kept exactly as they are.</p></div></div>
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
    <div id="summary" style="display:flex;justify-content:space-between;align-items:center;margin-top:24px"></div>
    <div class="uplist" id="list"></div>
  </div>`.s;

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
  });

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

  function render() {
    const list = uploads.list;
    const done = list.filter(u => u.status === 'done').length;
    const active = uploads.active;
    $('#summary', root).innerHTML = list.length || uploads.skippedOther ? html`
      <span class="muted">${active ? `${active} uploading or waiting · ` : ''}${done} added${uploads.skippedOther ? ` · ${uploads.skippedOther} other files skipped (not audio or video)` : ''}</span>
      ${list.some(u => ['done', 'skipped', 'canceled'].includes(u.status)) ? html`<button class="btn ghost sm" id="clearDone">Clear finished</button>` : ''}`.s : '';
    $('#list', root).innerHTML = html`${[...list].reverse().map(u => html`<div class="uprow">
      <span class="n"><b>${u.file.name}</b><span>${fmtBytes(u.total)}${u.item ? ` · recorded ${fmtDate(u.item.recordedOn)}${u.item.dateFrom === 'file' ? ' (from the file’s date)' : ''}` : u.path !== u.file.name ? ` · ${u.path.split('/').slice(0, -1).join(' / ')}` : ''}</span></span>
      <div class="bar" aria-hidden="true"><i style="width:${u.status === 'done' || u.status === 'skipped' ? 100 : Math.floor((u.loaded / u.total) * 100)}%;${u.status === 'error' ? 'background:var(--red)' : u.status === 'skipped' ? 'background:var(--faint)' : ''}"></i></div>
      <span class="st">${statusText(u)}</span>
      ${u.status === 'uploading' || u.status === 'waiting' ? html`<button class="icon-btn" data-cancel="${u.id}" aria-label="Cancel ${u.file.name}">${icon('x', 15)}</button>`
        : u.status === 'error' ? html`<button class="icon-btn" data-retry="${u.id}" aria-label="Try ${u.file.name} again">${icon('refresh', 15)}</button>` : html`<span></span>`}
    </div>`)}`.s;
  }
  render();
  const off = uploads.on(render);
  const t = setInterval(() => { if (uploads.active) render(); }, 1000);
  return { destroy() { off(); clearInterval(t); } };
}
