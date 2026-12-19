// Home: the Vault's landing page. A welcome banner with what needs you and a "jump back in" player,
// tiles for every part of the Vault with how each one is doing, then your stars and your notifications.
// The two cards fold open and shut; what's folded is remembered per member, in this browser.
import { html, raw, icon, $, fmtTime, fmtDate, timeAgo, starBtn, shareBtn, initials, idColor, dayColor, CATEGORIES } from '../ui.js';
import { store, api } from '../store.js';
import { player } from '../player.js';
import { tasks, loadTasks, groups, isLate } from '../tasks.js';
import { songs, loadSongs } from '../songs.js';
import { bandNotes } from './notes.js';

const SHOW_STARS = 8;
const SHOW_NOTIFY = matchMedia('(max-width: 820px)').matches ? 4 : 6, MAX_NOTIFY = 40;
const WEEK = 7 * 864e5;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const face = (id, name) => html`<span class="avatar sm" data-c="${idColor(id || 'x')}" aria-hidden="true">${initials(name || '?')}</span>`;
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

function greeting(name) {
  const h = new Date().getHours();
  const first = String(name || '').trim().split(/\s+/)[0];
  return `${h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}${first ? `, ${first}` : ''}`;
}

// Where a notification leads: the note itself, the task, the photo, or the recording.
function linkOf(a) {
  if (a.photos && !a.songId) return `#/gallery?p=${a.photos.slice(-20).reverse().map(encodeURIComponent).join(",")}`;
  if (a.songId) return `#/songs/${encodeURIComponent(a.songId)}${a.songNoteId ? `?n=${encodeURIComponent(a.songNoteId)}` : ''}`;
  if (a.newsId) return `#/news?p=${encodeURIComponent(a.newsId)}`;
  if (a.taskId) return `#/tasks?t=${encodeURIComponent(a.taskId)}`;
  if (a.itemId && !store.byId(a.itemId)) return null;
  if (a.momentId) return `#/item/${a.itemId}?m=${encodeURIComponent(a.momentId)}`;
  if (a.note) return `#/item/${a.itemId}?notes=1`;
  if (a.itemId) return `#/item/${a.itemId}`;
  return null;
}

const FOLD_KEY = () => `vault.home.closed.${store.me.id}`;
function loadClosed() {
  try { const v = JSON.parse(localStorage.getItem(FOLD_KEY())); if (Array.isArray(v)) return new Set(v.filter(x => x === 'stars' || x === 'notify')); } catch { /* none saved */ }
  return new Set();
}

export default function HomeView(root) {
  const more = {};     // cards showing their longer list
  let fan = null;      // Jam of the Week and picks, from /api/discover
  let bandChanged = false;
  let newsInfo = null; // { live, scheduled, drafts, lastAt } from /api/news
  let notify = null;   // the band's recent activity, from /api/activity
  let notifyAt = -1;   // store.mine.activityAt when it was loaded
  const seenBefore = store.mine.seenAt || 0; // what was already seen when Home opened: newer gets a dot
  let tasksReady = false;
  const closed = loadClosed();
  const lists = {};    // what each list holds, for "play next"
  const drawn = {};    // what each part was last drawn with, so it's only redrawn when that changes

  const today = new Date();
  root.innerHTML = html`<div class="page home landing">
    <section class="hero">
      <div class="hero-glow" aria-hidden="true"></div>
      <div class="hero-in">
        <div class="hero-main">
          <p class="hero-date">${today.toLocaleDateString('en-US', { weekday: 'long' })} · ${today.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}</p>
          <h1>${greeting(store.me.name)}</h1>
          <div class="hero-pills" id="pills"></div>
          <div class="hero-acts">
            <a class="btn primary" href="#/upload">${icon('upload', 16)} Add recordings</a>
            <a class="btn glass hide-phone" href="#/library">${icon('library', 16)} Library</a>
            <a class="btn glass" href="/fan/" ${standalone ? '' : raw('target="_blank" rel="noopener"')}>${icon('external', 16)} Fan app</a>
          </div>
        </div>
        <div class="jump" id="jump"></div>
      </div>
    </section>
    <nav class="tiles" id="tiles" aria-label="Everything in the Vault"></nav>
    <div class="home-grid">
      <div class="home-main"><section class="card hcard" id="stars"></section></div>
      <div class="home-side"><section class="card hcard" id="notify"></section></div>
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

  // Draws one part, only when what it shows has changed.
  function put(id, markup) {
    const el = $(`#${id}`, root);
    if (drawn[id] !== markup.s) {
      drawn[id] = markup.s;
      el.innerHTML = markup.s;
      showPlaying();
    }
    if (el.classList.contains('hcard')) syncFold(id);
  }
  function syncFold(id) {
    const el = $(`#${id}`, root);
    const shut = closed.has(id);
    el.classList.toggle('closed', shut);
    const b = el.querySelector('[data-fold]');
    if (b) { b.setAttribute('aria-expanded', String(!shut)); b.title = shut ? 'Show' : 'Fold away'; }
  }

  // ---------- the banner: what needs you ----------
  function renderPills() {
    const pills = [];
    const unread = notify ? notify.filter(a => a.by !== store.me.id && a.at > seenBefore).length : store.mine.unread || 0;
    if (unread) pills.push(html`<button type="button" class="hpill new" data-goto="notify">${icon('bell', 14)} ${plural(unread, 'new notification')}</button>`);
    if (tasksReady) {
      const g = groups();
      const late = g.mine.filter(isLate).length;
      if (g.mine.length) pills.push(html`<a class="hpill ${late ? 'late' : ''}" href="#/tasks">${icon('tasks', 14)} ${plural(g.mine.length, 'task')} for you${late ? ` · ${late} late` : ''}</a>`);
    }
    const live = fan?.live && fan.jotw.find(e => e.start === fan.live);
    if (live && store.byId(live.itemId)) pills.push(html`<a class="hpill" href="#/item/${live.itemId}">${icon('sparkle', 14)} Jam of the Week: ${store.byId(live.itemId).title}</a>`);
    if (!pills.length && notify && tasksReady) pills.push(html`<span class="hpill calm">${icon('check', 14)} All caught up</span>`);
    put('pills', html`${pills}`);
  }

  // ---------- jump back in: what's playing, else what you played last, else the newest upload ----------
  function jumpItem() {
    if (player.item && store.byId(player.item.id)) return { i: store.byId(player.item.id), label: player.playing ? 'Now playing' : 'Paused', at: null };
    const last = Object.entries(store.mine.plays).filter(([id]) => store.byId(id)).sort((a, z) => z[1].last - a[1].last)[0];
    if (last) return { i: store.byId(last[0]), label: 'Jump back in', at: `You played it ${timeAgo(last[1].last)}` };
    const newest = [...store.items].sort((a, z) => z.createdAt - a.createdAt)[0];
    return newest ? { i: newest, label: 'Newest in the Vault', at: `Added ${timeAgo(newest.createdAt)} by ${newest.createdByName}` } : null;
  }
  function renderJump() {
    const j = jumpItem();
    if (!j) return put('jump', html`<div class="jump-card"><span class="jump-label">Your first recording</span><p class="muted small">Drop audio or video files anywhere on this page, or tap <b>Add recordings</b>.</p></div>`);
    const { i } = j;
    const on = player.item?.id === i.id && player.playing;
    put('jump', html`<div class="jump-card">
      <div class="jump-top"><span class="jump-label">${j.label}</span><span class="jump-mini">${starBtn(i.id, 17)}${shareBtn(i.id, 17)}</span></div>
      <div class="jump-row">
        <span class="jump-art" data-c="${dayColor(i.recordedOn)}" aria-hidden="true">${icon(i.kind === 'video' ? 'film' : 'wave', 26)}</span>
        <a class="jump-tx" href="#/item/${i.id}"><b>${i.title}</b><span>${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[i.category]}${i.duration ? ` · ${fmtTime(i.duration)}` : ''}</span>${j.at ? html`<span class="faint">${j.at}</span>` : ''}</a>
        ${i.kind === 'audio' ? html`<button type="button" class="play-btn big ${on ? 'on' : ''}" data-jump="${i.id}" aria-label="${on ? 'Pause' : 'Play'} ${i.title}">${icon(on ? 'pause' : 'play', 20)}</button>`
          : html`<a class="play-btn big" href="#/item/${i.id}?play=1" aria-label="Watch ${i.title}">${icon('play', 20)}</a>`}
      </div>
    </div>`);
  }

  // ---------- tiles: every part of the Vault, with how it's doing ----------
  function newsStatus(n) {
    const bits = [n.scheduled ? `${n.scheduled} scheduled` : '', n.drafts ? plural(n.drafts, 'draft') : ''].filter(Boolean);
    if (n.lastAt) bits.unshift(`Last post ${timeAgo(n.lastAt)}`);
    return bits.join(' · ') || 'Write the first post';
  }
  function songsStatus() {
    if (songs.at < 0) return 'Loading…';
    const working = songs.list.filter(x => x.stage !== 'shelved' && x.stage !== 'ready').length;
    const open = tasks.list.filter(t => !t.done && t.songId).length;
    if (!songs.list.length) return 'What the band is writing';
    return [working ? `${working} in the works` : 'Nothing in the works', open ? plural(open, 'open task') : ''].filter(Boolean).join(' · ');
  }
  function renderTiles() {
    const now = Date.now();
    const items = store.items;
    const fresh = items.filter(i => now - i.createdAt < WEEK).length;
    const notes = bandNotes();
    const notesWeek = notes.filter(n => now - n.at < WEEK).length;
    const toPost = store.posts.filter(p => p.status !== 'posted').length;
    const g = tasksReady ? groups() : null;
    const next = fan && fan.jotw.find(e => e.start === addDays(fan.thisWeek, 7));
    const live = fan?.live && fan.jotw.find(e => e.start === fan.live);
    const infra = store.me.role === 'infra';
    const tile = (href, c, ic, title, status, { warn = false, badge = '', ext = false } = {}) => html`<a class="tile ${warn ? 'warn' : ''}" href="${href}" data-c="${c}" ${ext && !standalone ? raw('target="_blank" rel="noopener"') : ''}>
      <span class="tile-ic">${icon(ic, 20)}</span>${badge ? html`<span class="tile-badge">${badge}</span>` : ''}
      <span class="tile-t">${title}</span><span class="tile-s">${status}</span></a>`;
    put('tiles', html`
      ${tile('#/library', 3, 'library', 'Library', `${plural(items.length, 'recording')}${fresh ? ` · ${fresh} new this week` : ''}`)}
      ${tile('#/songs', 5, 'song', 'Songs', songsStatus())}
      ${tile('#/tasks', 1, 'tasks', 'Tasks', !g ? 'Loading…' : g.mine.length || g.free.length ? [g.mine.length ? `${g.mine.length} for you` : '', g.free.length ? `${g.free.length} up for grabs` : ''].filter(Boolean).join(' · ') : 'Nothing open', { warn: !!g?.mine.some(isLate), badge: g?.mine.length || '' })}
      ${tile('#/notes', 7, 'note', 'Band notes', notes.length ? `${plural(notes.length, 'note')}${notesWeek ? ` · ${notesWeek} this week` : ''}` : 'Notes on recordings')}
      ${tile('#/gallery', 6, 'photos', 'Gallery', store.mine.photoCount ? plural(store.mine.photoCount, 'photo') : 'The band’s photos')}
      ${tile('#/discover', 4, 'compass', 'Discover', !fan ? 'Loading…' : !next ? 'Pick next week’s jam' : live && store.byId(live.itemId) ? `Jam of the Week: ${store.byId(live.itemId).title}` : 'Jam of the Week and top picks', { warn: !!fan && !next })}
      ${tile('#/news', 2, 'news', 'News feed', !newsInfo ? 'Loading…' : newsStatus(newsInfo))}
      ${tile('#/publish', 0, 'send', 'Publishing', toPost ? `${plural(toPost, 'post')} to finish` : 'Clips for socials')}
      ${tile('#/band', 6, 'people', 'Band pages', bandChanged ? 'Changes not published' : 'Bio, photos and gear', { warn: bandChanged })}
      ${tile('#/design', 5, 'palette', 'App design', 'Colors, fonts and logo')}
      ${tile('/fan/', 3, 'globe', 'Fan app', 'See what fans see', { ext: true })}
      ${tile('#/settings', 4, 'settings', 'Settings', infra ? 'Members, updates, storage' : 'Your password, connecting')}`);
  }

  // ---------- your stars ----------
  function row(i, listName) {
    return html`<div class="hrow" data-id="${i.id}" data-list="${listName}">
      <button class="play-btn" data-act="play" aria-label="Play ${i.title}">${icon('play', 14)}</button>
      <a class="main" href="#/item/${i.id}"><span class="t">${i.title}</span>
        <span class="s">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span class="s-tx">${fmtDate(i.recordedOn, { month: 'short', day: 'numeric', year: 'numeric' })} · ${CATEGORIES[i.category]}${i.duration ? ` · ${fmtTime(i.duration)}` : ''}</span></span></a>
      ${shareBtn(i.id)}${starBtn(i.id)}
    </div>`;
  }
  function renderStars() {
    const stars = pick(store.mine.stars);
    lists.stars = stars;
    const shown = more.stars ? stars : stars.slice(0, SHOW_STARS);
    put('stars', html`${head('stars', 'star', 'Your stars', { count: stars.length || '', sub: stars.length ? 'Newest star first.' : '', acts: stars.some(i => i.kind === 'audio') ? html`<button class="btn sm" data-playall="stars">${icon('play', 13)} Play all</button>` : '' })}
      ${body('stars', stars.length ? html`<div class="hlist">${shown.map(i => row(i, 'stars'))}</div>${stars.length > SHOW_STARS ? html`<button class="linkish more" data-more="stars">${more.stars ? 'Show fewer' : `Show all ${stars.length}`}</button>` : ''}`
        : html`<div class="hempty">${icon('star', 22)}<p>Tap the <b>star</b> next to any recording, in the Library or on its page, and it shows up here, ready to play.</p><a class="btn sm" href="#/library">Go to the Library</a></div>`)}`);
  }

  // ---------- notifications ----------
  function renderNotify() {
    if (!notify) return put('notify', html`${head('notify', 'bell', 'Notifications')}${body('notify', html`<p class="faint small"><span class="spinner"></span> Loading…</p>`)}`);
    const list = notify.filter(a => a.by !== store.me.id);
    const fresh = list.filter(a => a.at > seenBefore).length;
    const n = more.notify ? Math.min(list.length, MAX_NOTIFY) : SHOW_NOTIFY;
    const line = a => {
      const isNew = a.at > seenBefore;
      // A recording someone sent you: their message, and a button to play it (from where they were).
      if (a.share) {
        const i = store.byId(a.itemId);
        return html`<div class="nrow share ${isNew ? 'new' : ''}">${face(a.by, a.byName)}<span class="ntx">
            <span class="nt"><b>${a.byName}</b> sent you ${i ? html`<a href="#/item/${i.id}">${i.title}</a>` : 'a recording that’s gone now'}${a.t ? html` <span class="faint">from ${fmtTime(a.t)}</span>` : ''}</span>
            ${a.msg ? html`<q class="nmsg">${a.msg}</q>` : ''}
            <span class="ns"><span class="nkind">${icon('share', 12)} Shared with you</span><time>${timeAgo(a.at)}</time></span></span>
          ${i ? i.kind === 'audio' ? html`<button type="button" class="play-btn" data-from="${i.id}" data-t="${a.t || 0}" aria-label="Play ${i.title}">${icon('play', 14)}</button>` : html`<a class="play-btn" href="#/item/${i.id}?play=1" aria-label="Watch ${i.title}">${icon('play', 14)}</a>` : ''}
        </div>`;
      }
      const href = linkOf(a);
      const inner = html`${face(a.by, a.byName || 'Vault')}<span class="ntx"><span class="nt">${a.text}</span>
        <span class="ns">${a.for?.includes(store.me.id) ? html`<span class="foryou">For you</span>` : ''}${a.momentId || a.note ? html`<span class="nkind">${icon('note', 12)} Note</span>` : a.taskId ? html`<span class="nkind">${icon('tasks', 12)} Task</span>` : a.photos ? html`<span class="nkind">${icon('image', 12)} ${a.photos.length > 1 ? 'Photos' : 'Photo'}</span>` : a.songId ? html`<span class="nkind">${icon('song', 12)} ${a.songNoteId ? 'Song note' : 'Song'}</span>` : ''}<time>${timeAgo(a.at)}</time></span></span>${isNew ? html`<span class="ndot" title="New"></span>` : ''}`;
      return href ? html`<a class="nrow ${isNew ? 'new' : ''}" href="${href}">${inner}</a>` : html`<div class="nrow ${isNew ? 'new' : ''}">${inner}</div>`;
    };
    put('notify', html`${head('notify', 'bell', 'Notifications', { count: fresh ? `${fresh} new` : '', sub: 'What the rest of the band did, and what they sent you.' })}
      ${body('notify', list.length ? html`<div class="nlist">${list.slice(0, n).map(line)}</div>${list.length > SHOW_NOTIFY ? html`<button class="linkish more" data-more="notify">${more.notify ? 'Show fewer' : 'Show more'}</button>` : ''}`
        : html`<p class="faint small">Nothing from the rest of the band yet. New notes, tasks, uploads and recordings they send you show up here.</p>`)}`);
    renderPills();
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

  function render() { renderPills(); renderJump(); renderTiles(); renderStars(); renderNotify(); }

  root.addEventListener('click', e => {
    const f = e.target.closest('[data-fold]');
    if (f) {
      const id = f.dataset.fold;
      if (closed.has(id)) closed.delete(id); else closed.add(id);
      try { localStorage.setItem(FOLD_KEY(), JSON.stringify([...closed])); } catch { /* private mode */ }
      syncFold(id);
      if (id === 'notify') markSeen();
      return;
    }
    const g = e.target.closest('[data-goto]');
    if (g) {
      const id = g.dataset.goto;
      if (closed.has(id)) { closed.delete(id); syncFold(id); markSeen(); }
      $(`#${id}`, root).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      return;
    }
    const m = e.target.closest('[data-more]');
    if (m) { more[m.dataset.more] = !more[m.dataset.more]; (m.dataset.more === 'stars' ? renderStars : renderNotify)(); return; }
    const j = e.target.closest('[data-jump]');
    if (j) {
      if (player.item?.id === j.dataset.jump) player.toggle();
      else player.play(store.byId(j.dataset.jump));
      return;
    }
    const from = e.target.closest('[data-from]');
    if (from) {
      const i = store.byId(from.dataset.from);
      if (i) player.play(i, { at: Number(from.dataset.t) || 0 });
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
  loadTasks().catch(() => {}).finally(() => { tasksReady = true; renderPills(); renderTiles(); });
  loadSongs().catch(() => {}).finally(renderTiles);
  api('GET', '/api/news').then(r => {
    const t = r.now || Date.now();
    const live = r.news.filter(p => p.state === 'live' && p.at <= t);
    newsInfo = { live: live.length, scheduled: r.news.filter(p => p.state === 'live' && p.at > t).length, drafts: r.news.filter(p => p.state === 'draft').length, lastAt: Math.max(0, ...live.map(p => p.at)) };
  }).catch(() => { newsInfo = { live: 0, scheduled: 0, drafts: 0, lastAt: 0 }; }).finally(renderTiles);
  Promise.all([api('GET', '/api/discover'), api('GET', '/api/band')]).then(([d, b]) => {
    fan = d;
    bandChanged = b.changed;
  }).catch(() => { fan = { jotw: [], picks: [], thisWeek: '', live: null }; }).finally(() => { renderPills(); renderTiles(); });

  // Every 20 seconds the Vault checks in (store.js); notifications and tasks load again only when they changed.
  const unsub = store.subscribe(what => {
    if (what === 'tasks') { renderPills(); renderTiles(); return; }
    if (what === 'songs') { renderTiles(); return; }
    if (what === 'seen') return;
    if (what === 'items' || what === 'mine' || what === 'posts') {
      renderJump(); renderTiles(); renderStars();
      if (store.mine.activityAt !== notifyAt && notify) loadNotify();
      if (tasksReady) loadTasks({ ifChanged: true }).catch(() => {});
      if (songs.at >= 0) loadSongs({ ifChanged: true }).catch(() => {});
    }
  });
  const onVisible = () => { if (!document.hidden) markSeen(); };
  document.addEventListener('visibilitychange', onVisible);
  const unplay = player.on(() => { showPlaying(); renderJump(); });
  return { destroy() { unsub(); unplay(); document.removeEventListener('visibilitychange', onVisible); } };
}
