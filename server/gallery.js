// The band's photo gallery: band photos, gig shots, gear, flyers. Only band members see it.
//
// Each photo is a folder <library>/.vault/photos/<id>/:
//   original.<ext>  the file exactly as it was sent (never changed; may hold the camera's location)
//   view.jpg        up to 2048 pixels on the long side, for looking at
//   thumb.jpg       up to 640 pixels, for the grid and song pages
//   full.jpg        only for photos the studio PC converted (iPhone HEIC): the whole photo as a JPEG
// Usually the browser makes view.jpg and thumb.jpg. A photo it can't open (HEIC on Windows, say) is
// sent alone, and the studio PC makes all three JPEGs with ffmpeg (photo-convert.js).
//
// db.data.photos = [{ id, ext, name, size, w, h, jpg (true when full.jpg exists), caption, takenOn,
//   by, at, editedAt, editedBy }]
// db.data.photosAt: when anything about photos last changed (the Gallery reloads when it moves).
// Songs pick photos by id (song.photoIds in songs.js; the first one is the song's cover).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { sendJSON, readJSON, fail, newId, isISODate, localDate } from './util.js';
import { streamFile, moveFile } from './media.js';
import { convertPhoto, exifDate, ffmpegCanHeic } from './photo-convert.js';

const MAX_PHOTOS = 5000;
const MAX_ORIGINAL = 40e6;     // bytes
const MAX_COPY = 6e6;          // view.jpg or thumb.jpg
const MERGE_MS = 15 * 60e3;    // photos one person adds within 15 minutes make one notification
// The kinds of original the Vault keeps. view.jpg and thumb.jpg are always JPEG.
const ORIGINAL_TYPES = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'image/heic': '.heic', 'image/heif': '.heif', 'image/avif': '.avif'
};
const isJpeg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const caption = v => String(v ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 500);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function registerGallery({ route, db, P, userName, activity, songs, tools }) {
  const d = db.data;
  d.photos ||= [];
  d.photosAt ||= 0;
  const dir = path.join(P.vault, 'photos');
  fs.mkdirSync(dir, { recursive: true });

  const getPhoto = id => d.photos.find(p => p.id === id);
  const needPhoto = id => getPhoto(id) || fail(404, 'That photo is gone. Someone may have removed it.');
  const photoOut = p => ({ ...p, byName: userName(p.by), editedByName: p.editedBy ? userName(p.editedBy) : null });
  const listOut = () => ({ photos: d.photos.map(photoOut), photosAt: d.photosAt });
  const touch = () => { d.photosAt = Date.now(); db.save(); };

  route('GET', '/api/photos', ({ res }) => sendJSON(res, 200, listOut()));

  // One photo per request. The body is the original, then view.jpg, then thumb.jpg, back to back.
  // The X-Photo header (JSON, URL-encoded) says how long each part is, plus the photo's details.
  // With `convert: true` the body is just the original, and the studio PC makes the JPEGs.
  route('POST', '/api/photos', async ({ req, res, user }) => {
    if (d.photos.length >= MAX_PHOTOS) fail(400, `The gallery keeps up to ${MAX_PHOTOS} photos. Remove some old ones first.`);
    let meta;
    try { meta = JSON.parse(decodeURIComponent(String(req.headers['x-photo'] || ''))); } catch { meta = null; }
    if (!meta || typeof meta !== 'object') fail(400, 'The photo’s details are missing. Reload the page and try again.');
    const ext = ORIGINAL_TYPES[String(meta.type || '').toLowerCase()];
    if (!ext) fail(415, 'Use a JPG, PNG, WebP, GIF or HEIC photo.');
    const convert = meta.convert === true;
    const parts = Array.isArray(meta.parts) ? meta.parts.map(Number) : [];
    if (parts.length !== (convert ? 1 : 3) || parts.some(n => !Number.isInteger(n) || n <= 0)) fail(400, 'The photo’s details are missing. Reload the page and try again.');
    if (parts[0] > MAX_ORIGINAL) fail(413, 'Keep photos under 40 MB.');
    if (!convert && (parts[1] > MAX_COPY || parts[2] > MAX_COPY)) fail(413, 'That photo is too big to prepare. Try a smaller one.');
    if (convert) {
      if (!tools.ffmpeg) fail(422, 'The studio PC needs ffmpeg to turn iPhone photos into JPEGs. Run the Vault installer on the studio PC again to add it.');
      if (!ffmpegCanHeic(tools.ffmpeg.version)) fail(422, 'The studio PC’s ffmpeg is too old to open iPhone photos. Run the Vault installer on the studio PC again to update it.');
    }
    const total = parts.reduce((a, n) => a + n, 0);
    if (Number(req.headers['content-length']) !== total) fail(400, 'The photo was cut off. Try again.');
    let w = Number(meta.w), h = Number(meta.h);
    if (!convert && ![w, h].every(n => Number.isInteger(n) && n > 0 && n <= 100000)) fail(400, 'The photo’s size couldn’t be read. Try another photo.');
    const song = meta.songId ? (songs.getSong(String(meta.songId)) || fail(400, 'That song isn’t in the Vault any more.')) : null;

    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > total) fail(413, 'The photo is bigger than it said. Try again.');
      chunks.push(c);
    }
    if (size !== total) fail(400, 'The photo was cut off. Try again.');
    const body = Buffer.concat(chunks, total);
    const orig = body.subarray(0, parts[0]);
    const view = convert ? null : body.subarray(parts[0], parts[0] + parts[1]);
    const thumb = convert ? null : body.subarray(parts[0] + parts[1]);
    if (!convert && (!isJpeg(view) || !isJpeg(thumb))) fail(400, 'The photo couldn’t be prepared. Try again.');

    const id = newId(9);
    const folder = path.join(dir, id);
    const src = path.join(folder, 'original' + ext);
    try {
      await fsp.mkdir(folder, { recursive: true });
      await fsp.writeFile(src, orig);
      if (!convert) {
        await fsp.writeFile(path.join(folder, 'view.jpg'), view);
        await fsp.writeFile(path.join(folder, 'thumb.jpg'), thumb);
      }
    } catch {
      await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
      fail(500, 'The studio PC couldn’t save the photo. Is its drive full?');
    }
    if (convert) {
      try { ({ w, h } = await convertPhoto(tools.ffmpeg.cmd, src, folder, orig)); }
      catch (e) {
        console.log(`[gallery] Couldn't convert ${line(meta.name, 80) || 'a photo'}: ${e.message}`.replace(/[^\x20-\x7e]/g, '?'));
        await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
        fail(422, `“${line(meta.name, 80) || 'That photo'}” couldn’t be turned into a JPEG. It may be damaged, or not really a photo.`);
      }
    }
    const now = Date.now();
    const p = {
      id, ext, name: line(meta.name, 200), size: orig.length, w, h, ...(convert ? { jpg: true } : {}), caption: caption(meta.caption),
      // The camera's own date, when the studio PC can read it (the browser reads it from JPEGs).
      takenOn: (convert && exifDate(orig)) || (isISODate(meta.takenOn) ? meta.takenOn : null), by: user.id, at: now, editedAt: null, editedBy: null
    };
    d.photos.push(p);
    if (song) songs.addPhotos(song.id, [id], user);
    touch();
    noteAdded(user, p, song);
    sendJSON(res, 201, { ...listOut(), photo: photoOut(p) });
  });

  // "Maya added 6 photos to the gallery": photos one person adds close together make one entry.
  function noteAdded(user, p, song) {
    const now = Date.now();
    const i = d.activity.findIndex(a => a.photos && a.by === user.id && (a.songId || null) === (song?.id || null) && now - a.at < MERGE_MS);
    const a = i >= 0 ? d.activity.splice(i, 1)[0] : null;
    const ids = [...(a?.photos || []), p.id].slice(-50);
    const what = plural(ids.length, 'photo').replace(/^1 photo$/, 'a photo');
    const text = song ? `${user.name} added ${what} to “${clip(song.title, 60)}”` : `${user.name} added ${what} to the gallery`;
    if (a) {
      Object.assign(a, { text, at: now, photos: ids });
      d.activity.unshift(a);
      db.save();
    } else activity(user, text, null, { photos: ids, photoId: p.id, ...(song ? { songId: song.id } : {}) });
  }

  // The caption and the day it was taken. Anyone in the band can change them.
  route('PATCH', '/api/photos/:id', async ({ req, res, params, user }) => {
    const p = needPhoto(params.id);
    const b = await readJSON(req);
    if ('caption' in b) p.caption = caption(b.caption);
    if ('takenOn' in b) {
      if (b.takenOn !== null && b.takenOn !== '' && !isISODate(b.takenOn)) fail(400, 'Pick a date from the calendar.');
      p.takenOn = b.takenOn || null;
    }
    p.editedAt = Date.now();
    p.editedBy = user.id;
    touch();
    sendJSON(res, 200, { ...listOut(), photo: photoOut(p) });
  });

  // Which songs a photo is on, set from the photo's side.
  route('PUT', '/api/photos/:id/songs', async ({ req, res, params, user }) => {
    const p = needPhoto(params.id);
    const b = await readJSON(req);
    if (!Array.isArray(b.songIds)) fail(400, 'Pick songs from the list.');
    const ids = [...new Set(b.songIds.map(String))];
    if (ids.some(id => !songs.getSong(id))) fail(400, 'One of those songs isn’t in the Vault any more.');
    songs.setPhotoSongs(p.id, ids, user);
    sendJSON(res, 200, { ok: true });
  });

  // Removing a photo moves its folder to the trash, like a recording.
  route('DELETE', '/api/photos/:id', async ({ res, params }) => {
    const p = needPhoto(params.id);
    const from = path.join(dir, p.id);
    if (fs.existsSync(from)) {
      try { await moveFile(from, path.join(P.trash, `${localDate()} photo-${p.id}`)); }
      catch { fail(500, 'The studio PC couldn’t move the photo to the trash. Try again in a moment.'); }
    }
    d.photos = d.photos.filter(x => x !== p);
    songs.forgetPhoto(p.id);
    touch();
    sendJSON(res, 200, listOut());
  });

  // The files. view and thumb never change, so browsers may keep them. jpeg is the whole photo as a
  // JPEG (converted photos only); original is the file exactly as it was sent.
  route('GET', '/api/photos/:id/:part', async ({ req, res, params }) => {
    const p = needPhoto(params.id);
    const folder = path.join(dir, p.id);
    if (params.part === 'thumb' || params.part === 'view') {
      return streamFile(req, res, path.join(folder, params.part + '.jpg'), { cache: 'private, max-age=31536000, immutable' });
    }
    const stem = (p.name ? p.name.replace(/\.[a-z0-9]{1,5}$/i, '') : '') || `Photo ${p.takenOn || p.id}`;
    if (params.part === 'jpeg' && p.jpg) return streamFile(req, res, path.join(folder, 'full.jpg'), { downloadName: stem + '.jpg', cache: 'private, max-age=0' });
    if (params.part !== 'original') fail(404, 'Not found');
    return streamFile(req, res, path.join(folder, 'original' + p.ext), { downloadName: stem + p.ext, cache: 'private, max-age=0' });
  });

  return { getPhoto };
}
