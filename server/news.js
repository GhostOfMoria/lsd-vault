// The fan app's news feed: short posts the band writes in the Vault (News feed screen), with photos and
// a recording, published now or at a set time. Fans see a post once its time has come; nothing runs at
// that moment, the fan API just starts including it.
//   db.data.news = [{ id, text, photos: [img names], itemId, state: 'draft' | 'live', at, by, createdAt, updatedAt, editedBy }]
//   state 'live' with `at` in the future is a scheduled post. Drafts have at: null.
// Photos are the same files as the Band pages' (features.js stores and cleans them).
import fs from 'node:fs';
import path from 'node:path';
import { sendJSON, readJSON, fail, newId } from './util.js';
import { isImageName } from './band.js';

const MAX_TEXT = 3000, MAX_PHOTOS = 10, MAX_POSTS = 1000;
const YEAR = 365 * 864e5;

export function registerNews({ route, db, P, getItem, fanVisible, userName, activity, addImageUser, cleanImages }) {
  const d = db.data;
  d.news = Array.isArray(d.news) ? d.news : [];
  const isLive = (p, now = Date.now()) => p.state === 'live' && p.at <= now;

  addImageUser({
    all: () => new Set(d.news.flatMap(p => p.photos)),
    live: () => new Set(d.news.filter(p => isLive(p)).flatMap(p => p.photos))
  });

  const out = p => ({ ...p, byName: userName(p.by), editedByName: p.editedBy ? userName(p.editedBy) : null });
  const all = () => ({ news: d.news.map(out), now: Date.now() });
  const find = id => d.news.find(p => p.id === id) || fail(404, 'That post is gone.');
  const snippet = p => {
    const t = p.text.replace(/\s+/g, ' ').trim();
    return t ? `: “${t.length > 60 ? t.slice(0, 57).trimEnd() + '…' : t}”` : '';
  };
  const whenText = at => new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  // Applies what the Vault sent. Unknown fields are ignored; what's missing stays as it was.
  function apply(p, b) {
    if ('text' in b) {
      p.text = String(b.text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);
    }
    if ('photos' in b) {
      if (!Array.isArray(b.photos)) fail(400, 'The photos could not be read.');
      p.photos = [...new Set(b.photos.filter(x => isImageName(x) && fs.existsSync(path.join(P.brand, x))))].slice(0, MAX_PHOTOS);
    }
    if ('itemId' in b) p.itemId = b.itemId ? (getItem(String(b.itemId)) || fail(404, 'That recording is no longer in the Vault.')).id : null;
    if ('state' in b) {
      if (!['draft', 'live'].includes(b.state)) fail(400, 'Save it as a draft, or post it.');
      p.state = b.state;
    }
    if (p.state === 'draft') p.at = null;
    else if ('at' in b || p.at == null) {
      // No time: now. A time already passed (a minute's grace for slow phones): refused.
      const at = b.at == null || b.at === '' ? Date.now() : Number(b.at);
      if (!Number.isFinite(at)) fail(400, 'Pick a date and time.');
      if (at < Date.now() - 60_000 && at !== p.at) fail(400, 'That time has already passed. Pick a later one, or post it now.');
      if (at > Date.now() + YEAR) fail(400, 'That’s more than a year away. Pick a sooner date.');
      p.at = Math.round(at);
    }
    if (!p.text && !p.photos.length && !p.itemId) fail(400, 'Write something, or add a photo or a recording.');
  }

  // One entry in Recent activity when a post goes up, is scheduled or comes down.
  function announce(user, p, before) {
    const was = before && before.state === 'live' ? before.at : null;
    if (p.state === 'live' && p.at !== was) {
      if (p.at <= Date.now() + 30_000) activity(user, `${user.name} posted to the fan app’s news feed${snippet(p)}`, null, { newsId: p.id });
      else activity(user, `${user.name} scheduled a news post for ${whenText(p.at)}${snippet(p)}`, null, { newsId: p.id });
    } else if (p.state === 'draft' && was != null) {
      activity(user, `${user.name} took a news post off the fan app${snippet(p)}`, null, { newsId: p.id });
    }
  }

  route('GET', '/api/news', ({ res }) => sendJSON(res, 200, all()));

  route('POST', '/api/news', async ({ req, res, user }) => {
    const b = await readJSON(req, 100_000);
    const now = Date.now();
    const p = { id: newId(8), text: '', photos: [], itemId: null, state: 'draft', at: null, by: user.id, createdAt: now, updatedAt: now, editedBy: null };
    apply(p, { state: 'draft', ...b });
    d.news.unshift(p);
    // Very old posts go once there are a lot of them (the newest MAX_POSTS stay).
    if (d.news.length > MAX_POSTS) d.news = d.news.sort((a, z) => z.createdAt - a.createdAt).slice(0, MAX_POSTS);
    db.save();
    announce(user, p, null);
    sendJSON(res, 201, { post: out(p), ...all() });
  });

  route('PATCH', '/api/news/:id', async ({ req, res, params, user }) => {
    const p = find(params.id);
    const b = await readJSON(req, 100_000);
    const before = { state: p.state, at: p.at };
    apply(p, b);
    p.updatedAt = Date.now();
    if (user.id !== p.by) p.editedBy = user.id;
    db.save();
    announce(user, p, before);
    cleanImages().catch(() => {});
    sendJSON(res, 200, { post: out(p), ...all() });
  });

  route('DELETE', '/api/news/:id', ({ res, params, user }) => {
    const p = find(params.id);
    d.news = d.news.filter(x => x !== p);
    db.save();
    if (isLive(p)) activity(user, `${user.name} removed a news post from the fan app${snippet(p)}`);
    cleanImages().catch(() => {});
    sendJSON(res, 200, all());
  });

  // What fans see: posts whose time has come, newest first. A recording shows only while it's on the fan app.
  route('GET', '/api/fan/news', ({ res }) => {
    const now = Date.now();
    const posts = d.news.filter(p => isLive(p, now)).sort((a, z) => z.at - a.at)
      .map(p => ({ id: p.id, text: p.text, photos: p.photos, at: p.at, itemId: p.itemId && fanVisible(p.itemId) ? p.itemId : null }))
      .filter(p => p.text || p.photos.length || p.itemId)
      .slice(0, 60);
    sendJSON(res, 200, { posts });
  }, 'none');

  // A recording that leaves the Vault leaves the posts too (the post stays).
  function forgetItem(id) { for (const p of d.news) if (p.itemId === id) p.itemId = null; }

  return { forgetItem };
}
