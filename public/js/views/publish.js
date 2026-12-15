// Publishing: the fan app at a glance, plus posts for YouTube, TikTok, Instagram and Facebook.
import { html, icon, $, fmtDate, timeAgo, toast, confirmDialog, promptDialog, debounce, PLATFORMS } from '../ui.js';
import { store, api, refreshPosts } from '../store.js';

export default function PublishView(root, route) {
  let tab = route.query.get('post') ? null : 'open';
  let pf = 'all';
  const focusId = route.query.get('post');
  if (focusId) {
    const p = store.posts.find(x => x.id === focusId);
    tab = p?.status === 'posted' ? 'posted' : 'open';
  }

  root.innerHTML = html`<div class="page">
    <div class="page-head"><div><h1>Publishing</h1><p>The fan app updates the moment you choose who can hear a recording. For other platforms, the Vault prepares each post: the file, a caption that points fans to the full jam, and a record of where it went.</p></div></div>
    <div class="summary" id="summary"></div>
    <details class="card" style="margin-bottom:18px">
      <summary style="cursor:pointer;font-weight:650">How posting works for now</summary>
      <ol class="steps" style="margin-top:10px">
        <li>Start a post from any video’s page (Share to platforms).</li>
        <li>Here, edit the caption, then <b>Download the file</b> and <b>Copy the caption</b>.</li>
        <li>Open the platform, post it, and paste the post’s link back here with <b>Mark as posted</b>.</li>
      </ol>
      <p class="faint small" style="margin-top:10px">One-click posting comes later. YouTube, TikTok and Meta each review an app before it can post for you, and until they approve, posts made through their APIs stay private.</p>
    </details>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Status" id="tabs">
        <button data-v="open" aria-pressed="${tab === 'open'}">To post</button>
        <button data-v="posted" aria-pressed="${tab === 'posted'}">Posted</button>
      </div>
      <div class="chips" id="pfs">
        <button class="chip" data-v="all" aria-pressed="true">All platforms</button>
        ${Object.entries(PLATFORMS).map(([k, p]) => html`<button class="chip" data-v="${k}" aria-pressed="false">${p.label}</button>`)}
      </div>
    </div>
    <div class="posts" id="posts"></div>
  </div>`.s;

  function renderSummary() {
    const fan = store.items.filter(i => i.fan.access !== 'off');
    const count = k => store.posts.filter(p => p.platform === k && p.status === 'posted').length;
    $('#summary', root).innerHTML = html`
      <a class="stat" href="#/library" style="text-decoration:none"><span class="pf-dot pf-fan" aria-hidden="true"></span><span><b>${fan.length}</b><span>on the fan app</span></span></a>
      ${Object.entries(PLATFORMS).map(([k, p]) => html`<div class="stat"><span class="pf-dot pf-${k}" aria-hidden="true">${p.short}</span><span><b>${count(k)}</b><span>posted to ${p.label}</span></span></div>`)}`.s;
  }

  function renderPosts() {
    const list = store.posts
      .filter(p => (tab === 'posted' ? p.status === 'posted' : p.status !== 'posted') && (pf === 'all' || p.platform === pf))
      .sort((a, z) => (tab === 'posted' ? (z.postedAt || 0) - (a.postedAt || 0) : z.updatedAt - a.updatedAt));
    if (!list.length) {
      $('#posts', root).innerHTML = html`<div class="empty"><h2>${tab === 'posted' ? 'Nothing posted yet' : 'Nothing waiting to post'}</h2><p>Open a video in the Library and choose a platform under <b>Share to platforms</b>.</p><a class="btn" href="#/library?">Go to the Library</a></div>`.s;
      return;
    }
    $('#posts', root).innerHTML = html`${list.map(p => {
      const it = store.byId(p.itemId);
      const P = PLATFORMS[p.platform];
      return html`<article class="post" id="post-${p.id}" data-id="${p.id}">
        <div class="thumb" style="${it?.files?.poster ? `background-image:url('/media/${it.id}/poster')` : ''}"><span class="pf-dot pf-${p.platform}" aria-hidden="true">${P.short}</span></div>
        <div>
          <div class="ph">
            <div><a href="#/item/${p.itemId}">${it?.title || 'Removed recording'}</a><div class="faint small">${P.label} · ${it ? fmtDate(it.recordedOn) : ''} · started by ${p.createdByName} ${timeAgo(p.createdAt)}</div></div>
            ${p.status === 'posted' ? html`<span class="pill posted">${icon('check', 13)}Posted ${p.postedAt ? timeAgo(p.postedAt) : ''}</span>` : p.status === 'ready' ? html`<span class="pill ready">Ready to post</span>` : html`<span class="pill">Draft</span>`}
          </div>
          <label class="sr" for="cap-${p.id}">Caption</label>
          <textarea id="cap-${p.id}" data-cap="${p.id}" ${p.status === 'posted' ? 'readonly' : ''}>${p.caption}</textarea>
          <div class="faint small" style="margin-top:4px">${P.tip} <span class="num" data-count="${p.id}">${p.caption.length}</span> characters.</div>
          <div class="acts">
            <button class="btn sm" data-act="copy">${icon('copy', 14)} Copy caption</button>
            ${it ? html`<a class="btn sm" href="/media/${it.id}/play?q=best&download=1" download>${icon('download', 14)} Download video</a>` : ''}
            <a class="btn sm" href="${P.open}" target="_blank" rel="noopener">${icon('external', 14)} Open ${P.label}</a>
            <span class="spacer"></span>
            ${p.status === 'posted'
              ? html`${p.url ? html`<a class="btn sm" href="${p.url}" target="_blank" rel="noopener">${icon('external', 14)} See the post</a>` : ''}<button class="btn ghost sm" data-act="unpost">Move back to “To post”</button>`
              : html`<button class="btn ghost sm" data-act="delete">${icon('trash', 14)} Delete</button>${p.status === 'draft' ? html`<button class="btn sm" data-act="ready">Mark ready</button>` : ''}<button class="btn primary sm" data-act="posted">${icon('check', 14)} Mark as posted</button>`}
          </div>
        </div>
      </article>`;
    })}`.s;
    if (focusId) {
      const el = $(`#post-${CSS.escape(focusId)}`, root);
      if (el && !el.dataset.focused) { el.dataset.focused = '1'; el.scrollIntoView({ block: 'center' }); el.querySelector('textarea')?.focus(); }
    }
  }

  const saveCaption = debounce(async (id, caption) => {
    try { await api('PATCH', `/api/posts/${id}`, { caption }); const p = store.posts.find(x => x.id === id); if (p) p.caption = caption; }
    catch (e) { toast(e.message, 'err'); }
  }, 700);

  root.addEventListener('input', e => {
    const id = e.target.dataset.cap;
    if (!id) return;
    saveCaption(id, e.target.value);
    const c = root.querySelector(`[data-count="${CSS.escape(id)}"]`);
    if (c) c.textContent = e.target.value.length;
  });

  root.addEventListener('click', async e => {
    const seg = e.target.closest('#tabs button');
    if (seg) { tab = seg.dataset.v; root.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', String(b === seg))); return renderPosts(); }
    const chip = e.target.closest('#pfs .chip');
    if (chip) { pf = chip.dataset.v; root.querySelectorAll('#pfs .chip').forEach(b => b.setAttribute('aria-pressed', String(b === chip))); return renderPosts(); }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const card = e.target.closest('.post');
    if (!act || !card) return;
    const id = card.dataset.id;
    const post = store.posts.find(p => p.id === id);
    try {
      if (act === 'copy') {
        await navigator.clipboard.writeText(card.querySelector('textarea').value);
        toast('Caption copied.');
      } else if (act === 'ready') {
        await api('PATCH', `/api/posts/${id}`, { status: 'ready' });
      } else if (act === 'posted') {
        const url = await promptDialog({ title: `Posted to ${PLATFORMS[post.platform].label}?`, body: 'Paste the link to the post so the band can find it. You can leave it empty.', label: 'Link to the post', placeholder: 'https://', ok: 'Mark as posted' });
        if (url === null) return;
        await api('PATCH', `/api/posts/${id}`, { status: 'posted', url: url.trim() });
        toast('Marked as posted.');
      } else if (act === 'unpost') {
        await api('PATCH', `/api/posts/${id}`, { status: 'ready' });
      } else if (act === 'delete') {
        if (!(await confirmDialog({ title: 'Delete this draft?', body: 'The recording itself stays in the Vault.', ok: 'Delete draft', danger: true }))) return;
        await api('DELETE', `/api/posts/${id}`);
      }
      await refreshPosts();
    } catch (err) { toast(err.message, 'err'); }
  });

  root.addEventListener('focusout', e => { if (e.target.dataset?.cap) saveCaption.flush(e.target.dataset.cap, e.target.value); });

  renderSummary();
  renderPosts();
  const unsub = store.subscribe(what => {
    if (what !== 'posts' && what !== 'items') return;
    renderSummary();
    // Don't redraw while someone is typing a caption.
    if (!root.contains(document.activeElement) || document.activeElement.tagName !== 'TEXTAREA') renderPosts();
  });
  return { destroy() { unsub(); } };
}
