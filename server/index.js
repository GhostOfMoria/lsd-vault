// Love Said Demeter Vault: the band's private library, publishing desk and fan app design studio.
// Start with:  npm start   (or: node server/index.js)
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import {
  sendJSON, readJSON, fail, HttpError, newId, kindFor, safeName, guessDate, localDate, isISODate,
  extOf, decodeHeader, titleFromName, clockStamp, fmtClock
} from './util.js';
import { openStore } from './store.js';
import * as auth from './auth.js';
import { libraryPaths, absPath, relPath, uniquePath, dateFolder, moveFile, streamFile } from './media.js';
import { createJobs } from './jobs.js';
import { sanitizeTheme, themeOptions } from './theme.js';
import { createUpdater } from './updater.js';
import { registerFeatures } from './features.js';
import { registerRemoteUpdate } from './remote-update.js';
import { registerTeam } from './team.js';
import { registerSongs } from './songs.js';
import { registerGallery } from './gallery.js';
import { registerNews } from './news.js';

const VERSION = '0.1.0';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const FAN_DIR = path.join(ROOT, 'fan');

// ---------- config ----------
function loadConfig() {
  const file = path.join(ROOT, 'config.json');
  const defaults = { port: 8484, host: '127.0.0.1', libraryPath: './vault-data', ffmpegPath: '', ffprobePath: '', secureCookies: false, autoUpdate: true, updateHour: 4 };
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(defaults, null, 2) + '\n');
    console.log('Created config.json with the default settings.');
    return defaults;
  }
  // Some Windows editors save a byte-order mark first; JSON.parse can't read past it.
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) }; } catch (e) {
    console.error(`config.json could not be read: ${e.message}`);
    process.exit(1);
  }
}
const config = loadConfig();
if (process.env.VAULT_PORT) config.port = Number(process.env.VAULT_PORT);
if (process.env.VAULT_LIBRARY) config.libraryPath = process.env.VAULT_LIBRARY;

const LIB = path.resolve(ROOT, config.libraryPath);
const P = libraryPaths(LIB);
for (const d of [P.root, P.vault, P.incoming, P.derived, P.trash, P.brand, P.backups]) fs.mkdirSync(d, { recursive: true });
// Leftovers from uploads that were cut off.
for (const f of fs.readdirSync(P.incoming)) fs.rmSync(path.join(P.incoming, f), { force: true });

let db;
try { db = openStore(P.vault, P.backups); } catch (e) { console.error(e.message); process.exit(1); }
const jobs = createJobs({ db, P, config });
let activeUploads = 0;
const updater = createUpdater({
  root: ROOT,
  config,
  isIdle: () => activeUploads === 0 && !jobs.status().running && !jobs.status().waiting,
  restart: code => shutdown(code)
});

// ---------- helpers ----------
const CATEGORIES = ['jam', 'song', 'clip', 'rehearsal', 'live', 'other'];
const ACCESS = ['off', 'free', 'members', 'sale'];
const ACCESS_LABEL = { off: 'band only', free: 'free', members: 'members only', sale: 'for sale' };
const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'facebook'];
const PLATFORM_LABEL = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook' };

const items = () => db.data.items;
const getItem = id => items().find(i => i.id === id);
const needItem = id => getItem(id) || fail(404, 'That item is no longer in the Vault.');

// Folders exist only inside the Vault. The files on disk stay in their date folders.
const folders = () => db.data.folders;
const getFolder = id => (id ? folders().find(f => f.id === id) : undefined);
const needFolder = id => getFolder(id) || fail(404, 'That folder is no longer in the Vault.');
// Where something goes: null is the top of the Library.
const folderTarget = id => (id === null || id === undefined || id === '' ? null : needFolder(String(id)).id);
const folderLabel = id => (id ? `“${getFolder(id)?.name || 'a folder'}”` : 'the top of the Library');
// A session folder belongs to one recording date (folder.day). It sits inside that session in the
// Library and only holds recordings from that date. Folders without a day are the band's own folders.
const dayOf = f => f?.day || null;
// Where a recording really sits: a session folder only counts when the dates match; otherwise the
// recording shows in the folder around it.
const homeFor = (folderId, recordedOn) => {
  const f = getFolder(folderId);
  return f && f.day && f.day !== recordedOn ? (getFolder(f.parentId)?.id || null) : (f?.id || null);
};
function folderName(v) {
  const name = String(v ?? '').replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, 80);
  if (!name) fail(400, 'Give the folder a name.');
  return name;
}
// Names only clash with folders in the same place: same parent and same session (or both without one).
const siblings = (parentId, except, day = dayOf(except)) => folders().filter(f => f !== except && f.parentId === parentId && dayOf(f) === day);
function checkFreeName(name, parentId, except = null, day = dayOf(except)) {
  if (siblings(parentId, except, day).some(f => f.name.toLowerCase() === name.toLowerCase())) fail(409, `There’s already a folder called “${name}” there.`);
}
// "Basement", then "Basement (2)", for folders that land next to one with the same name.
function freeName(name, parentId, except) {
  const taken = new Set(siblings(parentId, except).map(f => f.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`.toLowerCase())) return `${base} (${n})`;
}
// True when folder `id` is `ancestorId` or somewhere inside it.
function isWithin(id, ancestorId) {
  for (let f = getFolder(id), n = 0; f && n < 1000; f = getFolder(f.parentId), n++) if (f.id === ancestorId) return true;
  return false;
}
const userName = id => db.data.users.find(u => u.id === id)?.name || 'Someone';
const isLoopback = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

// `more` links an entry to what it is about (momentId, note, taskId) and says who it is for (`for`: user ids).
function activity(user, text, itemId = null, more = null) {
  db.data.activity.unshift({ id: newId(6), at: Date.now(), by: user?.id || null, text, itemId, ...more });
  if (db.data.activity.length > 300) db.data.activity.length = 300;
  db.save();
}

const itemOut = i => ({ ...i, createdByName: userName(i.createdBy), notesByName: i.notesBy ? userName(i.notesBy) : null, moments: i.moments.map(m => ({ ...m, byName: userName(m.by) })) });

function newItem({ id, kind, name, dest, size, recordedOn, dateFrom, user, title, category = 'jam', parentId = null, clip = null, folderId = null }) {
  const now = Date.now();
  return {
    id, title, kind, category, recordedOn, dateFrom, folderId, notes: '', tags: [],
    files: { original: { path: relPath(LIB, dest), name, size } },
    duration: null, peaks: null, video: null, status: 'queued', statusNote: '',
    fan: { access: 'off', price: null, previewSec: 300, featured: false, publishedAt: null },
    moments: [], parentId, clip, createdBy: user.id, createdAt: now, updatedAt: now
  };
}

function cleanTags(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(',');
  return [...new Set(list.map(t => String(t).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean))].slice(0, 20);
}

function makeUser(b, role) {
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) fail(400, 'Add a name.');
  const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Add a valid email address.');
  if (db.data.users.some(u => u.email === email)) fail(409, 'Someone in the band already uses that email.');
  auth.validatePassword(b.password);
  return { id: newId(), name, email, role, ...auth.hashPassword(b.password), createdAt: Date.now() };
}

function themeOut() {
  const t = db.data.theme;
  return {
    draft: t.draft,
    live: t.live,
    changed: JSON.stringify(t.draft) !== JSON.stringify(t.live),
    publishedAt: t.publishedAt,
    publishedBy: t.publishedBy ? userName(t.publishedBy) : null,
    options: themeOptions()
  };
}

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const [x, y] = a.address.split('.').map(Number);
      out.push({ name, url: `http://${a.address}:${config.port}`, tailscale: x === 100 && y >= 64 && y <= 127 });
    }
  }
  return out;
}

function defaultCaption(item) {
  const site = db.data.settings.fanSiteUrl || '[fan site link]';
  const when = new Date(item.recordedOn + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return `${item.title}. Live improv from the studio, ${when}.\n\nHear the full jam: ${site}\n\n#lovesaiddemeter #improv #jamband #livemusic`;
}

const postOut = p => ({ ...p, createdByName: userName(p.createdBy) });

// ---------- router ----------
const routes = [];
function route(method, pattern, handler, access = 'member') {
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
  routes.push({ method, re, handler, access });
}

// ----- accounts -----
route('GET', '/api/me', ({ res, user, req }) => sendJSON(res, 200, {
  user: user ? auth.publicUser(user) : null,
  needsSetup: db.data.users.length === 0,
  setupHere: isLoopback(req)
}), 'none');

route('POST', '/api/setup', async ({ req, res }) => {
  if (db.data.users.length) fail(409, 'The Vault is already set up. Sign in instead.');
  if (!isLoopback(req)) fail(403, 'Set up the Vault on the studio PC itself, at http://localhost:' + config.port);
  const user = makeUser(await readJSON(req), 'infra');
  db.data.users.push(user);
  activity(user, `${user.name} set up the Vault`);
  auth.startSession(db, res, user, config.secureCookies);
  sendJSON(res, 201, { user: auth.publicUser(user) });
}, 'none');

route('POST', '/api/login', async ({ req, res }) => {
  const b = await readJSON(req);
  const email = String(b.email || '').trim().toLowerCase();
  const t = auth.throttle(`${req.socket.remoteAddress}|${email}`);
  const user = db.data.users.find(u => u.email === email);
  if (!auth.checkPassword(String(b.password || ''), user)) { t.failed(); fail(401, 'That email and password don’t match.'); }
  t.ok();
  auth.startSession(db, res, user, config.secureCookies);
  sendJSON(res, 200, { user: auth.publicUser(user) });
}, 'none');

route('POST', '/api/logout', ({ req, res }) => {
  auth.endSession(db, req, res, config.secureCookies);
  sendJSON(res, 200, { ok: true });
}, 'none');

route('POST', '/api/me/password', async ({ req, res, user }) => {
  const b = await readJSON(req);
  if (!auth.checkPassword(String(b.current || ''), user)) fail(400, 'Your current password isn’t right.');
  auth.validatePassword(b.next);
  Object.assign(user, auth.hashPassword(b.next));
  auth.endUserSessions(db, user.id, auth.currentSid(req));
  db.save();
  sendJSON(res, 200, { ok: true });
});

route('GET', '/api/users', ({ res }) => sendJSON(res, 200, { users: db.data.users.map(auth.publicUser) }));

route('POST', '/api/users', async ({ req, res, user }) => {
  const b = await readJSON(req);
  const u = makeUser(b, b.role === 'infra' ? 'infra' : 'member');
  db.data.users.push(u);
  activity(user, `${user.name} added ${u.name} to the Vault`);
  sendJSON(res, 201, { user: auth.publicUser(u) });
}, 'infra');

route('PATCH', '/api/users/:id', async ({ req, res, params, user }) => {
  const u = db.data.users.find(x => x.id === params.id) || fail(404, 'No such member.');
  const b = await readJSON(req);
  if (b.role && b.role !== u.role) {
    if (u.role === 'infra' && db.data.users.filter(x => x.role === 'infra').length < 2) fail(400, 'Keep at least one infrastructure member.');
    u.role = b.role === 'infra' ? 'infra' : 'member';
  }
  if (typeof b.name === 'string' && b.name.trim()) u.name = b.name.trim().slice(0, 60);
  if (b.password) { auth.validatePassword(b.password); Object.assign(u, auth.hashPassword(b.password)); auth.endUserSessions(db, u.id); }
  db.save();
  activity(user, `${user.name} updated ${u.name}’s account`);
  sendJSON(res, 200, { user: auth.publicUser(u) });
}, 'infra');

route('DELETE', '/api/users/:id', ({ res, params, user }) => {
  const u = db.data.users.find(x => x.id === params.id) || fail(404, 'No such member.');
  if (u.id === user.id) fail(400, 'You can’t remove yourself.');
  if (u.role === 'infra' && db.data.users.filter(x => x.role === 'infra').length < 2) fail(400, 'Keep at least one infrastructure member.');
  db.data.users = db.data.users.filter(x => x !== u);
  auth.endUserSessions(db, u.id);
  activity(user, `${user.name} removed ${u.name} from the Vault`);
  sendJSON(res, 200, { ok: true });
}, 'infra');

// ----- library -----
route('GET', '/api/items', ({ res, user }) => sendJSON(res, 200, { items: items().map(itemOut), folders: folders(), mine: { ...features.personalOut(user), ...team.mineOut(user) } }));
route('GET', '/api/items/:id', ({ res, params }) => sendJSON(res, 200, { item: itemOut(needItem(params.id)) }));

// ----- folders -----
route('POST', '/api/folders', async ({ req, res, user }) => {
  const b = await readJSON(req);
  const parentId = folderTarget(b.parentId);
  const name = folderName(b.name);
  const day = b.day == null || b.day === '' ? null : String(b.day);
  if (day && !isISODate(day)) fail(400, 'Use a real date.');
  if (dayOf(getFolder(parentId))) fail(400, 'A session folder can’t hold other folders.');
  checkFreeName(name, parentId, null, day);
  if (folders().length >= 5000) fail(400, 'The Vault has too many folders. Remove some first.');
  const folder = { id: newId(), name, parentId, ...(day ? { day } : {}), createdBy: user.id, createdAt: Date.now() };
  folders().push(folder);
  activity(user, `${user.name} made the folder “${name}” in ${day ? `the ${day} session in ` : ''}${folderLabel(parentId)}`);
  sendJSON(res, 201, { folder, folders: folders() });
});

route('PATCH', '/api/folders/:id', async ({ req, res, params, user }) => {
  const folder = needFolder(params.id);
  const b = await readJSON(req);
  if ('name' in b) {
    const name = folderName(b.name);
    if (name !== folder.name) {
      checkFreeName(name, folder.parentId, folder);
      activity(user, `${user.name} renamed the folder “${folder.name}” to “${name}”`);
      folder.name = name;
    }
  }
  db.save();
  sendJSON(res, 200, { folder, folders: folders() });
});

// Deleting a folder never deletes recordings: what was inside moves up one level.
route('DELETE', '/api/folders/:id', ({ res, params, user }) => {
  const folder = needFolder(params.id);
  const up = folder.parentId;
  db.data.folders = folders().filter(f => f !== folder);
  for (const f of folders()) if (f.parentId === folder.id) { f.name = freeName(f.name, up, f); f.parentId = up; }
  let moved = 0;
  for (const i of items()) if (i.folderId === folder.id) { i.folderId = up; moved++; }
  activity(user, `${user.name} removed the folder “${folder.name}”${moved ? ` (its ${moved} recording${moved === 1 ? '' : 's'} moved to ${folderLabel(up)})` : ''}`);
  sendJSON(res, 200, { parentId: up, folders: folders() });
});

// Moves recordings and folders into a folder (to: null is the top of the Library).
route('POST', '/api/library/move', async ({ req, res, user }) => {
  const b = await readJSON(req);
  const to = folderTarget(b.to);
  const list = v => (Array.isArray(v) ? [...new Set(v.map(String))].slice(0, 20000) : []);
  const its = list(b.items).map(getItem).filter(Boolean);
  const fos = list(b.folders).map(getFolder).filter(Boolean);
  for (const f of fos) if (to && isWithin(to, f.id)) fail(400, `“${f.name}” can’t go inside itself.`);
  const target = getFolder(to);
  if (target?.day) {
    if (fos.length) fail(400, 'A session folder can’t hold other folders.');
    const wrong = its.find(i => i.recordedOn !== target.day);
    if (wrong) fail(400, `“${target.name}” only holds recordings from its own session. “${wrong.title}” is from another day.`);
  }
  const now = Date.now();
  for (const f of fos) if (f.parentId !== to) { f.name = freeName(f.name, to, f); f.parentId = to; }
  for (const i of its) if (i.folderId !== to) { i.folderId = to; i.updatedAt = now; }
  const what = [its.length && `${its.length} recording${its.length === 1 ? '' : 's'}`, fos.length && `${fos.length} folder${fos.length === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
  if (what) activity(user, `${user.name} moved ${what} to ${folderLabel(to)}`);
  else db.save();
  sendJSON(res, 200, { items: its.length, folders: fos.length });
});

route('POST', '/api/upload/check', async ({ req, res }) => {
  const b = await readJSON(req);
  const files = Array.isArray(b.files) ? b.files.slice(0, 5000) : [];
  const have = new Map(items().map(i => [`${i.files.original.name.toLowerCase()}|${i.files.original.size}`, i.id]));
  sendJSON(res, 200, { matches: files.map(f => have.get(`${path.basename(String(f.name || '')).toLowerCase()}|${Number(f.size)}`) || null) });
});

// Counted so a self-update never restarts the Vault in the middle of an upload.
route('PUT', '/api/upload', async ctx => {
  activeUploads++;
  try { await receiveUpload(ctx); } finally { activeUploads--; }
});

async function receiveUpload({ req, res, user }) {
  const h = req.headers;
  const name = path.basename(decodeHeader(h['x-file-name']).replace(/\\/g, '/'));
  const fromPath = decodeHeader(h['x-file-path']) || name;
  const kind = kindFor(name);
  if (!name || !kind) fail(415, 'Only audio and video files can go in the Vault.');
  const size = Number(h['content-length']);
  if (!Number.isFinite(size) || size <= 0) fail(411, 'The file size is missing.');
  try {
    const s = await fsp.statfs(LIB);
    if (size > s.bavail * s.bsize - 2e9) fail(507, 'The studio PC is almost out of space. Free some up and try again.');
  } catch (e) { if (e instanceof HttpError) throw e; }

  const id = newId();
  const tmp = path.join(P.incoming, `${id}.part`);
  // Canceled in the browser: stop as soon as the connection closes, even after the last byte arrived.
  let gone = false;
  res.on('close', () => { if (!res.writableFinished) gone = true; });
  try {
    await pipeline(req, fs.createWriteStream(tmp));
  } catch {
    await fsp.rm(tmp, { force: true });
    return; // the uploader went away
  }
  const got = (await fsp.stat(tmp)).size;
  if (gone || req.socket.destroyed) { await fsp.rm(tmp, { force: true }); return; }
  if (got !== size) { await fsp.rm(tmp, { force: true }); fail(400, 'The upload was cut off. Try again.'); }
  const guessed = guessDate(fromPath);
  const lm = Number(h['x-last-modified']);
  const recordedOn = guessed || localDate(lm > 0 ? lm : Date.now());
  const folderId = homeFor(decodeHeader(h['x-folder-id']), recordedOn);
  const dest = await uniquePath(dateFolder(LIB, recordedOn), safeName(name));
  await moveFile(tmp, dest);
  const item = newItem({ id, kind, name, dest, size, recordedOn, dateFrom: guessed ? 'name' : 'file', user, title: titleFromName(name), folderId });
  items().push(item);
  db.save();
  activity(user, `${user.name} added “${item.title}”`, id);
  jobs.enqueue('process', id);
  sendJSON(res, 201, { item: itemOut(item) });
}

async function relocate(item, ymd) {
  const from = absPath(LIB, item.files.original.path);
  const to = await uniquePath(dateFolder(LIB, ymd), path.basename(from));
  try {
    await moveFile(from, to);
    item.files.original.path = relPath(LIB, to);
  } catch { /* file in use: the date still changes, the file stays where it is */ }
}

function applyFan(item, f, user) {
  const prev = { ...item.fan };
  if ('access' in f) item.fan.access = ACCESS.includes(f.access) ? f.access : item.fan.access;
  if ('price' in f) {
    const n = Number(f.price);
    item.fan.price = f.price === null || f.price === '' || !Number.isFinite(n) ? null : Math.round(Math.min(1000, Math.max(0.5, n)) * 100) / 100;
  }
  if ('previewSec' in f) item.fan.previewSec = Math.round(Math.min(1800, Math.max(0, Number(f.previewSec) || 0)));
  if ('featured' in f) item.fan.featured = !!f.featured;
  if (item.fan.access === 'off') item.fan.featured = false;
  if (item.fan.featured) for (const o of items()) if (o !== item) o.fan.featured = false;

  if (prev.access === 'off' && item.fan.access !== 'off') {
    item.fan.publishedAt = Date.now();
    activity(user, `${user.name} put “${item.title}” on the fan app (${ACCESS_LABEL[item.fan.access]})`, item.id);
  } else if (prev.access !== 'off' && item.fan.access === 'off') {
    item.fan.publishedAt = null;
    activity(user, `${user.name} took “${item.title}” off the fan app`, item.id);
  } else if (prev.access !== item.fan.access) {
    activity(user, `${user.name} changed “${item.title}” to ${ACCESS_LABEL[item.fan.access]} on the fan app`, item.id);
  }
  const wantsPreview = ['members', 'sale'].includes(item.fan.access) && item.fan.previewSec > 0;
  if (wantsPreview ? (prev.access !== item.fan.access || prev.previewSec !== item.fan.previewSec || !item.files.preview) : !!item.files.preview) {
    jobs.enqueue('preview', item.id);
  }
}

route('PATCH', '/api/items/:id', async ({ req, res, params, user }) => {
  const item = needItem(params.id);
  const b = await readJSON(req);
  if ('title' in b) {
    const t = String(b.title || '').trim().slice(0, 200);
    if (!t) fail(400, 'Give it a title.');
    item.title = t;
  }
  if ('category' in b && CATEGORIES.includes(b.category)) item.category = b.category;
  if ('notes' in b) {
    const notes = String(b.notes ?? '').slice(0, 5000);
    if (notes !== item.notes) { item.notes = notes; team.notesChanged(item, user); }
  }
  if ('tags' in b) item.tags = cleanTags(b.tags);
  if ('duration' in b && !item.duration && Number(b.duration) > 0 && Number.isFinite(Number(b.duration))) item.duration = Math.round(Number(b.duration) * 10) / 10;
  if ('recordedOn' in b && b.recordedOn !== item.recordedOn) {
    if (!isISODate(b.recordedOn)) fail(400, 'Use a real date.');
    if (!jobs.isBusy(item.id)) await relocate(item, b.recordedOn);
    item.recordedOn = b.recordedOn;
    item.dateFrom = 'manual';
    // A new date takes it out of its old session's folder.
    item.folderId = homeFor(item.folderId, item.recordedOn);
  }
  if ('folderId' in b) {
    const to = folderTarget(b.folderId);
    if (dayOf(getFolder(to)) && getFolder(to).day !== item.recordedOn) fail(400, `“${getFolder(to).name}” only holds recordings from its own session.`);
    if (to !== item.folderId) { item.folderId = to; activity(user, `${user.name} moved “${item.title}” to ${folderLabel(to)}`, item.id); }
  }
  if (b.fan && typeof b.fan === 'object') applyFan(item, b.fan, user);
  item.updatedAt = Date.now();
  db.save();
  sendJSON(res, 200, { item: itemOut(item) });
});

route('DELETE', '/api/items/:id', async ({ res, params, user }) => {
  const item = needItem(params.id);
  if (jobs.isBusy(item.id)) fail(409, 'This is still being processed. Try again in a minute.');
  const dir = path.join(P.trash, `${localDate()} ${item.id}`);
  await fsp.mkdir(dir, { recursive: true });
  try {
    await moveFile(absPath(LIB, item.files.original.path), path.join(dir, safeName(item.files.original.name)));
  } catch (e) {
    if (e.code !== 'ENOENT') fail(409, 'The studio PC is still using this file. Stop playback and try again.');
  }
  await fsp.writeFile(path.join(dir, 'item.json'), JSON.stringify(item, null, 2));
  await fsp.rm(path.join(P.derived, item.id), { recursive: true, force: true });
  db.data.items = items().filter(i => i !== item);
  db.data.posts = db.data.posts.filter(p => p.itemId !== item.id);
  for (const i of items()) if (i.parentId === item.id) i.parentId = null;
  features.forgetItem(item.id);
  team.forgetItem(item.id);
  songs.forgetItem(item.id);
  news.forgetItem(item.id);
  db.save();
  activity(user, `${user.name} moved “${item.title}” to the trash`);
  sendJSON(res, 200, { ok: true });
});

route('POST', '/api/items/:id/moments', async ({ req, res, params, user }) => {
  const item = needItem(params.id);
  const b = await readJSON(req);
  const t = Number(b.t);
  const text = String(b.text || '').trim().slice(0, 300);
  if (!Number.isFinite(t) || t < 0) fail(400, 'Pick a time in the recording.');
  if (!text) fail(400, 'Write what happens at that moment.');
  const m = { id: newId(6), t: Math.round(t * 10) / 10, text, by: user.id, at: Date.now() };
  item.moments.push(m);
  item.moments.sort((a, z) => a.t - z.t);
  db.save();
  team.momentAdded(item, m, user);
  sendJSON(res, 201, { item: itemOut(item) });
});

route('DELETE', '/api/items/:id/moments/:mid', ({ res, params }) => {
  const item = needItem(params.id);
  item.moments = item.moments.filter(m => m.id !== params.mid);
  db.save();
  sendJSON(res, 200, { item: itemOut(item) });
});

route('POST', '/api/items/:id/clip', async ({ req, res, params, user }) => {
  const parent = needItem(params.id);
  if (parent.status !== 'ready') fail(409, 'Wait until this recording has finished processing.');
  const b = await readJSON(req);
  const start = Number(b.start), end = Number(b.end);
  if (!(start >= 0) || !(end > start)) fail(400, 'The end has to come after the start.');
  if (parent.duration && start >= parent.duration) fail(400, 'The start is past the end of the recording.');
  const stop = parent.duration ? Math.min(end, parent.duration) : end;
  const vertical = !!b.vertical && parent.kind === 'video';
  const srcExt = extOf(parent.files.original.path);
  const wavCut = (srcExt === '.wav' || srcExt === '.wave') && parent.kind === 'audio';
  if (!wavCut && !jobs.tools.ffmpeg) fail(400, 'Cutting this kind of file needs ffmpeg on the studio PC. See Settings.');
  const outExt = wavCut ? '.wav' : parent.kind === 'video' ? '.mp4' : '.m4a';
  const stem = path.basename(parent.files.original.name, path.extname(parent.files.original.name));
  const fileName = safeName(`${stem} clip ${clockStamp(start)}-${clockStamp(stop)}${vertical ? ' vertical' : ''}${outExt}`);
  const dest = await uniquePath(dateFolder(LIB, parent.recordedOn), fileName);
  fs.closeSync(fs.openSync(dest, 'wx')); // reserve the name
  const title = String(b.title || '').trim().slice(0, 200) || `${parent.title} (clip at ${fmtClock(start)})`;
  const clip = newItem({
    id: newId(), kind: parent.kind, name: path.basename(dest), dest, size: 0, recordedOn: parent.recordedOn,
    dateFrom: parent.dateFrom, user, title, category: 'clip', parentId: parent.id, clip: { start, end: stop, vertical },
    folderId: getFolder(parent.folderId)?.id || null
  });
  clip.tags = [...parent.tags];
  items().push(clip);
  db.save();
  activity(user, `${user.name} cut a clip from “${parent.title}”`, clip.id);
  jobs.enqueue('clip', clip.id);
  sendJSON(res, 201, { item: itemOut(clip) });
});

route('POST', '/api/items/:id/reprocess', ({ res, params }) => {
  const item = needItem(params.id);
  if (item.category === 'clip' && item.clip && !item.files.original.size) jobs.enqueue('clip', item.id);
  else jobs.enqueue('process', item.id);
  sendJSON(res, 200, { item: itemOut(item) });
});

// Which file to play. "best" = hi-fi copy, or the original when the browser can play it.
// "saver" = the standard copy, for phones away from the studio.
function playRef(item, quality) {
  const f = item.files;
  const original = f.original.playable !== false ? f.original : null;
  return quality === 'saver'
    ? f.listen || f.hifi || original || f.original
    : f.hifi || original || f.listen || f.original;
}

route('GET', '/media/:id/:variant', async ({ req, res, params, url }) => {
  const item = needItem(params.id);
  const v = params.variant;
  const ref = v === 'play' ? playRef(item, url.searchParams.get('q')) : ['original', 'hifi', 'listen', 'poster', 'preview'].includes(v) ? item.files[v] : null;
  if (!ref) fail(404, 'That file doesn’t exist.');
  const file = absPath(LIB, ref.path);
  let downloadName = null;
  if (url.searchParams.has('download')) {
    downloadName = ref === item.files.original ? item.files.original.name : safeName(`${item.title}${extOf(file)}`);
  }
  await streamFile(req, res, file, { downloadName });
});

// The detailed waveform (see WAVE_POINTS in media.js). The address carries ?v=<waveAt>, so it can be kept.
route('GET', '/api/items/:id/wave', async ({ req, res, params }) => {
  const item = needItem(params.id);
  if (!(item.waveAt > 0)) fail(404, 'No detailed waveform yet.');
  await streamFile(req, res, path.join(P.derived, item.id, 'wave.bin'), { cache: 'private, max-age=31536000' });
});

// ----- publishing to other platforms -----
route('GET', '/api/posts', ({ res }) => sendJSON(res, 200, { posts: db.data.posts.map(postOut) }));

route('POST', '/api/posts', async ({ req, res, user }) => {
  const b = await readJSON(req);
  const item = needItem(b.itemId);
  if (!PLATFORMS.includes(b.platform)) fail(400, 'Pick a platform.');
  if (item.kind !== 'video') fail(400, 'These platforms need video. Share a video or clip from this session instead.');
  const existing = db.data.posts.find(p => p.itemId === item.id && p.platform === b.platform && p.status !== 'posted');
  if (existing) return sendJSON(res, 200, { post: postOut(existing) });
  const now = Date.now();
  const post = { id: newId(), itemId: item.id, platform: b.platform, caption: defaultCaption(item), status: 'draft', url: '', createdBy: user.id, createdAt: now, updatedAt: now, postedAt: null };
  db.data.posts.push(post);
  db.save();
  activity(user, `${user.name} started a ${PLATFORM_LABEL[post.platform]} post for “${item.title}”`, item.id);
  sendJSON(res, 201, { post: postOut(post) });
});

route('PATCH', '/api/posts/:id', async ({ req, res, params, user }) => {
  const post = db.data.posts.find(p => p.id === params.id) || fail(404, 'That post is gone.');
  const b = await readJSON(req);
  if ('caption' in b) post.caption = String(b.caption || '').slice(0, 5000);
  if ('url' in b) {
    const u = String(b.url || '').trim();
    if (u && !/^https:\/\/[^\s]+$/i.test(u)) fail(400, 'Paste the full link, starting with https://');
    post.url = u.slice(0, 500);
  }
  if ('status' in b && ['draft', 'ready', 'posted'].includes(b.status) && b.status !== post.status) {
    post.status = b.status;
    post.postedAt = b.status === 'posted' ? Date.now() : null;
    const item = getItem(post.itemId);
    if (b.status === 'posted') activity(user, `${user.name} posted “${item?.title}” to ${PLATFORM_LABEL[post.platform]}`, post.itemId);
  }
  post.updatedAt = Date.now();
  db.save();
  sendJSON(res, 200, { post: postOut(post) });
});

route('DELETE', '/api/posts/:id', ({ res, params }) => {
  db.data.posts = db.data.posts.filter(p => p.id !== params.id);
  db.save();
  sendJSON(res, 200, { ok: true });
});

// ----- fan app design -----
route('GET', '/api/theme', ({ res }) => sendJSON(res, 200, themeOut()));

route('PUT', '/api/theme/draft', async ({ req, res }) => {
  const b = await readJSON(req);
  db.data.theme.draft = sanitizeTheme(b.theme);
  db.save();
  sendJSON(res, 200, themeOut());
});

route('POST', '/api/theme/publish', ({ res, user }) => {
  const t = db.data.theme;
  t.live = structuredClone(t.draft);
  t.publishedAt = Date.now();
  t.publishedBy = user.id;
  db.save();
  activity(user, `${user.name} published a new fan app design`);
  sendJSON(res, 200, themeOut());
});

route('POST', '/api/theme/discard', ({ res }) => {
  db.data.theme.draft = structuredClone(db.data.theme.live);
  db.save();
  sendJSON(res, 200, themeOut());
});

route('PUT', '/api/brand/logo', async ({ req, res }) => {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim();
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[type];
  if (!ext) fail(415, 'Use a PNG, JPG, WebP or GIF image.');
  const size = Number(req.headers['content-length']);
  if (!(size > 0) || size > 5e6) fail(413, 'Keep the logo under 5 MB.');
  const name = `logo-${newId(6)}${ext}`;
  await pipeline(req, fs.createWriteStream(path.join(P.brand, name)));
  db.data.theme.draft.brand.logo = name;
  db.save();
  sendJSON(res, 200, themeOut());
});

// ----- system -----
route('GET', '/api/system', async ({ res }) => {
  let disk = {};
  try { const s = await fsp.statfs(LIB); disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { /* unknown */ }
  const used = items().reduce((n, i) => n + (i.files.original.size || 0), 0);
  sendJSON(res, 200, {
    version: VERSION,
    update: updater.state,
    tools: jobs.tools,
    jobs: jobs.status(),
    storage: { path: LIB, used, count: items().length, ...disk },
    settings: { fanSiteUrl: db.data.settings.fanSiteUrl || '' },
    network: { host: config.host, port: config.port, addresses: config.host === '127.0.0.1' ? [] : lanAddresses() }
  });
});

route('PATCH', '/api/system', async ({ req, res }) => {
  const b = await readJSON(req);
  if ('fanSiteUrl' in b) {
    const u = String(b.fanSiteUrl || '').trim().replace(/\/+$/, '');
    if (u && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u)) fail(400, 'Use a full address like https://lovesaiddemeter.com');
    db.data.settings.fanSiteUrl = u;
  }
  db.save();
  sendJSON(res, 200, { settings: { fanSiteUrl: db.data.settings.fanSiteUrl || '' } });
}, 'infra');

route('POST', '/api/system/update', async ({ res, user }) => {
  let behind;
  try { behind = await updater.checkNow(); } catch (e) { fail(502, e.message); }
  if (behind) activity(user, `${user.name} installed ${behind === 1 ? 'an update' : `${behind} updates`} to the Vault`);
  sendJSON(res, 200, { behind, update: updater.state });
}, 'infra');

route('POST', '/api/system/tools', async ({ res }) => {
  await jobs.detect();
  sendJSON(res, 200, { tools: jobs.tools });
}, 'infra');

route('GET', '/api/activity', ({ res, user }) => sendJSON(res, 200, {
  activity: db.data.activity.filter(a => team.visibleTo(a, user)).slice(0, 60).map(a => ({ ...a, byName: a.by ? userName(a.by) : null }))
}));

// ----- Home (stars and plays), Band pages, Discover (Jam of the Week, top picks): see features.js -----
const features = registerFeatures({ route, db, P, getItem, needItem, userName, activity });
// Songs the band is working on (stage, tempo, key, doc, photos, notes): see songs.js
const songs = registerSongs({ route, db, getItem, getPhoto: id => gallery.getPhoto(id), userName, activity });
// The band's photo gallery: see gallery.js
const gallery = registerGallery({ route, db, P, userName, activity, songs, tools: jobs.tools });
// Tasks, notes on recordings and notifications: see team.js
const team = registerTeam({ route, db, getItem, getSong: songs.getSong, userName, activity });
// The fan app's news feed: posts with photos and a recording, now or scheduled. See news.js
const news = registerNews({ route, db, P, getItem, fanVisible: features.fanVisible, userName, activity, addImageUser: features.addImageUser, cleanImages: features.cleanImages });
// Updates sent from a band member's PC (tools/send-update.mjs), for a studio PC that can't reach GitHub.
const remoteUpdate = registerRemoteUpdate({ route, db, root: ROOT, updater, activity, userName });

// ----- fan app (public) -----
// Only what the band has published is visible here. Band-only items never appear.
// A Jam of the Week marked "free for everyone this week" counts as free for those 7 days.
const fanAccess = i => (i.fan.access !== 'off' && features.freeWeekOf(i) ? 'free' : i.fan.access);
const fanItem = i => ({
  id: i.id, title: i.title, kind: i.kind, category: i.category, recordedOn: i.recordedOn, duration: i.duration,
  access: fanAccess(i), price: fanAccess(i) === 'sale' ? i.fan.price : null,
  previewSec: i.files.preview ? i.files.preview.sec : 0, featured: i.fan.featured, peaks: i.peaks, wave: i.waveAt > 0 ? i.waveAt : 0,
  poster: !!i.files.poster, publishedAt: i.fan.publishedAt,
  // Members get the hi-fi version; everyone else gets the standard one.
  quality: {
    standard: i.files.listen?.label || null,
    hifi: i.files.hifi?.label || (i.kind === 'audio' ? i.quality?.audio : i.quality?.video) || null
  }
});

route('GET', '/api/fan/theme', ({ res }) => sendJSON(res, 200, { theme: db.data.theme.live }), 'none');
route('GET', '/api/fan/feed', ({ res }) => sendJSON(res, 200, {
  items: items().filter(i => i.fan.access !== 'off' && i.status === 'ready')
    .sort((a, z) => z.recordedOn.localeCompare(a.recordedOn) || z.createdAt - a.createdAt).map(fanItem)
}), 'none');

route('GET', '/fan-media/logo/:file', async ({ req, res, params }) => {
  if (!/^logo-[\w-]+\.(png|jpe?g|webp|gif)$/.test(params.file)) fail(404, 'Not found');
  await streamFile(req, res, path.join(P.brand, params.file), { cache: 'public, max-age=31536000, immutable' });
}, 'none');

route('GET', '/fan-media/:id/poster', async ({ req, res, params }) => {
  const i = getItem(params.id);
  if (!i || i.fan.access === 'off' || !i.files.poster) fail(404, 'Not found');
  await streamFile(req, res, absPath(LIB, i.files.poster.path), { cache: 'public, max-age=300' });
}, 'none');

route('GET', '/fan-media/:id/wave', async ({ req, res, params }) => {
  const i = getItem(params.id);
  if (!i || i.fan.access === 'off' || i.status !== 'ready' || !(i.waveAt > 0)) fail(404, 'Not found');
  await streamFile(req, res, path.join(P.derived, i.id, 'wave.bin'), { cache: 'public, max-age=86400' });
}, 'none');

route('GET', '/fan-media/:id', async ({ req, res, params }) => {
  const i = getItem(params.id);
  if (!i || i.fan.access === 'off' || i.status !== 'ready') fail(404, 'Not found');
  // Fans who aren't members hear the standard copy of free items and the preview of members-only ones.
  // Members (once sign-in and payments are built) get playRef(i, 'best'): the hi-fi copy.
  const ref = fanAccess(i) === 'free' ? playRef(i, 'saver') : i.files.preview;
  if (!ref) fail(403, 'The full version is for members.');
  await streamFile(req, res, absPath(LIB, ref.path), { cache: 'public, max-age=300' });
}, 'none');

// ---------- static files ----------
async function serveStatic(req, res, url) {
  let base = PUBLIC_DIR;
  let rel = url.pathname;
  if (rel === '/fan') { res.writeHead(301, { Location: '/fan/' }); return res.end(); }
  if (rel.startsWith('/fan/')) { base = FAN_DIR; rel = rel.slice(4); }
  if (rel.endsWith('/')) rel += 'index.html';
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { fail(400, 'Bad address'); }
  const file = path.resolve(base, '.' + path.posix.normalize(decoded));
  if (!file.startsWith(base + path.sep)) fail(404, 'Not found');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail(404, 'Not found');
  await streamFile(req, res, file, { cache: 'no-cache' });
}

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:", "media-src 'self' blob:",
  "connect-src 'self'", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'"
].join('; ');

async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', CSP);
  const url = new URL(req.url, 'http://vault.local');
  try {
    for (const r of routes) {
      if (r.method !== req.method && !(r.method === 'GET' && req.method === 'HEAD')) continue;
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      const params = {};
      for (const [k, v] of Object.entries(m.groups || {})) {
        try { params[k] = decodeURIComponent(v); } catch { fail(400, 'Bad address'); }
      }
      const user = auth.sessionUser(db, req);
      if (r.access !== 'none' && !user) fail(401, 'Please sign in.');
      if (r.access === 'infra' && user.role !== 'infra') fail(403, 'Only infrastructure members can do this.');
      if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-vault'] !== '1') fail(403, 'This request is missing its Vault header.');
      return await r.handler({ req, res, url, params, user });
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/') || url.pathname.startsWith('/fan-media/')) fail(404, 'Not found');
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Not allowed');
    await serveStatic(req, res, url);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.destroy();
    // Drain any upload body we are refusing, so the browser sees the message.
    if (!req.complete) req.resume();
    sendJSON(res, status, { error: status === 500 ? 'Something went wrong on the studio PC. Check the Vault window for details.' : e.message });
  }
}

const server = http.createServer(handle);
server.requestTimeout = 0; // big uploads can take a long time
server.headersTimeout = 60_000;
server.keepAliveTimeout = 5_000;
server.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Is the Vault already running?` : e.message);
  process.exit(1);
});
server.listen(config.port, config.host, async () => {
  await jobs.start();
  await updater.start();
  remoteUpdate.start();
  const lines = [
    '',
    '  Love Said Demeter Vault is running.',
    `  On this PC:     http://localhost:${config.port}`
  ];
  if (config.host === '127.0.0.1') lines.push('  Other devices:  not reachable yet (set "host" to "0.0.0.0" in config.json)');
  else for (const a of lanAddresses()) lines.push(`  ${a.tailscale ? 'Tailscale:     ' : 'Studio network:'} ${a.url}`);
  lines.push(`  Library folder: ${LIB}`);
  lines.push(`  ffmpeg:         ${jobs.tools.ffmpeg ? 'found' : 'not installed (WAV files still get waveforms)'}`);
  const u = updater.state;
  lines.push(`  Version:        ${u.current ? `${u.current.commit} (${u.current.date.slice(0, 10)})` : VERSION}`);
  lines.push(`  Updates:        ${!u.isClone ? (u.source === 'download' ? 'by download (install-vault.cmd from a newer zip), or sent from another PC' : 'off (not installed from GitHub), or sent from another PC')
    : !u.enabled ? 'off (autoUpdate is false in config.json)'
    : u.canRestart ? `checks GitHub every night at ${u.hour}:00 and installs on its own`
    : `checks every night at ${u.hour}:00, but installs only when started with start-vault.cmd`}`);
  lines.push('  Press Ctrl+C to stop.', '');
  console.log(lines.join('\n'));
});

function shutdown(code = 0) {
  updater.stop();
  try { db.flush(); } finally { process.exit(typeof code === 'number' ? code : 0); }
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
