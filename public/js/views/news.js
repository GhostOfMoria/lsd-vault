// News feed: posts for the fan app's Home, under the Jam of the Week. Write one, add photos and a
// recording, then post it now, pick a time, or keep it as a draft. Fans see a scheduled post once
// its time comes (server/news.js). #/news?p=<id> highlights one post (notifications link here).
import { html, icon, $, toast, confirmDialog, accessPill, fmtTime, fmtDate, CATEGORIES } from '../ui.js';
import { store, api } from '../store.js';
import { pickRecording, uploadImage } from '../pickers.js';

const MAX_PHOTOS = 10, MAX_TEXT = 3000, SHOW_LIVE = 10;
const pad = n => String(n).padStart(2, '0');
// <input type="datetime-local"> works in local time without a time zone.
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalInput = v => (v ? new Date(v).getTime() : NaN);
const whenText = ms => new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
function untilText(ms) {
  const d = ms - Date.now();
  if (d < 6e4) return 'any moment now';
  if (d < 36e5) return `in ${Math.round(d / 6e4)} min`;
  if (d < 864e5) return `in ${Math.round(d / 36e5)} h`;
  const n = Math.round(d / 864e5);
  return n === 1 ? 'tomorrow' : `in ${n} days`;
}
// Tomorrow at 10 AM: a sensible first guess for "later".
const tomorrowMorning = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d.getTime(); };
const imgSrc = name => `/fan-media/img/${encodeURIComponent(name)}`;
// The band's words as fans will see them: paragraphs at empty lines, line breaks kept.
const paras = t => String(t || '').trim().split(/\n\s*\n/).filter(Boolean)
  .map(p => html`<p>${p.trim().split('\n').map((l, i) => (i ? html`<br>${l}` : l))}</p>`);

export default function NewsView(root, route) {
  let posts = null;    // from /api/news
  let skew = 0;        // the studio PC's clock minus this device's, so "scheduled" means the same everywhere
  let showAll = false;
  let busy = false;
  let flash = route.query.get('p');
  let drawn = '';
  // What's in the composer. id is set while editing a post.
  let draft = blank();
  function blank() { return { id: null, state: 'draft', text: '', photos: [], itemId: null, later: false, at: tomorrowMorning(), uploading: 0 }; }
  const now = () => Date.now() + skew;

  root.innerHTML = html`<div class="page news-page">
    <div class="page-head">
      <div><h1>News feed</h1><p>Posts on the fan app’s Home, under the Jam of the Week. Add photos or a recording, then post it now or pick a time.</p></div>
      <div class="head-acts"><a class="btn" href="/fan/" target="_blank" rel="noopener">${icon('external', 15)} See the fan app</a></div>
    </div>
    <section class="card composer" id="composer">
      <div class="comp-head"><h2 id="cTitle">New post</h2><button type="button" class="btn ghost sm" id="cCancel" hidden>Cancel</button></div>
      <label class="sr" for="cText">What the post says</label>
      <textarea id="cText" maxlength="${MAX_TEXT}" rows="4" placeholder="What’s new with the band? A show coming up, a new jam, a look behind the scenes…"></textarea>
      <div class="comp-photos" id="cPhotos"></div>
      <div id="cRec"></div>
      <div class="comp-bar">
        <button type="button" class="btn sm" id="cAddPhoto">${icon('image', 15)} Photos</button>
        <input type="file" id="cFile" accept="image/*" multiple hidden>
        <button type="button" class="btn sm" id="cAddRec">${icon('wave', 15)} Recording</button>
        <span class="spacer"></span>
        <span class="ccount faint small" id="cCount"></span>
      </div>
      <div class="comp-foot"><div class="comp-when" id="cWhen"></div><div class="comp-acts" id="cActs"></div></div>
    </section>
    <div id="nlist"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
  </div>`.s;

  const text = $('#cText', root);

  // ---------- the composer ----------
  // The text box is never redrawn (nothing typed gets lost); the parts around it are.
  function drawComposer() {
    const editing = !!draft.id, live = editing && draft.state === 'live' && draft.liveAt <= now();
    $('#cTitle', root).textContent = !editing ? 'New post' : live ? 'Editing a post on the fan app' : draft.state === 'live' ? 'Editing a scheduled post' : 'Editing a draft';
    $('#cCancel', root).hidden = !editing;
    $('#composer', root).classList.toggle('editing', editing);
    $('#cCount', root).textContent = text.value.length > MAX_TEXT - 300 ? `${text.value.length} / ${MAX_TEXT}` : '';

    $('#cPhotos', root).innerHTML = html`${draft.photos.map((p, i) => html`<span class="cph"><img src="${imgSrc(p)}" alt="">
        <button type="button" class="cph-x" data-unphoto="${i}" aria-label="Remove this photo">${icon('x', 13)}</button></span>`)}
      ${Array.from({ length: draft.uploading }, () => html`<span class="cph wait"><span class="spinner"></span></span>`)}`.s;
    $('#cAddPhoto', root).disabled = draft.photos.length + draft.uploading >= MAX_PHOTOS;

    const it = draft.itemId && store.byId(draft.itemId);
    $('#cRec', root).innerHTML = it ? html`<div class="crec">
        <span class="crec-ic">${icon(it.kind === 'video' ? 'film' : 'wave', 16)}</span>
        <span class="crec-tx"><b>${it.title}</b><span>${fmtDate(it.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[it.category]}${it.duration ? ` · ${fmtTime(it.duration)}` : ''}</span></span>
        ${accessPill(it.fan.access)}
        <button type="button" class="icon-btn" id="cUnrec" aria-label="Take the recording off this post">${icon('x', 15)}</button>
      </div>${recWarning(it)}` : '';

    // When: now or later. A post already on the fan app keeps its time.
    $('#cWhen', root).innerHTML = live ? '' : html`<div class="seg" role="group" aria-label="When to post">
        <button type="button" data-when="now" aria-pressed="${!draft.later}">Now</button>
        <button type="button" data-when="later" aria-pressed="${draft.later}">${icon('clock', 14)} Pick a time</button>
      </div>
      ${draft.later ? html`<label class="sr" for="cAt">Post it on</label><input type="datetime-local" id="cAt" value="${toLocalInput(draft.at)}" min="${toLocalInput(Date.now())}">` : ''}`.s;

    const go = live ? 'Save changes' : draft.later ? 'Schedule' : 'Post now';
    $('#cActs', root).innerHTML = html`
      ${live ? '' : html`<button type="button" class="btn ghost" id="cDraft" ${busy ? 'disabled' : ''}>${editing && draft.state === 'draft' ? 'Save draft' : 'Save as draft'}</button>`}
      <button type="button" class="btn primary" id="cGo" ${busy || draft.uploading ? 'disabled' : ''}>${icon(live ? 'check' : draft.later ? 'calendar' : 'send', 15)} ${go}</button>`.s;
  }
  // A band-only recording doesn't show on the fan app: say so, and where to change it.
  function recWarning(it) {
    if (it.fan.access !== 'off' && it.status === 'ready') return '';
    return html`<p class="notice warn small">${icon('info', 15)}<span>${it.fan.access === 'off'
      ? html`Fans won’t see this recording: it’s <b>band only</b>. Choose who can hear it on <a href="#/item/${it.id}">its page</a>, under Fan app.`
      : 'This recording is still processing. Fans see it once it’s ready.'}</span></p>`;
  }

  function startEditing(p) {
    draft = { id: p.id, state: p.state, text: p.text, photos: [...p.photos], itemId: p.itemId, later: p.state === 'live' && p.at > now(), at: p.state === 'live' && p.at > now() ? p.at : tomorrowMorning(), uploading: 0, liveAt: p.at };
    text.value = p.text;
    drawComposer();
    $('#composer', root).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    text.focus({ preventScroll: true });
  }
  function resetComposer() { draft = blank(); text.value = ''; drawComposer(); }

  async function submit(asDraft) {
    if (busy) return;
    const body = { text: text.value, photos: draft.photos, itemId: draft.itemId };
    const editingLive = draft.id && draft.state === 'live' && draft.liveAt <= now();
    if (!editingLive) {
      if (asDraft) body.state = 'draft';
      else {
        body.state = 'live';
        if (draft.later) {
          const at = fromLocalInput($('#cAt', root)?.value);
          if (!Number.isFinite(at)) return toast('Pick a date and time for the post.', 'err');
          // The moment picked on this device's clock, as it is.
          if (at < Date.now() + 60_000) return toast('That time has already passed. Pick a later one, or choose Now.', 'err');
          body.at = at;
        } else body.at = null;
      }
    }
    if (!body.text.trim() && !body.photos.length && !body.itemId) return toast('Write something, or add a photo or a recording.', 'err');
    busy = true; drawComposer();
    try {
      const r = draft.id ? await api('PATCH', `/api/news/${draft.id}`, body) : await api('POST', '/api/news', body);
      take(r);
      const p = r.post;
      toast(p.state === 'draft' ? 'Saved as a draft. Fans don’t see it.' : editingLive ? 'Saved. The fan app shows the new version.' : p.at > now() + 30_000 ? `Scheduled for ${whenText(p.at)}.` : 'Posted. It’s on the fan app now.');
      flash = p.id;
      resetComposer();
      render();
    } catch (e) { toast(e.message, 'err'); }
    finally { busy = false; drawComposer(); }
  }

  async function addPhotos(files) {
    const room = MAX_PHOTOS - draft.photos.length - draft.uploading;
    const list = [...files].slice(0, Math.max(0, room));
    if (files.length > list.length) toast(`A post can have ${MAX_PHOTOS} photos.`, 'err');
    draft.uploading += list.length;
    const forPost = draft;
    drawComposer();
    for (const f of list) {
      try { const name = await uploadImage(f); if (draft === forPost) draft.photos.push(name); }
      catch (e) { toast(e.message, 'err'); }
      finally { forPost.uploading--; if (draft === forPost) drawComposer(); }
    }
  }

  // ---------- the posts ----------
  function take(r) {
    posts = r.news;
    if (r.now) skew = r.now - Date.now();
  }
  async function load() {
    try { take(await api('GET', '/api/news')); render(); }
    catch (e) { $('#nlist', root).innerHTML = html`<p class="err-text">${e.message}</p>`.s; }
  }

  function card(p) {
    const st = p.state === 'draft' ? 'draft' : p.at > now() ? 'sched' : 'live';
    const it = p.itemId && store.byId(p.itemId);
    const by = p.by === store.me.id ? 'you' : p.byName;
    return html`<article class="card npost ${st} ${flash === p.id ? 'flash' : ''}" id="post-${p.id}" data-post="${p.id}">
      <div class="np-head">
        <span class="np-state ${st}">${icon(st === 'live' ? 'globe' : st === 'sched' ? 'clock' : 'note', 13)}${st === 'live' ? 'On the fan app' : st === 'sched' ? 'Scheduled' : 'Draft'}</span>
        <span class="np-when">${st === 'live' ? whenText(p.at) : st === 'sched' ? html`${whenText(p.at)} <span class="faint">(${untilText(p.at)})</span>` : ''}</span>
        <span class="spacer"></span>
        <span class="faint small">By ${by}${p.editedByName ? ` · edited by ${p.editedBy === store.me.id ? 'you' : p.editedByName}` : ''}</span>
      </div>
      ${p.text ? html`<div class="np-text">${paras(p.text)}</div>` : ''}
      ${p.photos.length ? html`<div class="np-photos">${p.photos.map(ph => html`<img src="${imgSrc(ph)}" alt="" loading="lazy">`)}</div>` : ''}
      ${it ? html`<a class="crec np-rec" href="#/item/${it.id}"><span class="crec-ic">${icon(it.kind === 'video' ? 'film' : 'wave', 16)}</span>
          <span class="crec-tx"><b>${it.title}</b><span>${fmtDate(it.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })}${it.duration ? ` · ${fmtTime(it.duration)}` : ''}</span></span>${accessPill(it.fan.access)}</a>
        ${st !== 'draft' && it.fan.access === 'off' ? html`<p class="faint small np-hidden">${icon('lock', 13)} Fans don’t see this recording: it’s band only.</p>` : ''}` : ''}
      <div class="np-acts">
        <button type="button" class="btn sm" data-edit>${icon('note', 14)} Edit</button>
        ${st !== 'live' ? html`<button type="button" class="btn sm" data-now>${icon('send', 14)} Post now</button>` : ''}
        ${st !== 'draft' ? html`<button type="button" class="btn sm ghost" data-off>${st === 'live' ? 'Take it off the fan app' : 'Move to drafts'}</button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="icon-btn" data-del aria-label="Delete this post" title="Delete">${icon('trash', 16)}</button>
      </div>
    </article>`;
  }

  function render() {
    if (!posts) return;
    const t = now();
    const sched = posts.filter(p => p.state === 'live' && p.at > t).sort((a, z) => a.at - z.at);
    const drafts = posts.filter(p => p.state === 'draft').sort((a, z) => z.updatedAt - a.updatedAt);
    const live = posts.filter(p => p.state === 'live' && p.at <= t).sort((a, z) => z.at - a.at);
    const shown = showAll ? live : live.slice(0, SHOW_LIVE);
    const section = (title, list, more = '') => (list.length ? html`<section class="ngroup"><h2 class="tg-h">${title}<span class="hcount">${list.length}</span></h2><div class="nposts">${list.map(card)}</div>${more}</section>` : '');
    const markup = html`
      ${section('Scheduled', sched)}
      ${section('Drafts', drafts)}
      ${section('On the fan app', shown, live.length > SHOW_LIVE ? html`<button class="linkish more" data-all>${showAll ? 'Show fewer' : `Show all ${live.length}`}</button>` : '')}
      ${!posts.length ? html`<div class="empty"><span style="color:var(--accent)">${icon('news', 34)}</span><h2>No posts yet</h2><p>Write the first one above. It shows on the fan app’s Home, under the Jam of the Week.</p></div>` : ''}`.s;
    if (markup !== drawn) { drawn = markup; $('#nlist', root).innerHTML = markup; }
    if (flash) {
      const el = $(`#post-${CSS.escape(flash)}`, root);
      if (el) { el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); flash = null; }
    }
  }

  async function change(id, body, msg) {
    try { take(await api('PATCH', `/api/news/${id}`, body)); render(); toast(msg); }
    catch (e) { toast(e.message, 'err'); }
  }

  // ---------- events ----------
  text.addEventListener('input', () => { $('#cCount', root).textContent = text.value.length > MAX_TEXT - 300 ? `${text.value.length} / ${MAX_TEXT}` : ''; });
  $('#cFile', root).addEventListener('change', e => { addPhotos(e.target.files); e.target.value = ''; });
  root.addEventListener('change', e => { if (e.target.id === 'cAt') draft.at = fromLocalInput(e.target.value) || draft.at; });
  root.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('#cAddPhoto')) return $('#cFile', root).click();
    if (t.closest('#cAddRec')) {
      const id = await pickRecording({ title: 'Add a recording', body: 'Fans can play it right in the post. Band-only recordings stay hidden from fans.' });
      if (id) { draft.itemId = id; drawComposer(); }
      return;
    }
    if (t.closest('#cUnrec')) { draft.itemId = null; return drawComposer(); }
    const un = t.closest('[data-unphoto]');
    if (un) { draft.photos.splice(Number(un.dataset.unphoto), 1); return drawComposer(); }
    const w = t.closest('[data-when]');
    if (w) {
      if ($('#cAt', root)) draft.at = fromLocalInput($('#cAt', root).value) || draft.at;
      draft.later = w.dataset.when === 'later';
      if (draft.later && draft.at < Date.now() + 60_000) draft.at = tomorrowMorning();
      drawComposer();
      if (draft.later) $('#cAt', root)?.focus();
      return;
    }
    if (t.closest('#cGo')) return submit(false);
    if (t.closest('#cDraft')) return submit(true);
    if (t.closest('#cCancel')) return resetComposer();
    if (t.closest('[data-all]')) { showAll = !showAll; return render(); }

    const el = t.closest('[data-post]');
    const p = el && posts?.find(x => x.id === el.dataset.post);
    if (!p) return;
    if (t.closest('[data-edit]')) return startEditing(p);
    if (t.closest('[data-now]')) return change(p.id, { state: 'live', at: null }, 'Posted. It’s on the fan app now.');
    if (t.closest('[data-off]')) return change(p.id, { state: 'draft' }, p.at > now() ? 'Moved to drafts. It won’t go up on its own.' : 'Taken off the fan app. It’s a draft now.');
    if (t.closest('[data-del]')) {
      const ok = await confirmDialog({ title: 'Delete this post?', body: p.state === 'live' && p.at <= now() ? 'It comes off the fan app, and it can’t be brought back.' : 'It can’t be brought back.', ok: 'Delete', danger: true });
      if (!ok) return;
      try { take(await api('DELETE', `/api/news/${p.id}`)); if (draft.id === p.id) resetComposer(); render(); toast('Deleted.'); }
      catch (err) { toast(err.message, 'err'); }
    }
  });

  drawComposer();
  load();
  // Someone else posting (a new entry in Recent activity) reloads the list; a scheduled post moves
  // to "On the fan app" when its time comes.
  let activityAt = store.mine.activityAt;
  const unsub = store.subscribe(what => {
    if (what === 'items') { drawComposer(); render(); }
    if (what === 'mine' && store.mine.activityAt !== activityAt) { activityAt = store.mine.activityAt; load(); }
  });
  const timer = setInterval(render, 30_000);
  return { destroy() { unsub(); clearInterval(timer); } };
}
