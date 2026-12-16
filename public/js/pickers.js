// Shared by the fan app screens (Band pages and Discover): choosing a recording, and sending photos.
import { html, icon, fmtTime, fmtDate, accessPill, CATEGORIES } from './ui.js';
import { store, isStarred } from './store.js';

const SHOW = 150;

// Asks which recording. Your stars come first. Resolves to an item id, or null if canceled.
// `kinds` limits it to audio or video; `exclude` leaves some out.
export function pickRecording({ title, body = '', exclude = new Set(), kinds = null }) {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'rpick-dialog';
    d.innerHTML = html`<h2>${title}</h2>${body ? html`<p>${body}</p>` : ''}
      <label class="search rpick-q"><span class="sr">Search</span>${icon('search', 16)}<input type="search" placeholder="Search titles, tags and dates"></label>
      <div class="rpick" role="list"></div>
      <div class="acts"><button class="btn ghost" type="button" value="no">Cancel</button></div>`.s;
    const list = d.querySelector('.rpick');
    const q = d.querySelector('input');
    const pool = store.items.filter(i => !exclude.has(i.id) && (!kinds || kinds.includes(i.kind)))
      .sort((a, z) => (isStarred(z.id) - isStarred(a.id)) || z.recordedOn.localeCompare(a.recordedOn));
    const draw = () => {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const hits = pool.filter(i => {
        const hay = [i.title, i.tags.join(' '), i.recordedOn, fmtDate(i.recordedOn, { month: 'long', year: 'numeric' }), CATEGORIES[i.category]].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      });
      list.innerHTML = hits.length ? html`${hits.slice(0, SHOW).map(i => html`<button type="button" class="rpick-row" role="listitem" data-pick="${i.id}">
          <span class="rp-ic ${isStarred(i.id) ? 'on' : ''}">${icon(isStarred(i.id) ? 'star' : i.kind === 'video' ? 'film' : 'wave', 15)}</span>
          <span class="rp-tx"><b>${i.title}</b><span>${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[i.category]}${i.duration ? ` · ${fmtTime(i.duration)}` : ''}</span></span>
          ${accessPill(i.fan.access)}
        </button>`)}${hits.length > SHOW ? html`<p class="faint small rp-more">Showing ${SHOW} of ${hits.length}. Search to narrow it down.</p>` : ''}`.s
        : html`<p class="faint small rp-more">Nothing matches.</p>`.s;
    };
    draw();
    q.addEventListener('input', draw);
    document.body.append(d);
    let chosen = null;
    d.addEventListener('click', e => {
      const r = e.target.closest('[data-pick]');
      if (r) { chosen = r.dataset.pick; d.close(); }
      else if (e.target.closest('[value="no"]')) d.close();
    });
    d.addEventListener('close', () => { resolve(chosen); d.remove(); });
    d.showModal();
    q.focus();
  });
}

// Sends a photo for the Band pages and resolves to its stored name.
// Big photos are shrunk in the browser first (longest side 1600 pixels), so phone pictures upload fast.
export async function uploadImage(file) {
  if (!/^image\//.test(file.type)) throw new Error(`“${file.name}” isn’t a picture.`);
  let body = file, type = file.type;
  const small = file.size <= 1.5e6 && ['image/png', 'image/webp', 'image/gif'].includes(file.type);
  if (!small) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch { throw new Error(`“${file.name}” can’t be opened here. Use a JPG or PNG.`); }
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#111015';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    body = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
    type = 'image/jpeg';
    if (!body) throw new Error(`“${file.name}” couldn’t be prepared. Try another picture.`);
  }
  let res;
  try { res = await fetch('/api/band/image', { method: 'PUT', headers: { 'X-Vault': '1', 'Content-Type': type }, body, credentials: 'same-origin' }); }
  catch { throw new Error('Can’t reach the studio PC. Is the Vault running?'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The picture didn’t upload.');
  return data.name;
}
