// The band working together in the Vault: the task list, notes on recordings, and each member's
// notifications (what the rest of the band did since they last looked at Home).
//
// db.data.tasks = [{ id, title, notes, assignees: [userId], due, itemId, songId (songs.js), done, doneAt, doneBy, createdBy, createdAt, updatedAt }]
// db.data.tasksAt: when the task list last changed (Home and Tasks reload when it moves).
// db.data.personal[userId].seenAt: the newest notification that member has seen.
// item.notesBy / item.notesAt: who last changed a recording's notes, and when.
import { sendJSON, readJSON, fail, newId, isISODate } from './util.js';

const MAX_DONE = 200;          // done tasks kept; older ones drop off
const NOTE_MERGE_MS = 30 * 60e3; // notes typed by the same person within 30 minutes count as one change

const fmtAt = t => { const s = Math.max(0, Math.floor(t)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const names = list => list.length <= 2 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

export function registerTeam({ route, db, getItem, getSong, userName, activity }) {
  const d = db.data;
  d.tasks ||= [];
  d.tasksAt ||= 0;
  d.personal ||= {};
  // Notes written before notes had an author: date them once, so they show among the band's notes.
  for (const i of d.items) if (i.notes?.trim() && !i.notesAt) { i.notesAt = i.updatedAt || i.createdAt; i.notesBy = null; }

  const userIds = () => new Set(d.users.map(u => u.id));
  const getTask = id => d.tasks.find(t => t.id === id);
  const needTask = id => getTask(id) || fail(404, 'That task is gone. Someone may have removed it.');

  const taskOut = t => {
    const ids = userIds();
    return {
      ...t,
      assignees: t.assignees.filter(id => ids.has(id)),
      createdByName: userName(t.createdBy),
      doneByName: t.doneBy ? userName(t.doneBy) : null,
      itemId: t.itemId && getItem(t.itemId) ? t.itemId : null,
      songId: t.songId && getSong(t.songId) ? t.songId : null
    };
  };
  const listOut = () => ({
    tasks: d.tasks.map(taskOut),
    tasksAt: d.tasksAt,
    users: d.users.map(u => ({ id: u.id, name: u.name }))
  });
  function changed() {
    // Keep every open task, and the newest done ones.
    const done = d.tasks.filter(t => t.done).sort((a, z) => z.doneAt - a.doneAt);
    if (done.length > MAX_DONE) { const drop = new Set(done.slice(MAX_DONE)); d.tasks = d.tasks.filter(t => !drop.has(t)); }
    d.tasksAt = Date.now();
    db.save();
  }

  // Cleans what the browser sent. `base` is the task being edited (or the defaults for a new one).
  function clean(b, base) {
    const t = { ...base };
    if ('title' in b) {
      t.title = String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!t.title) fail(400, 'Say what needs doing.');
    }
    if ('notes' in b) t.notes = String(b.notes ?? '').trim().slice(0, 2000);
    if ('assignees' in b) {
      if (!Array.isArray(b.assignees)) fail(400, 'Pick band members from the list.');
      const ids = userIds();
      t.assignees = [...new Set(b.assignees.map(String))].filter(id => ids.has(id)).slice(0, 12);
    }
    if ('due' in b) {
      if (b.due && !isISODate(b.due)) fail(400, 'Use a real date.');
      t.due = b.due || null;
    }
    if ('itemId' in b) {
      if (b.itemId && !getItem(String(b.itemId))) fail(400, 'That recording isn’t in the Vault any more.');
      t.itemId = b.itemId ? String(b.itemId) : null;
    }
    if ('songId' in b) {
      if (b.songId && !getSong(String(b.songId))) fail(400, 'That song isn’t in the Vault any more.');
      t.songId = b.songId ? String(b.songId) : null;
    }
    if ('done' in b) t.done = !!b.done;
    return t;
  }

  route('GET', '/api/tasks', ({ res }) => sendJSON(res, 200, listOut()));

  route('POST', '/api/tasks', async ({ req, res, user }) => {
    const b = await readJSON(req);
    if (!('title' in b)) fail(400, 'Say what needs doing.');
    const now = Date.now();
    const t = clean({ ...b, done: false }, { id: newId(8), title: '', notes: '', assignees: [], due: null, itemId: null, songId: null, done: false, doneAt: null, doneBy: null, createdBy: user.id, createdAt: now, updatedAt: now });
    d.tasks.push(t);
    changed();
    const others = t.assignees.filter(id => id !== user.id);
    const self = t.assignees.length === 1 && t.assignees[0] === user.id;
    const who = self ? ' and took it' : t.assignees.length ? ` for ${names(t.assignees.map(userName))}` : '';
    activity(user, `${user.name} added the task “${clip(t.title, 80)}”${who}`, null, { taskId: t.id, for: others });
    sendJSON(res, 201, { ...listOut(), task: taskOut(t) });
  });

  route('PATCH', '/api/tasks/:id', async ({ req, res, params, user }) => {
    const t = needTask(params.id);
    const b = await readJSON(req);
    const before = { ...t, assignees: [...t.assignees] };
    Object.assign(t, clean(b, t));
    t.updatedAt = Date.now();
    if (t.done && !before.done) { t.doneAt = t.updatedAt; t.doneBy = user.id; }
    if (!t.done && before.done) { t.doneAt = null; t.doneBy = null; }
    changed();
    const title = clip(t.title, 80);
    const added = t.assignees.filter(id => !before.assignees.includes(id));
    if (t.done && !before.done) {
      // Let whoever asked for it, and whoever else was on it, know.
      const tell = [...new Set([t.createdBy, ...t.assignees])].filter(id => id !== user.id);
      activity(user, `${user.name} finished “${title}”`, null, { taskId: t.id, for: tell });
    } else if (!t.done && before.done) {
      activity(user, `${user.name} opened “${title}” again`, null, { taskId: t.id, for: t.assignees.filter(id => id !== user.id) });
    }
    if (added.length && !t.done) {
      const self = added.includes(user.id), others = added.filter(id => id !== user.id);
      if (self && !others.length) activity(user, `${user.name} took the task “${title}”`, null, { taskId: t.id, for: t.createdBy !== user.id ? [t.createdBy] : [] });
      else activity(user, `${user.name} gave the task “${title}” to ${names(added.map(userName))}`, null, { taskId: t.id, for: others });
    }
    sendJSON(res, 200, { ...listOut(), task: taskOut(t) });
  });

  route('DELETE', '/api/tasks/:id', ({ res, params, user }) => {
    const t = needTask(params.id);
    d.tasks = d.tasks.filter(x => x !== t);
    changed();
    if (!t.done) activity(user, `${user.name} removed the task “${clip(t.title, 80)}”`, null, { for: t.assignees.filter(id => id !== user.id) });
    sendJSON(res, 200, listOut());
  });

  // ----- notes on recordings -----
  // A new moment (a note at a time in the recording).
  function momentAdded(item, m, user) {
    activity(user, `${user.name} added a note at ${fmtAt(m.t)} in “${clip(item.title, 60)}”: “${clip(m.text, 90)}”`, item.id, { momentId: m.id, note: true });
  }
  // The recording's notes text changed. Typing saves every second, so one sitting makes one notification.
  function notesChanged(item, user) {
    const now = Date.now();
    item.notesBy = user.id;
    item.notesAt = now;
    if (!item.notes.trim()) return;
    const i = d.activity.findIndex(a => a.note && !a.momentId && a.itemId === item.id && a.by === user.id && now - a.at < NOTE_MERGE_MS);
    if (i >= 0) {
      const [a] = d.activity.splice(i, 1);
      a.at = now;
      d.activity.unshift(a);
      db.save();
      return;
    }
    activity(user, `${user.name} wrote notes on “${clip(item.title, 60)}”`, item.id, { note: true });
  }

  // ----- sharing a recording with band members -----
  // Only the sender and the people it was sent to see it (`only`).
  route('GET', '/api/members', ({ res }) => sendJSON(res, 200, { users: d.users.map(u => ({ id: u.id, name: u.name })) }));
  route('POST', '/api/items/:id/share', async ({ req, res, params, user }) => {
    const item = getItem(params.id) || fail(404, 'That recording isn’t in the Vault any more.');
    const b = await readJSON(req);
    const ids = userIds();
    const to = [...new Set((Array.isArray(b.to) ? b.to : []).map(String))].filter(id => ids.has(id) && id !== user.id).slice(0, 12);
    if (!to.length) fail(400, 'Pick who to send it to.');
    const msg = String(b.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const t = Number(b.t);
    const at = Number.isFinite(t) && t >= 1 && (!item.duration || t < item.duration) ? Math.round(t * 10) / 10 : null;
    activity(user, `${user.name} shared “${clip(item.title, 60)}” with ${names(to.map(userName))}${msg ? `: “${clip(msg, 90)}”` : ''}`, item.id, { share: true, for: to, only: to, msg, t: at });
    sendJSON(res, 201, { ok: true, sent: to.length });
  });
  // Activity a member may see: everything, except shares between other people.
  const visibleTo = (a, user) => !a.only || a.by === user.id || a.only.includes(user.id);

  // ----- notifications -----
  const personal = user => (d.personal[user.id] ||= { stars: [], plays: {} });
  function mineOut(user) {
    const p = personal(user);
    // Someone new starts with the last 3 days as new, not the whole history.
    if (!p.seenAt) { p.seenAt = Date.now() - 3 * 864e5; db.save(); }
    return {
      seenAt: p.seenAt,
      unread: d.activity.filter(a => a.by !== user.id && a.at > p.seenAt && visibleTo(a, user)).length,
      openTasks: d.tasks.filter(t => !t.done && t.assignees.includes(user.id)).length,
      tasksAt: d.tasksAt,
      songsAt: d.songsAt || 0,
      photosAt: d.photosAt || 0,
      photoCount: (d.photos || []).length,
      activityAt: d.activity[0]?.at || 0
    };
  }
  route('POST', '/api/me/seen', async ({ req, res, user }) => {
    const b = await readJSON(req);
    const at = Number(b.at);
    if (!Number.isFinite(at)) fail(400, 'Missing time.');
    const p = personal(user);
    p.seenAt = Math.max(p.seenAt || 0, Math.min(at, Date.now()));
    db.save();
    sendJSON(res, 200, { mine: mineOut(user) });
  });

  // A recording was deleted: tasks keep their text but lose the link.
  function forgetItem(id) {
    let n = 0;
    for (const t of d.tasks) if (t.itemId === id) { t.itemId = null; n++; }
    if (n) d.tasksAt = Date.now();
  }

  return { mineOut, momentAdded, notesChanged, forgetItem, visibleTo };
}
