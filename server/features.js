// Three things built on top of the library:
// - each band member's own stars and play counts (their Home screen in the Vault);
// - the fan app's Band pages (draft and live, with photos);
// - the fan app's Discover tab: Jam of the Week and each member's top picks.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { sendJSON, readJSON, fail, newId, localDate, isISODate } from './util.js';
import { DEFAULT_BAND, SECTION_TYPES, sanitizeBand, isImageName, bandImages, visibleSections, line, text } from './band.js';
import { streamFile } from './media.js';
import * as auth from './auth.js';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

export function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekdayOf = ymd => new Date(ymd + 'T12:00:00Z').getUTCDay();
const shortDate = ymd => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function registerFeatures({ route, db, P, getItem, needItem, userName, activity }) {
  const d = db.data;
  d.personal ||= {};
  if (!d.band) d.band = { draft: structuredClone(DEFAULT_BAND), live: structuredClone(DEFAULT_BAND), publishedAt: null, publishedBy: null };
  d.band.draft = sanitizeBand(d.band.draft);
  d.band.live = sanitizeBand(d.band.live);
  d.discover ||= {};
  d.discover.day = Number.isInteger(d.discover.day) ? d.discover.day : 5; // Friday
  d.discover.jotw = Array.isArray(d.discover.jotw) ? d.discover.jotw : [];
  d.discover.picks ||= {};
  for (const p of Object.values(d.personal)) { p.stars ||= []; p.plays ||= {}; }

  // Fans can find it: on the fan app and finished processing.
  const fanVisible = id => { const i = getItem(id); return !!i && i.fan.access !== 'off' && i.status === 'ready'; };

  // A recording that leaves the Vault leaves stars, plays, Jam of the Week and picks too.
  function forgetItem(id) {
    for (const p of Object.values(d.personal)) { p.stars = p.stars.filter(x => x !== id); delete p.plays[id]; }
    d.discover.jotw = d.discover.jotw.filter(e => e.itemId !== id);
    for (const p of Object.values(d.discover.picks)) p.list = p.list.filter(x => x.itemId !== id);
    for (const b of [d.band.draft, d.band.live]) for (const s of b.sections) if (s.itemId === id) s.itemId = '';
  }
  const known = new Set([
    ...Object.values(d.personal).flatMap(p => [...p.stars, ...Object.keys(p.plays)]),
    ...d.discover.jotw.map(e => e.itemId),
    ...Object.values(d.discover.picks).flatMap(p => (p.list || []).map(x => x.itemId))
  ]);
  for (const id of known) if (!getItem(id)) forgetItem(id);

  // ---------- each member's stars and plays ----------
  const mine = user => (d.personal[user.id] ||= { stars: [], plays: {} });
  const personalOut = user => ({ stars: d.personal[user.id]?.stars || [], plays: d.personal[user.id]?.plays || {} });

  route('PUT', '/api/me/stars/:id', async ({ req, res, params, user }) => {
    const item = needItem(params.id);
    const b = await readJSON(req);
    const p = mine(user);
    p.stars = p.stars.filter(id => id !== item.id);
    if (b.on !== false) p.stars.unshift(item.id); // newest star first
    db.save();
    sendJSON(res, 200, { stars: p.stars });
  });

  // The Vault counts a play after about 30 seconds of listening.
  route('POST', '/api/me/plays/:id', ({ res, params, user }) => {
    const item = needItem(params.id);
    const p = mine(user);
    p.plays[item.id] = { n: (p.plays[item.id]?.n || 0) + 1, last: Date.now() };
    db.save();
    sendJSON(res, 200, { play: p.plays[item.id] });
  });

  // ---------- Band pages ----------
  const band = d.band;
  const bandOut = () => ({
    draft: band.draft, live: band.live,
    changed: JSON.stringify(band.draft) !== JSON.stringify(band.live),
    publishedAt: band.publishedAt, publishedBy: band.publishedBy ? userName(band.publishedBy) : null,
    types: SECTION_TYPES
  });

  // Other parts of the Vault that use these photos (the news feed): `all()` is every photo they hold,
  // `live()` the ones fans can see now.
  const imageUsers = [];
  const addImageUser = u => imageUsers.push(u);

  // Photos nobody uses any more go after a day (a newer upload may not be in the draft yet).
  async function cleanImages() {
    const used = new Set([...bandImages(band.draft), ...bandImages(band.live), ...imageUsers.flatMap(u => [...u.all()])]);
    for (const f of await fsp.readdir(P.brand).catch(() => [])) {
      if (!isImageName(f) || used.has(f)) continue;
      const file = path.join(P.brand, f);
      const st = await fsp.stat(file).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 864e5) await fsp.rm(file, { force: true });
    }
  }

  route('GET', '/api/band', ({ res }) => sendJSON(res, 200, bandOut()));

  route('PUT', '/api/band/draft', async ({ req, res }) => {
    const b = await readJSON(req, 4_000_000);
    band.draft = sanitizeBand(b.band);
    db.save();
    sendJSON(res, 200, bandOut());
  });

  route('POST', '/api/band/publish', async ({ res, user }) => {
    band.live = structuredClone(band.draft);
    band.publishedAt = Date.now();
    band.publishedBy = user.id;
    activity(user, `${user.name} published the Band pages`);
    await cleanImages();
    sendJSON(res, 200, bandOut());
  });

  route('POST', '/api/band/discard', async ({ res }) => {
    band.draft = structuredClone(band.live);
    db.save();
    await cleanImages();
    sendJSON(res, 200, bandOut());
  });

  // A photo for the Band pages or a news post. The Vault shrinks big photos before sending them.
  route('PUT', '/api/band/image', async ({ req, res }) => {
    const ext = IMAGE_TYPES[String(req.headers['content-type'] || '').split(';')[0].trim()];
    if (!ext) fail(415, 'Use a JPG, PNG, WebP or GIF picture.');
    const size = Number(req.headers['content-length']);
    if (!(size > 0) || size > 12e6) fail(413, 'Keep pictures under 12 MB.');
    const name = `img-${newId(9)}${ext}`;
    const file = path.join(P.brand, name);
    try { await pipeline(req, fs.createWriteStream(file)); } catch { await fsp.rm(file, { force: true }); fail(400, 'The picture was cut off. Try again.'); }
    sendJSON(res, 201, { name });
  });

  // ---------- Discover: Jam of the Week and top picks ----------
  const disc = d.discover;
  const sortJotw = () => disc.jotw.sort((a, z) => a.start.localeCompare(z.start));
  sortJotw();
  // The first day of the week that holds `ymd`. A new Jam of the Week starts on disc.day.
  const weekStart = (ymd = localDate()) => addDays(ymd, -((weekdayOf(ymd) - disc.day + 7) % 7));
  // What fans see now: the newest Jam of the Week that has started and that fans can hear.
  // If a week has nothing picked, the last one stays up.
  function currentJotw(today = localDate()) {
    let cur = null;
    for (const e of disc.jotw) if (e.start <= today && fanVisible(e.itemId)) cur = e;
    return cur;
  }
  // "Free for everyone this week": the standard copy plays for all fans for 7 days from its start.
  function freeWeekOf(item) {
    const today = localDate();
    const e = currentJotw(today);
    return !!e && e.itemId === item.id && e.freeWeek && today < addDays(e.start, 7);
  }

  function editableWeek(start) {
    if (!isISODate(start) || weekdayOf(start) !== disc.day) fail(400, 'Pick one of the weeks in the list.');
    if (start < weekStart()) fail(400, 'That week is over. Pick this week or a later one.');
    if (start > addDays(weekStart(), 7 * 104)) fail(400, 'That’s more than two years away.');
  }
  const firstName = user => String(user.name || '').trim().split(/\s+/)[0] || 'Band member';

  function discoverOut(user) {
    sortJotw();
    const users = new Map(d.users.map(u => [u.id, u]));
    return {
      day: disc.day, today: localDate(), thisWeek: weekStart(),
      live: currentJotw()?.start || null,
      jotw: disc.jotw.map(e => ({ ...e, byName: userName(e.by) })),
      picks: Object.entries(disc.picks).filter(([uid]) => users.has(uid)).map(([uid, p]) => ({ userId: uid, name: p.name, list: p.list, updatedAt: p.updatedAt, you: uid === user.id })),
      myName: disc.picks[user.id]?.name || firstName(user)
    };
  }

  route('GET', '/api/discover', ({ res, user }) => sendJSON(res, 200, discoverOut(user)));

  route('PATCH', '/api/discover', async ({ req, res, user }) => {
    const b = await readJSON(req);
    if ('day' in b) {
      const day = Number(b.day);
      if (!Number.isInteger(day) || day < 0 || day > 6) fail(400, 'Pick a day of the week.');
      if (day !== disc.day) {
        // Weeks that haven't started move to the new day (later the same week). The one playing now stays.
        const today = localDate();
        for (const e of disc.jotw) if (e.start > today) e.start = addDays(e.start, (day - weekdayOf(e.start) + 7) % 7);
        disc.day = day;
        activity(user, `${user.name} moved the Jam of the Week to ${DAY_NAMES[day]}s`);
      }
    }
    db.save();
    sendJSON(res, 200, discoverOut(user));
  });

  // Sets the jam, the note or "free this week" for one week.
  route('PUT', '/api/discover/jotw/:start', async ({ req, res, params, user }) => {
    const start = params.start;
    editableWeek(start);
    const b = await readJSON(req);
    let e = disc.jotw.find(x => x.start === start);
    if ('itemId' in b) {
      const item = needItem(String(b.itemId || ''));
      if (!e) { e = { id: newId(6), start, itemId: item.id, note: '', freeWeek: false, by: user.id, at: Date.now() }; disc.jotw.push(e); }
      else if (e.itemId !== item.id) Object.assign(e, { itemId: item.id, note: '', by: user.id, at: Date.now() });
      activity(user, `${user.name} made “${item.title}” the Jam of the Week for ${shortDate(start)}`, item.id);
    }
    if (!e) fail(404, 'Pick a jam for that week first.');
    if ('note' in b) e.note = text(b.note, 600);
    if ('freeWeek' in b) e.freeWeek = !!b.freeWeek;
    db.save();
    sendJSON(res, 200, discoverOut(user));
  });

  route('DELETE', '/api/discover/jotw/:start', ({ res, params, user }) => {
    editableWeek(params.start);
    disc.jotw = disc.jotw.filter(e => e.start !== params.start);
    db.save();
    sendJSON(res, 200, discoverOut(user));
  });

  // Moves a week's jam to another week. If that week has one, they swap.
  route('POST', '/api/discover/jotw/move', async ({ req, res, user }) => {
    const b = await readJSON(req);
    const from = String(b.from || ''), to = String(b.to || '');
    editableWeek(from);
    editableWeek(to);
    const a = disc.jotw.find(e => e.start === from) || fail(404, 'That week has no jam to move.');
    const z = disc.jotw.find(e => e.start === to);
    a.start = to;
    if (z) z.start = from;
    db.save();
    sendJSON(res, 200, discoverOut(user));
  });

  // Puts a jam in the first empty week after this one.
  route('POST', '/api/discover/jotw/queue', async ({ req, res, user }) => {
    const b = await readJSON(req);
    const item = needItem(String(b.itemId || ''));
    const taken = new Set(disc.jotw.map(e => e.start));
    let start = addDays(weekStart(), 7);
    for (let n = 0; taken.has(start); n++) {
      if (n > 104) fail(400, 'The next two years are full.');
      start = addDays(start, 7);
    }
    disc.jotw.push({ id: newId(6), start, itemId: item.id, note: '', freeWeek: false, by: user.id, at: Date.now() });
    activity(user, `${user.name} made “${item.title}” the Jam of the Week for ${shortDate(start)}`, item.id);
    sendJSON(res, 200, { start, ...discoverOut(user) });
  });

  // Each member's own top picks: up to 10 recordings, each with a short note.
  route('PUT', '/api/discover/picks', async ({ req, res, user }) => {
    const b = await readJSON(req);
    const p = disc.picks[user.id] || { name: firstName(user), list: [], updatedAt: 0 };
    if ('name' in b) p.name = line(b.name, 40).trim() || firstName(user);
    if ('list' in b) {
      if (!Array.isArray(b.list)) fail(400, 'The picks could not be read.');
      const seen = new Set();
      p.list = b.list.filter(x => x && typeof x === 'object')
        .map(x => ({ itemId: String(x.itemId || ''), note: text(x.note, 300) }))
        .filter(x => getItem(x.itemId) && !seen.has(x.itemId) && seen.add(x.itemId))
        .slice(0, 10);
    }
    p.updatedAt = Date.now();
    disc.picks[user.id] = p;
    db.save();
    sendJSON(res, 200, discoverOut(user));
  });

  // ---------- what fans get ----------
  route('GET', '/api/fan/band', ({ req, res, url }) => {
    // The Vault's preview shows the draft, for band members only.
    const draft = url.searchParams.has('draft') && !!auth.sessionUser(db, req);
    sendJSON(res, 200, { sections: visibleSections(draft ? band.draft : band.live, fanVisible) });
  }, 'none');

  route('GET', '/fan-media/img/:file', async ({ req, res, params }) => {
    const f = params.file;
    if (!isImageName(f)) fail(404, 'Not found');
    const live = bandImages({ sections: visibleSections(band.live, fanVisible) }).has(f) || imageUsers.some(u => u.live().has(f));
    if (!live && !auth.sessionUser(db, req)) fail(404, 'Not found');
    await streamFile(req, res, path.join(P.brand, f), { cache: live ? 'public, max-age=86400' : 'private, max-age=0' });
  }, 'none');

  route('GET', '/api/fan/discover', ({ res }) => {
    sortJotw();
    const today = localDate();
    const started = disc.jotw.filter(e => e.start <= today && fanVisible(e.itemId));
    const now = started.at(-1) || null;
    const next = disc.jotw.find(e => e.start > today && fanVisible(e.itemId));
    const out = e => ({ start: e.start, note: e.note, itemId: e.itemId, free: e.freeWeek && today < addDays(e.start, 7) });
    const users = new Set(d.users.map(u => u.id));
    sendJSON(res, 200, {
      jotw: { now: now && out(now), next: next?.start || null, past: started.slice(0, -1).reverse().slice(0, 12).map(out) },
      picks: Object.entries(disc.picks).filter(([uid]) => users.has(uid))
        .map(([, p]) => ({ name: p.name, list: p.list.filter(x => fanVisible(x.itemId)) }))
        .filter(p => p.list.length)
        .sort((a, z) => a.name.localeCompare(z.name))
    });
  }, 'none');

  return { personalOut, forgetItem, freeWeekOf, fanVisible, addImageUser, cleanImages };
}
