// Tasks: what the band needs to get done. Everyone sees every task; yours come first.
// #/tasks?t=<id> highlights one task (notifications link here). #/tasks?song=<id> shows one song's tasks.
import { html, icon, $, toast } from '../ui.js';
import { store } from '../store.js';
import { tasks, loadTasks, groups, taskRow, taskClick, taskDialog } from '../tasks.js';
import { songs, songById, loadSongs, sortSongs } from '../songs.js';

const SHOW_DONE = 10;

export default function TasksView(root, route) {
  let ready = false, showDone = false, allDone = false;
  let flash = route.query.get('t');
  let only = route.query.get('song') || '';   // '' every task, '-' tasks with no song, or a song id
  let drawn = '';

  root.innerHTML = html`<div class="page tasks-page">
    <div class="page-head">
      <div><h1>Tasks</h1><p>What the band needs to get done. Everyone sees every task. Yours come first.</p></div>
      <div class="head-acts"><button class="btn primary" id="tNew">${icon('plus', 16)} New task</button></div>
    </div>
    <div class="toolbar tsong-bar" id="tbar" hidden></div>
    <div id="tlist"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
  </div>`.s;

  function group(title, list, empty, opts) {
    return html`<section class="tgroup">
      <h2 class="tg-h">${title}<span class="hcount">${list.length}</span></h2>
      ${list.length ? html`<div class="tlist">${list.map(t => taskRow(t, opts))}</div>` : html`<p class="faint small tg-empty">${empty}</p>`}
    </section>`;
  }

  // The song filter: only songs that have tasks, plus the one picked.
  function renderBar() {
    const bar = $('#tbar', root);
    const used = new Set(tasks.list.map(t => t.songId).filter(Boolean));
    const list = sortSongs(songs.list.filter(s => used.has(s.id) || s.id === only));
    bar.hidden = !list.length;
    if (!list.length) return;
    const markup = html`<label class="label" for="tsong">Song</label>
      <select id="tsong"><option value="">All tasks</option><option value="-" ${only === '-' ? 'selected' : ''}>Not for a song</option>${list.map(s => html`<option value="${s.id}" ${s.id === only ? 'selected' : ''}>${s.title}</option>`)}</select>
      ${only && only !== '-' && songById(only) ? html`<a class="btn sm" href="#/songs/${only}">${icon('song', 14)} Open the song</a>` : ''}`.s;
    if (bar.dataset.m !== markup) { bar.dataset.m = markup; bar.innerHTML = markup; }
  }

  function render() {
    if (!ready) return;
    renderBar();
    const pool = !only ? tasks.list : tasks.list.filter(t => (only === '-' ? !t.songId : t.songId === only));
    const g = groups(pool);
    const done = allDone ? g.done : g.done.slice(0, SHOW_DONE);
    const markup = html`
      ${only && !pool.length ? html`<p class="faint small">No tasks for this song yet.</p>` : !tasks.list.length ? html`<div class="empty"><span style="color:var(--accent)">${icon('tasks', 34)}</span><h2>No tasks yet</h2><p>Add the first one: something the band needs to do, like booking a show or fixing a cable. Give it to someone, or leave it up for grabs.</p><button class="btn primary" data-new>${icon('plus', 16)} New task</button></div>` : html`
      ${group('Yours', g.mine, 'Nothing on your list right now.')}
      ${group('Up for grabs', g.free, 'Nothing waiting for someone to take it.', { take: true })}
      ${group('Everyone else', g.others, 'Nobody else has anything open.')}
      ${g.done.length ? html`<section class="tgroup">
        <button type="button" class="tg-h tg-fold" data-showdone aria-expanded="${showDone}">Done<span class="hcount">${g.done.length}</span>${icon('down', 16)}</button>
        ${showDone ? html`<div class="tlist">${done.map(t => taskRow(t))}</div>
          ${g.done.length > SHOW_DONE ? html`<button class="linkish more" data-alldone>${allDone ? 'Show fewer' : `Show all ${g.done.length}`}</button>` : ''}` : ''}
      </section>` : ''}`}`.s;
    if (markup === drawn) return;
    drawn = markup;
    $('#tlist', root).innerHTML = markup;
    if (flash) {
      const el = $(`#task-${CSS.escape(flash)}`, root);
      if (!el && tasks.list.some(t => t.id === flash && t.done) && !showDone) { showDone = allDone = true; return render(); }
      if (el) {
        el.classList.add('flash');
        el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      } else toast('That task is gone. Someone may have removed it.', 'err');
      flash = null;
    }
  }

  root.addEventListener('click', async e => {
    if (e.target.closest('#tNew, [data-new]')) { await taskDialog(null, { songId: only && only !== '-' ? only : null }); return; }
    if (e.target.closest('[data-showdone]')) { showDone = !showDone; render(); return; }
    if (e.target.closest('[data-alldone]')) { allDone = !allDone; render(); return; }
    await taskClick(e);
  });

  root.addEventListener('change', e => {
    if (e.target.id !== 'tsong') return;
    only = e.target.value;
    // Keep the choice in the address (for Back and reloads) without drawing the screen again.
    history.replaceState(null, '', only ? `#/tasks?song=${encodeURIComponent(only)}` : '#/tasks');
    render();
  });

  Promise.all([loadTasks(), loadSongs().catch(() => {})]).then(() => { ready = true; render(); })
    .catch(err => { $('#tlist', root).innerHTML = html`<p class="err-text">${err.message}</p>`.s; });

  // Someone else changed the list: the 20-second check notices, and it loads again.
  const unsub = store.subscribe(what => {
    if (what === 'tasks' || what === 'songs') render();
    if (what === 'items' && ready) { loadTasks({ ifChanged: true }).catch(() => {}); loadSongs({ ifChanged: true }).catch(() => {}); }
  });
  return { destroy() { unsub(); } };
}
