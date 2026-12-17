// The band's task list, shared by the Tasks screen and the "Your tasks" card on Home.
// Everyone sees every task. Yours come first, then the ones nobody has taken, then everyone else's.
import { html, icon, initials, idColor, fmtDate, confirmDialog } from './ui.js';
import { store, api } from './store.js';
import { pickRecording } from './pickers.js';

export const tasks = { list: [], users: [], at: -1 };

// Loads the list. With `ifChanged`, only when the server says it changed since the last load.
export async function loadTasks({ ifChanged = false } = {}) {
  if (ifChanged && store.mine.tasksAt === tasks.at) return false;
  take(await api('GET', '/api/tasks'));
  return true;
}
function take(r) {
  tasks.list = r.tasks;
  tasks.users = r.users;
  tasks.at = r.tasksAt;
  store.mine.tasksAt = r.tasksAt;
  store.mine.openTasks = r.tasks.filter(t => !t.done && t.assignees.includes(store.me.id)).length;
  store.emit('tasks');
}
export async function changeTask(id, body) { take(await api('PATCH', `/api/tasks/${id}`, body)); }

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const isLate = t => !t.done && t.due && t.due < today();

// Due date, in words: "Due today", "Due tomorrow", "Due Fri, Dec 19", or late.
export function dueTag(t) {
  if (!t.due) return '';
  const now = today();
  const word = t.due === now ? 'today' : t.due === addDays(now, 1) ? 'tomorrow' : t.due === addDays(now, -1) ? 'yesterday'
    : fmtDate(t.due, { weekday: 'short', month: 'short', day: 'numeric', ...(t.due.slice(0, 4) !== now.slice(0, 4) ? { year: 'numeric' } : {}) });
  const late = isLate(t);
  return html`<span class="tdue ${late ? 'late' : t.due === now && !t.done ? 'soon' : ''}">${icon('calendar', 13)}${late ? 'Was due' : 'Due'} ${word}</span>`;
}

const byDue = (a, z) => (a.due || '9999').localeCompare(z.due || '9999') || a.createdAt - z.createdAt;
export function groups(list = tasks.list) {
  const me = store.me.id;
  const open = list.filter(t => !t.done);
  return {
    mine: open.filter(t => t.assignees.includes(me)).sort(byDue),
    free: open.filter(t => !t.assignees.length).sort(byDue),
    others: open.filter(t => t.assignees.length && !t.assignees.includes(me)).sort(byDue),
    done: list.filter(t => t.done).sort((a, z) => z.doneAt - a.doneAt)
  };
}

export const userName = id => (id === store.me.id ? 'You' : tasks.users.find(u => u.id === id)?.name || 'Someone');
export const face = (id, name) => html`<span class="avatar xs" data-c="${idColor(id)}" aria-hidden="true">${initials(name)}</span>`;

// The add or edit dialog. Resolves to true when something was saved or deleted.
export function taskDialog(task = null, { itemId = null } = {}) {
  return new Promise(resolve => {
    const me = store.me.id;
    let rec = task ? task.itemId : itemId;
    const picked = new Set(task ? task.assignees : []);
    const people = [...tasks.users].sort((a, z) => (z.id === me) - (a.id === me) || a.name.localeCompare(z.name));
    const d = document.createElement('dialog');
    d.className = 'task-dialog';
    d.innerHTML = html`<form method="dialog" novalidate>
      <h2>${task ? 'Edit task' : 'New task'}</h2>
      <div class="fields">
        <div class="field"><label for="td-t">What needs doing</label><input id="td-t" type="text" maxlength="200" value="${task?.title || ''}" placeholder="Restring the bass, book the next show…"></div>
        <div class="field"><label for="td-n">Details <span class="faint">(if any)</span></label><textarea id="td-n" maxlength="2000" rows="3" placeholder="Anything that helps: where, who to ask, links…">${task?.notes || ''}</textarea></div>
        <div class="field"><label id="td-wl">Who’s doing it</label>
          <div class="who" role="group" aria-labelledby="td-wl">${people.map(u => html`<label class="whochip"><input type="checkbox" value="${u.id}" ${picked.has(u.id) ? 'checked' : ''}>${face(u.id, u.name)}<span>${u.id === me ? 'Me' : u.name}</span></label>`)}</div>
          <span class="hint">Tick nobody and it’s up for grabs: anyone can take it.</span></div>
        <div class="row-2">
          <div class="field"><label for="td-d">Due <span class="faint">(if any)</span></label><input id="td-d" type="date" value="${task?.due || ''}"></div>
          <div class="field"><label id="td-rl">Recording <span class="faint">(if any)</span></label><div class="td-rec" aria-labelledby="td-rl"></div></div>
        </div>
      </div>
      <p class="err-text" role="alert"></p>
      <div class="acts">${task ? html`<button type="button" class="btn danger" data-del>${icon('trash', 15)} Delete</button><span class="spacer"></span>` : ''}
        <button type="button" class="btn ghost" data-no>Cancel</button><button class="btn primary" data-yes>${task ? 'Save' : 'Add task'}</button></div>
    </form>`.s;
    const $d = s => d.querySelector(s);
    const err = $d('.err-text');
    const drawRec = () => {
      const i = rec && store.byId(rec);
      $d('.td-rec').innerHTML = i
        ? html`<span class="td-recname">${icon(i.kind === 'video' ? 'film' : 'wave', 14)}<span>${i.title}</span></span><button type="button" class="icon-btn" data-rec-x aria-label="Unlink the recording">${icon('x', 15)}</button>`.s
        : html`<button type="button" class="btn" data-rec>${icon('wave', 15)} Pick one</button>`.s;
    };
    drawRec();
    let saved = false, busy = false;
    d.addEventListener('click', async e => {
      if (e.target.closest('[data-no]')) return d.close();
      if (e.target.closest('[data-rec-x]')) { rec = null; return drawRec(); }
      if (e.target.closest('[data-rec]')) {
        const id = await pickRecording({ title: 'Link a recording', body: 'The task shows a link to it.' });
        if (id) { rec = id; drawRec(); }
        return;
      }
      if (e.target.closest('[data-del]') && !busy) {
        if (!await confirmDialog({ title: 'Delete this task?', body: `“${task.title}” goes away for everyone. If it’s finished, tick it done instead.`, ok: 'Delete', danger: true })) return;
        busy = true;
        try { take(await api('DELETE', `/api/tasks/${task.id}`)); saved = true; d.close(); }
        catch (x) { err.textContent = x.message; }
        busy = false;
      }
    });
    $d('form').addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const body = {
        title: $d('#td-t').value.trim(),
        notes: $d('#td-n').value,
        assignees: [...d.querySelectorAll('.who input:checked')].map(x => x.value),
        due: $d('#td-d').value || null,
        itemId: rec || null
      };
      if (!body.title) { err.textContent = 'Say what needs doing.'; return $d('#td-t').focus(); }
      busy = true;
      try {
        take(task ? await api('PATCH', `/api/tasks/${task.id}`, body) : await api('POST', '/api/tasks', body));
        saved = true;
        d.close();
      } catch (x) { err.textContent = x.message; }
      busy = false;
    });
    d.addEventListener('close', () => { resolve(saved); d.remove(); });
    document.body.append(d);
    d.showModal();
    if (!task) $d('#td-t').focus();
  });
}
