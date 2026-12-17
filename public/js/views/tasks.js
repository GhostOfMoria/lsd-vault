// Tasks: what the band needs to get done. Everyone sees every task; yours come first.
// #/tasks?t=<id> highlights one task (notifications link here).
import { html, icon, $, timeAgo, toast } from '../ui.js';
import { store } from '../store.js';
import { tasks, loadTasks, changeTask, groups, dueTag, isLate, userName, face, taskDialog } from '../tasks.js';

const SHOW_DONE = 10;

export default function TasksView(root, route) {
  let ready = false, showDone = false, allDone = false;
  let flash = route.query.get('t');
  let drawn = '';

  root.innerHTML = html`<div class="page tasks-page">
    <div class="page-head">
      <div><h1>Tasks</h1><p>What the band needs to get done. Everyone sees every task. Yours come first.</p></div>
      <div class="head-acts"><button class="btn primary" id="tNew">${icon('plus', 16)} New task</button></div>
    </div>
    <div id="tlist"><p class="faint small"><span class="spinner"></span> Loading…</p></div>
  </div>`.s;

  function row(t, { take = false } = {}) {
    const i = t.itemId && store.byId(t.itemId);
    return html`<div class="task ${t.done ? 'done' : ''} ${isLate(t) ? 'late' : ''}" data-task="${t.id}" id="task-${t.id}">
      <button type="button" class="tcheck ${t.done ? 'on' : ''}" data-done aria-pressed="${t.done}" aria-label="${t.done ? 'Done. Tap to open it again' : 'Mark done'}" title="${t.done ? 'Open it again' : 'Mark done'}">${icon('check', 15)}</button>
      <div class="tbody">
        <button type="button" class="tt" data-edit>${t.title}</button>
        ${t.notes ? html`<p class="tn">${t.notes}</p>` : ''}
        <div class="tmeta">
          ${t.assignees.length ? t.assignees.map(id => html`<span class="tchip">${face(id, userName(id) === 'You' ? store.me.name : userName(id))}${userName(id)}</span>`) : html`<span class="tchip free">Up for grabs</span>`}
          ${dueTag(t)}
          ${i ? html`<a class="tchip trec" href="#/item/${i.id}">${icon(i.kind === 'video' ? 'film' : 'wave', 13)}<span>${i.title}</span></a>` : ''}
          <span class="tby">${t.done ? `Done by ${t.doneByName} ${timeAgo(t.doneAt)}` : `Added by ${t.createdBy === store.me.id ? 'you' : t.createdByName} ${timeAgo(t.createdAt)}`}</span>
        </div>
      </div>
      ${take ? html`<button type="button" class="btn sm" data-take>Take it</button>` : ''}
    </div>`;
  }

  function group(title, list, empty, opts) {
    return html`<section class="tgroup">
      <h2 class="tg-h">${title}<span class="hcount">${list.length}</span></h2>
      ${list.length ? html`<div class="tlist">${list.map(t => row(t, opts))}</div>` : html`<p class="faint small tg-empty">${empty}</p>`}
    </section>`;
  }

  function render() {
    if (!ready) return;
    const g = groups();
    const done = allDone ? g.done : g.done.slice(0, SHOW_DONE);
    const markup = html`
      ${!tasks.list.length ? html`<div class="empty"><span style="color:var(--accent)">${icon('tasks', 34)}</span><h2>No tasks yet</h2><p>Add the first one: something the band needs to do, like booking a show or fixing a cable. Give it to someone, or leave it up for grabs.</p><button class="btn primary" data-new>${icon('plus', 16)} New task</button></div>` : html`
      ${group('Yours', g.mine, 'Nothing on your list right now.')}
      ${group('Up for grabs', g.free, 'Nothing waiting for someone to take it.', { take: true })}
      ${group('Everyone else', g.others, 'Nobody else has anything open.')}
      ${g.done.length ? html`<section class="tgroup">
        <button type="button" class="tg-h tg-fold" data-showdone aria-expanded="${showDone}">Done<span class="hcount">${g.done.length}</span>${icon('down', 16)}</button>
        ${showDone ? html`<div class="tlist">${done.map(t => row(t))}</div>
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
    if (e.target.closest('#tNew, [data-new]')) { await taskDialog(); return; }
    if (e.target.closest('[data-showdone]')) { showDone = !showDone; render(); return; }
    if (e.target.closest('[data-alldone]')) { allDone = !allDone; render(); return; }
    const el = e.target.closest('[data-task]');
    if (!el) return;
    const t = tasks.list.find(x => x.id === el.dataset.task);
    if (!t) return;
    try {
      if (e.target.closest('[data-done]')) {
        await changeTask(t.id, { done: !t.done });
        if (!t.done) toast('Done. Nice one.');
      } else if (e.target.closest('[data-take]')) {
        await changeTask(t.id, { assignees: [store.me.id] });
        toast('It’s yours now.');
      } else if (e.target.closest('[data-edit]')) {
        await taskDialog(t);
      }
    } catch (err) { toast(err.message, 'err'); }
  });

  loadTasks().then(() => { ready = true; render(); })
    .catch(err => { $('#tlist', root).innerHTML = html`<p class="err-text">${err.message}</p>`.s; });

  // Someone else changed the list: the 20-second check notices, and it loads again.
  const unsub = store.subscribe(what => {
    if (what === 'tasks') render();
    if (what === 'items' && ready) loadTasks({ ifChanged: true }).catch(() => {});
  });
  return { destroy() { unsub(); } };
}
