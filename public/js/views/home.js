// Home: each band member's own page. What the rest of the band did (notifications), your tasks,
// your stars, the band's notes on recordings, what's new, what fans see, and what you play.
// Every card folds open and shut; what's shut is remembered per member, in this browser.
import { html, icon, $, fmtTime, fmtDate, timeAgo, starBtn, accessPill, initials, idColor, toast, CATEGORIES } from '../ui.js';
import { store, api } from '../store.js';
import { player } from '../player.js';
import { tasks, loadTasks, changeTask, groups, dueTag, isLate, taskDialog } from '../tasks.js';

const SHOW_STARS = 8;
const SHOW_NOTIFY = matchMedia('(max-width: 820px)').matches ? 4 : 6, MAX_NOTIFY = 40;
const SHOW_NOTES = 5, MAX_NOTES = 30;
const SHOW_TASKS = 5;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const short = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const face = (id, name) => html`<span class="avatar sm" data-c="${idColor(id || 'x')}" aria-hidden="true">${initials(name || '?')}</span>`;

function greeting(name) {
  const h = new Date().getHours();
  const first = String(name || '').trim().split(/\s+/)[0];
  return `${h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}${first ? `, ${first}` : ''}`;
}

// Where a notification leads: the note itself, the task, or the recording.
function linkOf(a) {
  if (a.taskId) return `#/tasks?t=${encodeURIComponent(a.taskId)}`;
  if (a.itemId && !store.byId(a.itemId)) return null;
  if (a.momentId) return `#/item/${a.itemId}?m=${encodeURIComponent(a.momentId)}`;
  if (a.note) return `#/item/${a.itemId}?notes=1`;
  if (a.itemId) return `#/item/${a.itemId}`;
  return null;
}

// Every note on every recording: moments (a note at a time) and each recording's notes text.
function bandNotes() {
  const out = [];
  for (const i of store.items) {
    for (const m of i.moments) out.push({ key: `m${m.id}`, item: i, t: m.t, text: m.text, by: m.by, byName: m.byName, at: m.at || i.createdAt, href: `#/item/${i.id}?m=${m.id}` });
    if (i.notes?.trim() && i.notesAt) out.push({ key: `n${i.id}`, item: i, t: null, text: i.notes.trim(), by: i.notesBy, byName: i.notesByName, at: i.notesAt, href: `#/item/${i.id}?notes=1` });
  }
  return out.sort((a, z) => z.at - a.at);
}

const FOLD_KEY = () => `vault.home.closed.${store.me.id}`;
function loadClosed() {
  try { const v = JSON.parse(localStorage.getItem(FOLD_KEY())); if (Array.isArray(v)) return new Set(v); } catch { /* none saved */ }
  // On phones, start with the lists you need least folded away.
  return new Set(matchMedia('(max-width: 820px)').matches ? ['lately', 'most', 'fan'] : []);
}

export default function HomeView(root) {
  const more = {};     // cards showing their longer list
  let fan = null;      // Jam of the Week and picks, from /api/discover
  let bandChanged = false;
  let notify = null;   // the band's recent activity, from /api/activity
  let notifyAt = -1;   // store.mine.activityAt when it was loaded
  const seenBefore = store.mine.seenAt || 0; // what was already seen when Home opened: newer gets a dot
  let tasksReady = false;
  const closed = loadClosed();
  const lists = {};    // what each list holds, for "play next"
  const drawn = {};    // what each part was last drawn with, so it's only redrawn when that changes

  root.innerHTML = html`<div class="page home">
    <div class="page-head">
      <div><h1>${greeting(store.me.name)}</h1><p>What the band’s been up to, your tasks and your stars. Tap a heading to fold it away.</p></div>
      <div class="head-acts">
        <a class="btn" href="#/library">${icon('library', 16)} Library</a>
        <a class="btn primary" href="#/upload">${icon('upload', 16)} <span class="lbl">Add recordings</span></a>
      </div>
    </div>
    <div class="home-grid">
      <div class="home-main">
        <section class="card hcard" id="stars"></section>
        <section class="card hcard" id="notes"></section>
        <section class="card hcard" id="newest"></section>
      </div>
      <div class="home-side">
        <section class="card hcard" id="notify"></section>
        <section class="card hcard" id="tasks"></section>
        <section class="card hcard" id="fan"></section>
        <section class="card hcard" id="lately"></section>
        <section class="card hcard" id="most"></section>
      </div>
    </div>
  </div>`.s;

  const pick = ids => ids.map(id => store.byId(id)).filter(Boolean);

  // A card's heading: tapping it folds the card. `count` stays in view while folded.
  const head = (id, ic, title, { sub = '', count = '', acts = '' } = {}) => html`<div class="card-head">
    <button type="button" class="fold" data-fold="${id}" aria-controls="${id}-body">
      <span class="hh">${icon(ic, 15)}<span>${title}</span>${count !== '' ? html`<span class="hcount">${count}</span>` : ''}<span class="chev">${icon('down', 16)}</span></span>
      ${sub ? html`<span class="hsub">${sub}</span>` : ''}
    </button>
    ${acts ? html`<div class="hacts">${acts}</div>` : ''}</div>`;
  const body = (id, inner) => html`<div class="hbody" id="${id}-body">${inner}</div>`;
  const moreBtn = (id, total, shown) => (total > shown || more[id]) && total > 0 ? html`<button class="linkish more" data-more="${id}">${more[id] ? 'Show fewer' : `Show ${Math.min(total, id === 'notify' ? MAX_NOTIFY : id === 'notes' ? MAX_NOTES : total) - shown} more`}</button>` : '';

  // Rows are drawn as if nothing plays; showPlaying() then marks the one that does, in place.
  function row(i, listName, extra = '') {
    return html`<div class="hrow" data-id="${i.id}" data-list="${listName}">
      <button class="play-btn" data-act="play" aria-label="Play ${i.title}">${icon('play', 14)}</button>
      <a class="main" href="#/item/${i.id}"><span class="t">${i.title}</span>
        <span class="s">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span class="s-tx">${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[i.category]}${i.duration ? ` · ${fmtTime(i.duration)}` : ''}</span></span></a>
      <span class="x">${extra}</span>
      ${starBtn(i.id)}
    </div>`;
  }

  // Draws one card, only when what it shows has changed.
  function put(id, markup) {
    const el = $(`#${id}`, root);
    if (drawn[id] !== markup.s) {
      drawn[id] = markup.s;
      el.innerHTML = markup.s;
      showPlaying();
    }
    syncFold(id);
  }
  function syncFold(id) {
    const el = $(`#${id}`, root);
    const shut = closed.has(id);
    el.classList.toggle('closed', shut);
    const b = el.querySelector('[data-fold]');
    if (b) { b.setAttribute('aria-expanded', String(!shut)); b.title = shut ? 'Show' : 'Fold away'; }
  }

  // ---------- notifications ----------
  function renderNotify() {
    if (!notify) return put('notify', html`${head('notify', 'bell', 'Notifications')}${body('notify', html`<p class="faint small"><span class="spinner"></span> Loading…</p>`)}`);
    const list = notify.filter(a => a.by !== store.me.id);
    const fresh = list.filter(a => a.at > seenBefore).length;
    const n = more.notify ? Math.min(list.length, MAX_NOTIFY) : SHOW_NOTIFY;
    const line = a => {
      const href = linkOf(a);
      const inner = html`${face(a.by, a.byName || 'Vault')}<span class="ntx"><span class="nt">${a.text}</span>
        <span class="ns">${a.for?.includes(store.me.id) ? html`<span class="foryou">For you</span>` : ''}${a.momentId || a.note ? html`<span class="nkind">${icon('note', 12)} Note</span>` : a.taskId ? html`<span class="nkind">${icon('tasks', 12)} Task</span>` : ''}<time>${timeAgo(a.at)}</time></span></span>${a.at > seenBefore ? html`<span class="ndot" title="New"></span>` : ''}`;
      return href ? html`<a class="nrow ${a.at > seenBefore ? 'new' : ''}" href="${href}">${inner}</a>` : html`<div class="nrow ${a.at > seenBefore ? 'new' : ''}">${inner}</div>`;
    };
    put('notify', html`${head('notify', 'bell', 'Notifications', { count: fresh ? `${fresh} new` : '', sub: 'What the rest of the band did lately.' })}
      ${body('notify', list.length ? html`<div class="nlist">${list.slice(0, n).map(line)}</div>${moreBtn('notify', list.length, n)}`
        : html`<p class="faint small">Nothing from the rest of the band yet. New notes, tasks and uploads show up here.</p>`)}`);
    markSeen();
  }
  // The newest notification counts as seen once the card is open on screen.
  function markSeen() {
    const newest = notify?.find(a => a.by !== store.me.id)?.at || 0;
    if (closed.has('notify') || document.hidden || newest <= (store.mine.seenAt || 0)) return;
    store.mine.seenAt = newest;
    api('POST', '/api/me/seen', { at: newest }).then(r => { Object.assign(store.mine, r.mine); store.emit('seen'); }).catch(() => {});
  }
  async function loadNotify() {
    const at = store.mine.activityAt;
    try { notify = (await api('GET', '/api/activity')).activity; notifyAt = at; } catch { notify ||= []; }
    renderNotify();
  }

  // ---------- your tasks ----------
  function renderTasks() {
    const acts = html`<button class="btn ghost sm" data-newtask aria-label="New task">${icon('plus', 14)}<span class="lbl">New</span></button><a class="btn ghost sm" href="#/tasks">All tasks</a>`;
    if (!tasksReady) return put('tasks', html`${head('tasks', 'tasks', 'Your tasks', { acts })}${body('tasks', html`<p class="faint small"><span class="spinner"></span> Loading…</p>`)}`);
    const g = groups();
    const n = more.tasks ? g.mine.length : SHOW_TASKS;
    const others = g.free.length + g.others.length;
    put('tasks', html`${head('tasks', 'tasks', 'Your tasks', { count: g.mine.length || '', acts })}
      ${body('tasks', html`${g.mine.length ? html`<div class="tlist home-tl">${g.mine.slice(0, n).map(t => html`<div class="trow ${isLate(t) ? 'late' : ''}" data-task="${t.id}">
          <button type="button" class="tcheck" data-done aria-label="Mark “${t.title}” done" title="Mark done">${icon('check', 14)}</button>
          <a class="tt" href="#/tasks?t=${t.id}">${t.title}</a>${dueTag(t)}</div>`)}</div>${moreBtn('tasks', g.mine.length, n)}`
        : html`<p class="faint small">Nothing on your list.${g.free.length ? html` <a href="#/tasks">${plural(g.free.length, 'task')} up for grabs.</a>` : ''}</p>`}
        ${g.mine.length && others ? html`<p class="faint small tfoot"><a href="#/tasks">${g.free.length ? `${g.free.length} up for grabs` : ''}${g.free.length && g.others.length ? ' · ' : ''}${g.others.length ? `${g.others.length} with the rest of the band` : ''}</a></p>` : ''}`)}`);
  }

  // ---------- your stars ----------
  function renderStars() {
    const stars = pick(store.mine.stars);
    lists.stars = stars;
    const shown = more.stars ? stars : stars.slice(0, SHOW_STARS);
    put('stars', html`${head('stars', 'star', 'Your stars', { count: stars.length || '', sub: stars.length ? 'Newest star first.' : '', acts: stars.some(i => i.kind === 'audio') ? html`<button class="btn sm" data-playall="stars">${icon('play', 13)} Play all</button>` : '' })}
      ${body('stars', stars.length ? html`<div class="hlist">${shown.map(i => row(i, 'stars'))}</div>${moreBtn('stars', stars.length, shown.length)}`
        : html`<div class="hempty">${icon('star', 22)}<p>Tap the <b>star</b> next to any recording, in the Library or on its page, and it shows up here, ready to play.</p><a class="btn sm" href="#/library">Go to the Library</a></div>`)}`);
  }

  // ---------- band notes ----------
  function renderNotes() {
    const all = bandNotes();
    const n = more.notes ? Math.min(all.length, MAX_NOTES) : SHOW_NOTES;
    const mine = store.me.id;
    put('notes', html`${head('notes', 'note', 'Band notes', { count: all.length || '', sub: 'Notes on recordings from everyone, newest first.' })}
      ${body('notes', all.length ? html`<div class="nlist">${all.slice(0, n).map(x => html`<div class="note-row">
          ${face(x.by, x.byName || x.item.title)}
          <a class="nmain" href="${x.href}">
            <span class="nhead"><b>${x.item.title}</b>${x.t != null ? html`<span class="nat num">${fmtTime(x.t)}</span>` : html`<span class="nat">Notes</span>`}</span>
            <span class="nx">${short(x.text, 220)}</span>
            <span class="ns">${x.by === mine ? 'You' : x.byName || 'Someone'} · ${timeAgo(x.at)}</span>
          </a>
          ${x.t != null && x.item.kind === 'audio' ? html`<button type="button" class="icon-btn nplay" data-from="${x.item.id}" data-t="${x.t}" aria-label="Play from ${fmtTime(x.t)}" title="Play from ${fmtTime(x.t)}">${icon('play', 14)}</button>` : ''}
        </div>`)}</div>${moreBtn('notes', all.length, n)}`
        : html`<p class="faint small">No notes yet. On any recording, add a <b>moment</b> (a note at a time) or write in its <b>Notes</b>, and the whole band sees it here.</p>`)}`);
  }

  // ---------- plays, new uploads, fan app ----------
  function renderPlays() {
    const plays = Object.entries(store.mine.plays).filter(([id]) => store.byId(id));
    const lately = [...plays].sort((a, z) => z[1].last - a[1].last).slice(0, 6);
    const most = [...plays].sort((a, z) => z[1].n - a[1].n || z[1].last - a[1].last).slice(0, 6);
    lists.lately = pick(lately.map(([id]) => id));
    lists.most = pick(most.map(([id]) => id));
    const none = html`<p class="faint small">What you listen to shows up here. A play counts after about 30 seconds.</p>`;
    put('lately', html`${head('lately', 'refresh', 'Played lately')}
      ${body('lately', lately.length ? html`<div class="hlist">${lately.map(([id, p]) => row(store.byId(id), 'lately', timeAgo(p.last)))}</div>` : none)}`);
    put('most', html`${head('most', 'hifi', 'Played most')}
      ${body('most', most.length ? html`<div class="hlist">${most.map(([id, p]) => row(store.byId(id), 'most', plural(p.n, 'play')))}</div>` : none)}`);
  }

  function renderNewest() {
    const newest = [...store.items].sort((a, z) => z.createdAt - a.createdAt).slice(0, 5);
    lists.newest = newest;
    put('newest', html`${head('newest', 'upload', 'New in the Vault', { sub: 'The latest uploads from the whole band.', acts: html`<a class="btn ghost sm" href="#/library">See all</a>` })}
      ${body('newest', newest.length ? html`<div class="hlist">${newest.map(i => row(i, 'newest', html`<span title="Added by ${i.createdByName}">${timeAgo(i.createdAt)}</span>`))}</div>`
        : html`<p class="faint small">Nothing yet. <a href="#/upload">Add the first recordings.</a></p>`)}`);
  }

  function renderFan() {
    const acts = html`<a class="btn ghost sm" href="#/discover">Discover</a>`;
    if (!fan) return put('fan', html`${head('fan', 'globe', 'On the fan app', { acts })}${body('fan', html`<p class="faint small"><span class="spinner"></span> Loading…</p>`)}`);
    const byStart = new Map(fan.jotw.map(e => [e.start, e]));
    const live = fan.live && byStart.get(fan.live);
    const next = byStart.get(addDays(fan.thisWeek, 7));
    const mine = fan.picks.find(p => p.you);
    const title = e => store.byId(e.itemId)?.title || 'A recording';
    put('fan', html`${head('fan', 'globe', 'On the fan app', { acts })}
      ${body('fan', html`<div class="fanlines">
        <div><span class="k">Jam of the Week</span>${live ? html`<a href="#/item/${live.itemId}">${title(live)}</a><span class="faint"> since ${fmtDate(live.start, { month: 'short', day: 'numeric' })}</span>` : html`<span class="faint">None yet. <a href="#/discover">Pick one</a></span>`}</div>
        <div><span class="k">Next week</span>${next ? html`<a href="#/item/${next.itemId}">${title(next)}</a>${store.byId(next.itemId)?.fan.access === 'off' ? html` ${accessPill('off')}` : ''}` : html`<span class="warn-tx">${icon('info', 13)} Nothing picked. <a href="#/discover">Pick one</a></span>`}</div>
        <div><span class="k">Your top picks</span>${mine?.list.length ? html`<a href="#/discover">${plural(mine.list.length, 'pick')}</a>` : html`<span class="faint">None yet. <a href="#/discover">Choose your favorites</a></span>`}</div>
        ${bandChanged ? html`<div><span class="k">Band pages</span><span class="warn-tx">${icon('info', 13)} Changes not published. <a href="#/band">Review</a></span></div>` : ''}
      </div>`)}`);
  }

  function showPlaying() {
    for (const r of root.querySelectorAll('.hrow[data-id]')) {
      const on = player.item?.id === r.dataset.id;
      r.classList.toggle('playing', on);
      const b = r.querySelector('[data-act="play"]');
      const playing = on && player.playing;
      if (b && b.classList.contains('on') !== playing) {
        b.classList.toggle('on', playing);
        b.innerHTML = icon(playing ? 'pause' : 'play', 14).s;
        b.setAttribute('aria-label', `${playing ? 'Pause' : 'Play'} ${store.byId(r.dataset.id)?.title || ''}`);
      }
    }
  }

  function render() { renderNotify(); renderTasks(); renderStars(); renderNotes(); renderPlays(); renderNewest(); renderFan(); }
  const RENDER = { notify: renderNotify, tasks: renderTasks, stars: renderStars, notes: renderNotes, newest: renderNewest, fan: renderFan, lately: renderPlays, most: renderPlays };

  root.addEventListener('click', async e => {
    const f = e.target.closest('[data-fold]');
    if (f) {
      const id = f.dataset.fold;
      if (closed.has(id)) closed.delete(id); else closed.add(id);
      try { localStorage.setItem(FOLD_KEY(), JSON.stringify([...closed])); } catch { /* private mode */ }
      syncFold(id);
      if (id === 'notify') markSeen();
      return;
    }
    const m = e.target.closest('[data-more]');
    if (m) { more[m.dataset.more] = !more[m.dataset.more]; RENDER[m.dataset.more](); return; }
    if (e.target.closest('[data-newtask]')) { await taskDialog(); return; }
    const done = e.target.closest('[data-done]');
    if (done) {
      const id = done.closest('[data-task]').dataset.task;
      done.disabled = true;
      try { await changeTask(id, { done: true }); toast('Done. Nice one.'); } catch (err) { done.disabled = false; toast(err.message, 'err'); }
      return;
    }
    const from = e.target.closest('[data-from]');
    if (from) {
      const i = store.byId(from.dataset.from);
      if (i) player.play(i, { at: Number(from.dataset.t) });
      return;
    }
    const all = e.target.closest('[data-playall]');
    if (all) {
      const audio = (lists[all.dataset.playall] || []).filter(i => i.kind === 'audio');
      if (audio.length) player.play(audio[0], { queue: audio.slice(1).map(i => i.id) });
      return;
    }
    const btn = e.target.closest('[data-act="play"]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    if (player.item?.id === id) return player.toggle();
    const list = lists[btn.closest('[data-list]').dataset.list] || [];
    player.play(store.byId(id), { queue: list.slice(list.findIndex(i => i.id === id) + 1).filter(i => i.kind === 'audio').map(i => i.id) });
  });

  render();
  loadNotify();
  loadTasks().then(() => { tasksReady = true; renderTasks(); }).catch(() => { tasksReady = true; renderTasks(); });
  Promise.all([api('GET', '/api/discover'), api('GET', '/api/band')]).then(([d, b]) => {
    fan = d;
    bandChanged = b.changed;
    renderFan();
  }).catch(() => { fan = { jotw: [], picks: [], thisWeek: '', live: null }; renderFan(); });

  // Every 20 seconds the Vault checks in (store.js); notifications and tasks load again only when they changed.
  const unsub = store.subscribe(what => {
    if (what === 'tasks') return renderTasks();
    if (what === 'seen') return;
    if (what === 'items' || what === 'mine') {
      renderStars(); renderNotes(); renderPlays(); renderNewest();
      if (store.mine.activityAt !== notifyAt && notify) loadNotify();
      if (tasksReady) loadTasks({ ifChanged: true }).catch(() => {});
    }
  });
  const onVisible = () => { if (!document.hidden) markSeen(); };
  document.addEventListener('visibilitychange', onVisible);
  const unplay = player.on(showPlaying);
  return { destroy() { unsub(); unplay(); document.removeEventListener('visibilitychange', onVisible); } };
}
