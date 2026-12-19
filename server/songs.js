// Songs: the compositions the band is working on. Each one keeps its stage, tempo, key, time
// signature, a link to its doc, the recordings of it, its photos from the gallery, the band's notes
// on it, and (in team.js) its tasks.
//
// db.data.songs = [{ id, title, stage, bpm, key, meter, docUrl, itemIds: [recording ids],
//   photoIds: [gallery photo ids, the first is the cover], notes: [{ id, text, by, at, editedAt }],
//   createdBy, createdAt, updatedAt, updatedBy }]
// db.data.songsAt: when anything about songs last changed (the Songs screens reload when it moves).
import { sendJSON, readJSON, fail, newId } from './util.js';

export const STAGES = { idea: 'Idea', writing: 'Writing', arranging: 'Arranging', rehearsing: 'Rehearsing', ready: 'Ready', shelved: 'Shelved' };
const MAX_SONGS = 500;
const MAX_NOTES = 500;      // notes on one song
const MAX_ITEMS = 30;       // recordings linked to one song
const MAX_PHOTOS = 60;      // gallery photos on one song

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// A web address the band pasted: only http(s). "docs.google.com/..." without https:// is fine too.
function cleanUrl(v) {
  let s = String(v ?? '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || s.length > 2000) fail(400, 'That doesn’t look like a web address. Copy it from the address bar while the doc is open.');
  return u.href;
}

// getPhoto comes from gallery.js, which is set up after this.
export function registerSongs({ route, db, getItem, getPhoto, userName, activity }) {
  const d = db.data;
  d.songs ||= [];
  d.songsAt ||= 0;
  for (const s of d.songs) s.photoIds ||= [];

  const getSong = id => d.songs.find(s => s.id === id);
  const needSong = id => getSong(id) || fail(404, 'That song is gone. Someone may have removed it.');

  const songOut = s => ({
    ...s,
    itemIds: s.itemIds.filter(id => getItem(id)),
    photoIds: s.photoIds.filter(id => getPhoto(id)),
    notes: s.notes.map(n => ({ ...n, byName: userName(n.by) })),
    createdByName: userName(s.createdBy),
    updatedByName: s.updatedBy ? userName(s.updatedBy) : null
  });
  const listOut = () => ({ songs: d.songs.map(songOut), songsAt: d.songsAt, stages: STAGES });
  function changed(s, user) {
    const now = Date.now();
    if (s) { s.updatedAt = now; s.updatedBy = user.id; }
    d.songsAt = now;
    db.save();
  }

  function clean(b, base) {
    const s = { ...base };
    if ('title' in b) {
      s.title = line(b.title, 120);
      if (!s.title) fail(400, 'Give the song a name. A working title is fine.');
      if (d.songs.some(x => x.id !== s.id && x.title.toLowerCase() === s.title.toLowerCase())) fail(400, `There’s already a song called “${s.title}”.`);
    }
    if ('stage' in b) {
      if (!STAGES[b.stage]) fail(400, 'Pick a stage from the list.');
      s.stage = b.stage;
    }
    if ('bpm' in b) {
      if (b.bpm === null || b.bpm === '') s.bpm = null;
      else {
        const n = Number(b.bpm);
        if (!Number.isFinite(n) || n < 20 || n > 400) fail(400, 'BPM is a number from 20 to 400.');
        s.bpm = Math.round(n * 10) / 10;
      }
    }
    if ('key' in b) s.key = line(b.key, 40);
    if ('meter' in b) s.meter = line(b.meter, 40);
    if ('docUrl' in b) s.docUrl = cleanUrl(b.docUrl);
    if ('itemIds' in b) {
      if (!Array.isArray(b.itemIds)) fail(400, 'Pick recordings from the list.');
      const ids = [...new Set(b.itemIds.map(String))];
      if (ids.some(id => !getItem(id))) fail(400, 'One of those recordings isn’t in the Vault any more.');
      s.itemIds = ids.slice(0, MAX_ITEMS);
    }
    if ('photoIds' in b) {
      if (!Array.isArray(b.photoIds)) fail(400, 'Pick photos from the gallery.');
      const ids = [...new Set(b.photoIds.map(String))];
      if (ids.some(id => !getPhoto(id))) fail(400, 'One of those photos isn’t in the gallery any more.');
      if (ids.length > MAX_PHOTOS) fail(400, `A song keeps up to ${MAX_PHOTOS} photos.`);
      s.photoIds = ids;
    }
    return s;
  }

  route('GET', '/api/songs', ({ res }) => sendJSON(res, 200, listOut()));

  route('POST', '/api/songs', async ({ req, res, user }) => {
    const b = await readJSON(req);
    if (!('title' in b)) fail(400, 'Give the song a name. A working title is fine.');
    if (d.songs.length >= MAX_SONGS) fail(400, `The Vault keeps up to ${MAX_SONGS} songs. Remove some old ones first.`);
    const now = Date.now();
    const s = clean({ stage: 'idea', ...b }, { id: newId(8), title: '', stage: 'idea', bpm: null, key: '', meter: '', docUrl: '', itemIds: [], photoIds: [], notes: [], createdBy: user.id, createdAt: now, updatedAt: now, updatedBy: user.id });
    d.songs.push(s);
    changed(null, user);
    activity(user, `${user.name} started a new song: “${clip(s.title, 80)}”`, null, { songId: s.id });
    sendJSON(res, 201, { ...listOut(), song: songOut(s) });
  });

  route('PATCH', '/api/songs/:id', async ({ req, res, params, user }) => {
    const s = needSong(params.id);
    const b = await readJSON(req);
    const before = { ...s };
    Object.assign(s, clean(b, s));
    changed(s, user);
    const title = clip(s.title, 80);
    if (s.title !== before.title) activity(user, `${user.name} renamed the song “${clip(before.title, 60)}” to “${title}”`, null, { songId: s.id });
    if (s.stage !== before.stage) activity(user, s.stage === 'shelved' ? `${user.name} shelved the song “${title}”` : `${user.name} moved “${title}” to ${STAGES[s.stage]}`, null, { songId: s.id });
    if (s.docUrl && s.docUrl !== before.docUrl) activity(user, `${user.name} ${before.docUrl ? 'changed the doc for' : 'linked a doc to'} “${title}”`, null, { songId: s.id });
    sendJSON(res, 200, { ...listOut(), song: songOut(s) });
  });

  route('DELETE', '/api/songs/:id', ({ res, params, user }) => {
    const s = needSong(params.id);
    d.songs = d.songs.filter(x => x !== s);
    // Its tasks stay on the task list, without the song.
    let n = 0;
    for (const t of d.tasks || []) if (t.songId === s.id) { t.songId = null; n++; }
    if (n) d.tasksAt = Date.now();
    changed(null, user);
    activity(user, `${user.name} removed the song “${clip(s.title, 80)}”`);
    sendJSON(res, 200, listOut());
  });

  // ----- notes on a song -----
  const needNote = (s, id) => s.notes.find(n => n.id === id) || fail(404, 'That note is gone. Someone may have removed it.');
  const noteText = v => {
    const t = String(v ?? '').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, 4000);
    if (!t) fail(400, 'Write something first.');
    return t;
  };

  route('POST', '/api/songs/:id/notes', async ({ req, res, params, user }) => {
    const s = needSong(params.id);
    const b = await readJSON(req);
    if (s.notes.length >= MAX_NOTES) fail(400, `A song keeps up to ${MAX_NOTES} notes. Remove some old ones first.`);
    const n = { id: newId(6), text: noteText(b.text), by: user.id, at: Date.now(), editedAt: null };
    s.notes.unshift(n);
    changed(s, user);
    activity(user, `${user.name} wrote a note on “${clip(s.title, 60)}”: “${clip(n.text.replace(/\s+/g, ' '), 90)}”`, null, { songId: s.id, songNoteId: n.id });
    sendJSON(res, 201, { ...listOut(), note: n.id });
  });

  route('PATCH', '/api/songs/:id/notes/:nid', async ({ req, res, params, user }) => {
    const s = needSong(params.id);
    const n = needNote(s, params.nid);
    if (n.by !== user.id) fail(403, 'Only the person who wrote a note can change it. Add your own note instead.');
    const b = await readJSON(req);
    n.text = noteText(b.text);
    n.editedAt = Date.now();
    changed(s, user);
    sendJSON(res, 200, listOut());
  });

  route('DELETE', '/api/songs/:id/notes/:nid', ({ res, params, user }) => {
    const s = needSong(params.id);
    const n = needNote(s, params.nid);
    if (n.by !== user.id && user.role !== 'infra') fail(403, 'Only the person who wrote a note can remove it.');
    s.notes = s.notes.filter(x => x !== n);
    changed(s, user);
    sendJSON(res, 200, listOut());
  });

  // A recording was deleted: songs lose the link to it.
  function forgetItem(id) {
    let n = 0;
    for (const s of d.songs) if (s.itemIds.includes(id)) { s.itemIds = s.itemIds.filter(x => x !== id); n++; }
    if (n) d.songsAt = Date.now();
  }

  // ----- photos, for gallery.js -----
  // Photos uploaded from a song's page go on the song at once.
  function addPhotos(songId, ids, user) {
    const s = getSong(songId);
    if (!s) return;
    s.photoIds = [...new Set([...s.photoIds, ...ids])].slice(0, MAX_PHOTOS);
    changed(s, user);
  }
  // A photo is on exactly these songs. A song it joins gets it last, after the photos it has.
  function setPhotoSongs(photoId, songIds, user) {
    const want = new Set(songIds);
    const full = d.songs.find(s => want.has(s.id) && !s.photoIds.includes(photoId) && s.photoIds.length >= MAX_PHOTOS);
    if (full) fail(400, `“${clip(full.title, 60)}” already has ${MAX_PHOTOS} photos. Take some off first.`);
    let n = 0;
    for (const s of d.songs) {
      const has = s.photoIds.includes(photoId);
      if (has === want.has(s.id)) continue;
      s.photoIds = has ? s.photoIds.filter(x => x !== photoId) : [...s.photoIds, photoId];
      s.updatedAt = Date.now(); s.updatedBy = user.id;
      n++;
    }
    if (n) changed(null, user);
  }
  // A photo left the gallery.
  function forgetPhoto(id) {
    let n = 0;
    for (const s of d.songs) if (s.photoIds.includes(id)) { s.photoIds = s.photoIds.filter(x => x !== id); n++; }
    if (n) d.songsAt = Date.now();
  }

  return { getSong, forgetItem, addPhotos, setPhotoSongs, forgetPhoto };
}
