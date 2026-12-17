// Discover: what fans find in the fan app's Discover tab. A Jam of the Week (lined up ahead of time)
// and each member's top picks. Changes reach the fan app right away; band-only recordings stay hidden from fans.
import { html, icon, $, toast, confirmDialog, debounce, fmtDate, fmtTime, accessPill, CATEGORIES } from '../ui.js';
import { store, api } from '../store.js';
import { pickRecording } from '../pickers.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MAX_PICKS = 10;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const short = ymd => fmtDate(ymd, { weekday: 'short', month: 'short', day: 'numeric' });

export default function DiscoverView(root) {
  let d = null;       // from /api/discover
  let myList = [];    // your picks: [{ itemId, note }]
  const noteSavers = new Map();

  root.innerHTML = html`<div class="page discover-page">
    <div class="page-head">
      <div><h1>Discover</h1><p>The fan app’s Discover tab: a Jam of the Week and each member’s top picks. Everything saves on its own and shows on the fan app right away: there’s nothing to publish. Fans only ever see recordings that are on the fan app.</p></div>
      <div class="head-acts"><span class="saved disc-saved" id="dsaved" role="status"></span><a class="btn" href="/fan/#/discover" target="_blank" rel="noopener">${icon('external', 15)} Open in the fan app</a></div>
    </div>
    <div class="disc-grid">
      <section class="card" id="jotw"><span class="spinner"></span> Loading…</section>
      <div><section class="card" id="mypicks"></section><section class="card" id="others"></section></div>
    </div>
  </div>`.s;

  // A note on a recording that fans won't see, or can't play yet.
  function warn(it) {
    if (!it) return html`<div class="notice warn">${icon('info', 16)}<span>This recording isn’t in the Vault any more.</span></div>`;
    if (it.fan.access === 'off') return html`<div class="notice warn">${icon('info', 16)}<span><b>Band only.</b> Fans won’t see it. <a href="#/item/${it.id}">Open it</a> and choose who can hear it.</span></div>`;
    if (it.status !== 'ready') return html`<div class="notice warn">${icon('info', 16)}<span>Still processing. Fans see it once it’s ready.</span></div>`;
    return '';
  }
  const itemLine = it => html`<div class="wk-item"><span class="rp-ic">${icon(it?.kind === 'video' ? 'film' : 'wave', 15)}</span>
    <span class="wk-t">${it ? html`<a href="#/item/${it.id}">${it.title}</a><span class="faint small">${fmtDate(it.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[it.category]}${it.duration ? ` · ${fmtTime(it.duration)}` : ''}</span>` : html`<span class="faint">Missing recording</span>`}</span>
    ${it ? accessPill(it.fan.access) : ''}</div>`;

  // ---------- Jam of the Week ----------
  function renderJotw() {
    const byStart = new Map(d.jotw.map(e => [e.start, e]));
    const last = d.jotw.at(-1)?.start || d.thisWeek;
    const until = [addDays(d.thisWeek, 35), addDays(last, 7)].sort().at(-1);
    const weeks = [];
    for (let w = d.thisWeek; w <= until; w = addDays(w, 7)) weeks.push(w);
    const past = d.jotw.filter(e => e.start < d.thisWeek).reverse();
    const live = d.live && byStart.get(d.live);

    const week = (w, i) => {
      const e = byStart.get(w);
      const it = e && store.byId(e.itemId);
      const label = i === 0 ? 'This week' : i === 1 ? 'Next week' : short(w);
      return html`<div class="wk ${i === 0 ? 'now' : ''}" data-week="${w}">
        <div class="wk-date"><b>${label}</b><span>${short(w)} – ${short(addDays(w, 6))}</span></div>
        ${e ? html`<div class="wk-body">
            ${itemLine(it)}
            ${warn(it)}
            <label class="sr" for="n-${w}">Why this one</label>
            <textarea id="n-${w}" data-note="${w}" rows="2" maxlength="600" placeholder="Why this one? Fans read this next to the jam.">${e.note}</textarea>
            ${it && ['members', 'sale'].includes(it.fan.access) ? html`<label class="switch wk-free"><span><b class="small">Free for everyone that week</b><br><span class="faint small">Fans who aren’t members hear all of it, in standard quality, for those 7 days.</span></span><input type="checkbox" data-free="${w}" ${e.freeWeek ? 'checked' : ''}></label>` : ''}
          </div>
          <div class="wk-acts">
            <button class="icon-btn" data-wmove="-7" aria-label="One week earlier" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
            <button class="icon-btn" data-wmove="7" aria-label="One week later">${icon('down', 16)}</button>
            <button class="btn ghost sm" data-wpick>Change</button>
            <button class="btn ghost sm" data-wdel>Remove</button>
          </div>`
        : html`<div class="wk-body wk-empty">${i === 0 && live && live.start !== w ? html`Nothing new this week. Fans still see <b>${store.byId(live.itemId)?.title || 'the last one'}</b> from ${short(live.start)}.` : 'Nothing picked yet.'}</div>
          <div class="wk-acts"><button class="btn sm" data-wpick>${icon('plus', 14)} Pick a jam</button></div>`}
      </div>`;
    };

    $('#jotw', root).innerHTML = html`
      <div class="card-head"><div><h2 class="hh">${icon('calendar', 16)} Jam of the Week</h2><p>Line jams up ahead of time. Each one goes up on the fan app on its day. If a week is empty, last week’s jam stays up.</p></div></div>
      <div class="wk-day"><label for="day">A new one every</label>
        <select id="day">${DAYS.map((n, i) => html`<option value="${i}" ${i === d.day ? 'selected' : ''}>${n}</option>`)}</select></div>
      <div class="weeks">${weeks.map(week)}</div>
      <div class="wk-foot"><button class="btn" id="queue">${icon('plus', 15)} Add to the queue</button><span class="faint small">It goes into the first empty week after this one.</span></div>
      ${past.length ? html`<details class="wk-past"><summary>Earlier weeks (${past.length})</summary>
        ${past.map(e => html`<div class="wk-pastrow"><span class="faint small">${short(e.start)}</span>${store.byId(e.itemId) ? html`<a href="#/item/${e.itemId}">${store.byId(e.itemId).title}</a>` : html`<span class="faint">Missing recording</span>`}</div>`)}
      </details>` : ''}`.s;
  }

  // ---------- top picks ----------
  function renderPicks() {
    const full = myList.length >= MAX_PICKS;
    $('#mypicks', root).innerHTML = html`
      <div class="card-head"><div><h2 class="hh">${icon('star', 16)} Your top picks</h2><p>Up to ${MAX_PICKS} recordings you love, with a line about each. Fans see them under your name.</p></div></div>
      <div class="field"><label for="pname">Your name on the fan app</label><input type="text" id="pname" maxlength="40" value="${d.myName}"></div>
      ${myList.length ? html`<ol class="picks">${myList.map((p, j) => {
        const it = store.byId(p.itemId);
        return html`<li class="pk" data-pk="${j}">
          <span class="pk-n">${j + 1}</span>
          <div class="pk-body">${itemLine(it)}${warn(it)}
            <label class="sr" for="pn-${j}">What makes it special</label>
            <input type="text" id="pn-${j}" data-pknote="${j}" maxlength="300" value="${p.note}" placeholder="What makes it special? (optional)"></div>
          <div class="pk-acts">
            <button class="icon-btn" data-pkmove="-1" aria-label="Move up" ${j === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
            <button class="icon-btn" data-pkmove="1" aria-label="Move down" ${j === myList.length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
            <button class="icon-btn" data-pkdel aria-label="Remove">${icon('x', 16)}</button>
          </div>
        </li>`;
      })}</ol>` : html`<p class="faint small" style="margin-top:12px">No picks yet. Your stars are at the top of the list when you add one.</p>`}
      <div class="wk-foot"><button class="btn" id="addPick" ${full ? 'disabled' : ''}>${icon('plus', 15)} Add a pick</button>${full ? html`<span class="faint small">That’s ${MAX_PICKS}. Remove one to add another.</span>` : ''}</div>`.s;

    const others = d.picks.filter(p => !p.you && p.list.length);
    $('#others', root).innerHTML = html`
      <div class="card-head"><div><h2 class="hh">${icon('people', 16)} The band’s picks</h2><p>What everyone else chose.</p></div></div>
      ${others.length ? others.map(p => html`<div class="opick"><b>${p.name}</b><ol>${p.list.map(x => html`<li>${store.byId(x.itemId) ? html`<a href="#/item/${x.itemId}">${store.byId(x.itemId).title}</a>` : 'Missing recording'}${x.note ? html`<span class="faint small"> · ${x.note}</span>` : ''}</li>`)}</ol></div>`)
        : html`<p class="faint small">No one else has picked yet.</p>`}`.s;
  }

  function render() { renderJotw(); renderPicks(); }
  function take(r) {
    d = r;
    myList = (d.picks.find(p => p.you)?.list || []).map(x => ({ ...x }));
  }
  // Saves what you typed first, so a redraw never brings back older text.
  const pending = new Set();
  function flushTyping() {
    for (const s of noteSavers.values()) s.flush();
    savePickNotes.flush();
    saveName.flush();
    return Promise.all(pending);
  }
  // "Saving…", then "Saved", at the top of the screen, so it's clear nothing else needs doing.
  let busy = 0;
  function showSaving() {
    const el = $('#dsaved', root);
    clearTimeout(el.t);
    el.innerHTML = html`<span class="spinner"></span> Saving…`.s;
  }
  function track(p) {
    busy++;
    showSaving();
    p.then(ok => {
      if (--busy) return;
      const el = $('#dsaved', root);
      el.innerHTML = ok ? html`${icon('check', 13)} Saved. Live on the fan app.`.s : '';
      el.t = setTimeout(() => { el.textContent = ''; }, 4000);
    });
    return p;
  }
  async function call(method, url, body) {
    await flushTyping();
    return track(api(method, url, body).then(r => { take(r); render(); return true; }, e => { toast(e.message, 'err'); return false; }));
  }
  const savePicks = () => call('PUT', '/api/discover/picks', { list: myList });
  // Typing saves on its own, without redrawing what you're typing in.
  function quietSave(method, url, body) {
    const p = api(method, url, body)
      .then(r => { const mine = myList; take(r); myList = mine; return true; })
      .catch(e => { toast(e.message, 'err'); return false; })
      .finally(() => pending.delete(p));
    pending.add(p);
    track(p);
  }
  const savePickNotes = debounce(() => quietSave('PUT', '/api/discover/picks', { list: myList }), 700);
  const saveName = debounce(v => quietSave('PUT', '/api/discover/picks', { name: v }), 700);
  const noteSaver = w => {
    if (!noteSavers.has(w)) noteSavers.set(w, debounce(v => quietSave('PUT', `/api/discover/jotw/${w}`, { note: v }), 700));
    return noteSavers.get(w);
  };

  root.addEventListener('input', e => {
    if (!d) return;
    const t = e.target;
    if (t.dataset.note || t.dataset.pknote || t.id === 'pname') showSaving();
    if (t.dataset.note) noteSaver(t.dataset.note)(t.value);
    else if (t.dataset.pknote) { myList[Number(t.dataset.pknote)].note = t.value; savePickNotes(); }
    else if (t.id === 'pname') saveName(t.value);
  });

  root.addEventListener('change', async e => {
    if (!d) return;
    const t = e.target;
    if (t.id === 'day') {
      const day = Number(t.value);
      const moving = d.jotw.some(x => x.start > d.today);
      if (moving && !(await confirmDialog({ title: `Start each Jam of the Week on ${DAYS[day]}?`, body: `The jams lined up for later weeks move to the ${DAYS[day]} of their week. This week’s jam stays up until then.`, ok: `Move to ${DAYS[day]}` }))) { t.value = String(d.day); return; }
      await call('PATCH', '/api/discover', { day });
    } else if (t.dataset.free) {
      await call('PUT', `/api/discover/jotw/${t.dataset.free}`, { freeWeek: t.checked });
    }
  });

  root.addEventListener('click', async e => {
    if (!d) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'queue') {
      const id = await pickRecording({ title: 'Add to the queue', body: 'It goes into the first empty week after this one.' });
      if (!id) return;
      try { const r = await api('POST', '/api/discover/jotw/queue', { itemId: id }); take(r); render(); toast(`Lined up for ${short(r.start)}.`); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (b.id === 'addPick') {
      const id = await pickRecording({ title: 'Add a pick', body: 'Your stars are first. Pick something on the fan app, so fans can hear it.', exclude: new Set(myList.map(p => p.itemId)) });
      if (!id) return;
      myList.push({ itemId: id, note: '' });
      await savePicks();
      return;
    }
    const wk = b.closest('[data-week]')?.dataset.week;
    if (wk) {
      if ('wpick' in b.dataset) {
        const id = await pickRecording({ title: `Jam of the Week for ${short(wk)}`, body: 'Pick a jam that’s on the fan app, so fans can hear it.' });
        if (id) await call('PUT', `/api/discover/jotw/${wk}`, { itemId: id });
      } else if ('wdel' in b.dataset) {
        await call('DELETE', `/api/discover/jotw/${wk}`);
      } else if (b.dataset.wmove) {
        await call('POST', '/api/discover/jotw/move', { from: wk, to: addDays(wk, Number(b.dataset.wmove)) });
      }
      return;
    }
    const pk = b.closest('[data-pk]');
    if (pk) {
      const j = Number(pk.dataset.pk);
      if (b.dataset.pkmove) {
        const k = j + Number(b.dataset.pkmove);
        if (k < 0 || k >= myList.length) return;
        [myList[j], myList[k]] = [myList[k], myList[j]];
      } else if ('pkdel' in b.dataset) myList.splice(j, 1);
      else return;
      await savePicks();
    }
  });

  api('GET', '/api/discover').then(r => { take(r); render(); })
    .catch(e => { $('#jotw', root).innerHTML = html`<p>${e.message}</p>`.s; });

  return {
    destroy() { flushTyping(); }
  };
}
