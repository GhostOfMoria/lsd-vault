// Home: each band member's own page. Their stars, what they play most and lately, what's new,
// and what fans see this week. Stars and plays belong to whoever is signed in.
import { html, icon, $, fmtTime, fmtDate, timeAgo, starBtn, accessPill, CATEGORIES } from '../ui.js';
import { store, api } from '../store.js';
import { player } from '../player.js';

const SHOW_STARS = 8;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function greeting(name) {
  const h = new Date().getHours();
  const first = String(name || '').trim().split(/\s+/)[0];
  return `${h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}${first ? `, ${first}` : ''}`;
}

export default function HomeView(root) {
  let allStars = false;
  let fan = null;      // Jam of the Week and picks, from /api/discover
  let bandChanged = false;
  const lists = {};    // what each list holds, for "play next"
  const drawn = {};    // what each part was last drawn with, so it's only redrawn when that changes

  root.innerHTML = html`<div class="page home">
    <div class="page-head">
      <div><h1>${greeting(store.me.name)}</h1><p>Your stars and what you’ve been playing. Only you see this page.</p></div>
      <div class="head-acts">
        <a class="btn" href="#/library">${icon('library', 16)} Library</a>
        <a class="btn primary" href="#/upload">${icon('upload', 16)} <span class="lbl">Add recordings</span></a>
      </div>
    </div>
    <div class="home-grid">
      <div class="home-main">
        <section class="card hcard" id="stars"></section>
        <section class="card hcard" id="newest"></section>
      </div>
      <div class="home-side">
        <section class="card hcard" id="fan"></section>
        <section class="card hcard" id="lately"></section>
        <section class="card hcard" id="most"></section>
      </div>
    </div>
  </div>`.s;

  const pick = ids => ids.map(id => store.byId(id)).filter(Boolean);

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
    if (drawn[id] === markup.s) return;
    drawn[id] = markup.s;
    $(`#${id}`, root).innerHTML = markup.s;
    showPlaying();
  }

  function renderStars() {
    const stars = pick(store.mine.stars);
    lists.stars = stars;
    const shown = allStars ? stars : stars.slice(0, SHOW_STARS);
    put('stars', html`<div class="card-head"><div><h2 class="hh">${icon('star', 16)} Your stars</h2><p>${stars.length ? `${plural(stars.length, 'recording')}, newest star first.` : 'Recordings you star collect here.'}</p></div>
        ${stars.some(i => i.kind === 'audio') ? html`<button class="btn sm" data-playall="stars">${icon('play', 13)} Play all</button>` : ''}</div>
      ${stars.length ? html`<div class="hlist">${shown.map(i => row(i, 'stars'))}</div>
        ${stars.length > SHOW_STARS ? html`<button class="linkish more" data-more>${allStars ? 'Show fewer' : `Show all ${stars.length}`}</button>` : ''}`
        : html`<div class="hempty">${icon('star', 22)}<p>Tap the <b>star</b> next to any recording, in the Library or on its page, and it shows up here, ready to play.</p><a class="btn sm" href="#/library">Go to the Library</a></div>`}`);
  }

  function renderPlays() {
    const plays = Object.entries(store.mine.plays).filter(([id]) => store.byId(id));
    const lately = [...plays].sort((a, z) => z[1].last - a[1].last).slice(0, 6);
    const most = [...plays].sort((a, z) => z[1].n - a[1].n || z[1].last - a[1].last).slice(0, 6);
    lists.lately = pick(lately.map(([id]) => id));
    lists.most = pick(most.map(([id]) => id));
    const none = html`<p class="faint small">What you listen to shows up here. A play counts after about 30 seconds.</p>`;
    put('lately', html`<div class="card-head"><h2 class="hh">${icon('refresh', 15)} Played lately</h2></div>
      ${lately.length ? html`<div class="hlist">${lately.map(([id, p]) => row(store.byId(id), 'lately', timeAgo(p.last)))}</div>` : none}`);
    put('most', html`<div class="card-head"><h2 class="hh">${icon('hifi', 15)} Played most</h2></div>
      ${most.length ? html`<div class="hlist">${most.map(([id, p]) => row(store.byId(id), 'most', plural(p.n, 'play')))}</div>` : none}`);
  }

  function renderNewest() {
    const newest = [...store.items].sort((a, z) => z.createdAt - a.createdAt).slice(0, 5);
    lists.newest = newest;
    put('newest', html`<div class="card-head"><div><h2 class="hh">${icon('upload', 15)} New in the Vault</h2><p>The latest uploads from the whole band.</p></div><a class="btn ghost sm" href="#/library">See all</a></div>
      ${newest.length ? html`<div class="hlist">${newest.map(i => row(i, 'newest', html`<span title="Added by ${i.createdByName}">${timeAgo(i.createdAt)}</span>`))}</div>`
        : html`<p class="faint small">Nothing yet. <a href="#/upload">Add the first recordings.</a></p>`}`);
  }

  function renderFan() {
    if (!fan) return put('fan', html`<div class="card-head"><h2 class="hh">${icon('globe', 15)} On the fan app</h2></div><p class="faint small"><span class="spinner"></span> Loading…</p>`);
    const byStart = new Map(fan.jotw.map(e => [e.start, e]));
    const live = fan.live && byStart.get(fan.live);
    const next = byStart.get(addDays(fan.thisWeek, 7));
    const mine = fan.picks.find(p => p.you);
    const title = e => store.byId(e.itemId)?.title || 'A recording';
    put('fan', html`<div class="card-head"><h2 class="hh">${icon('globe', 15)} On the fan app</h2><a class="btn ghost sm" href="#/discover">Discover</a></div>
      <div class="fanlines">
        <div><span class="k">Jam of the Week</span>${live ? html`<a href="#/item/${live.itemId}">${title(live)}</a><span class="faint"> since ${fmtDate(live.start, { month: 'short', day: 'numeric' })}</span>` : html`<span class="faint">None yet. <a href="#/discover">Pick one</a></span>`}</div>
        <div><span class="k">Next week</span>${next ? html`<a href="#/item/${next.itemId}">${title(next)}</a>${store.byId(next.itemId)?.fan.access === 'off' ? html` ${accessPill('off')}` : ''}` : html`<span class="warn-tx">${icon('info', 13)} Nothing picked. <a href="#/discover">Pick one</a></span>`}</div>
        <div><span class="k">Your top picks</span>${mine?.list.length ? html`<a href="#/discover">${plural(mine.list.length, 'pick')}</a>` : html`<span class="faint">None yet. <a href="#/discover">Choose your favorites</a></span>`}</div>
        ${bandChanged ? html`<div><span class="k">Band pages</span><span class="warn-tx">${icon('info', 13)} Changes not published. <a href="#/band">Review</a></span></div>` : ''}
      </div>`);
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

  function render() { renderStars(); renderPlays(); renderNewest(); renderFan(); }

  root.addEventListener('click', e => {
    if (e.target.closest('[data-more]')) { allStars = !allStars; renderStars(); return; }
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
  Promise.all([api('GET', '/api/discover'), api('GET', '/api/band')]).then(([d, b]) => {
    fan = d;
    bandChanged = b.changed;
    renderFan();
  }).catch(() => { fan = { jotw: [], picks: [], thisWeek: '', live: null }; renderFan(); });

  const unsub = store.subscribe(what => { if (what === 'items' || what === 'mine') render(); });
  const unplay = player.on(showPlaying);
  return { destroy() { unsub(); unplay(); } };
}
