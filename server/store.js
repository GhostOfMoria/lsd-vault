// The Vault's records live in one JSON file inside the library folder
// (<library>/.vault/db.json), so backing up the library folder backs up everything.
// Writes go to a temp file first and then replace db.json, so a crash never leaves half a file.
import fs from 'node:fs';
import path from 'node:path';
import { localDate } from './util.js';
import { DEFAULT_THEME, sanitizeTheme } from './theme.js';

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function replaceFile(tmp, file) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      // Windows can briefly lock a file (antivirus, backup tools). Retry a few times.
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      sleep(50 * (i + 1));
    }
  }
}

export function openStore(vaultDir, backupDir) {
  const file = path.join(vaultDir, 'db.json');
  let data = null;
  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8');
    try { data = JSON.parse(text); } catch (e) {
      throw new Error(`${file} is damaged (${e.message}). Restore the newest copy from ${backupDir} and start again.`);
    }
    // One backup per day, keep the last 21.
    const today = path.join(backupDir, `db-${localDate()}.json`);
    if (!fs.existsSync(today)) fs.writeFileSync(today, text);
    const old = fs.readdirSync(backupDir).filter(f => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -21);
    for (const f of old) fs.rmSync(path.join(backupDir, f), { force: true });
  }

  data = Object.assign({ version: 1, users: [], sessions: {}, items: [], posts: [], activity: [], settings: {}, theme: null, folders: [] }, data || {});
  // Folders the band makes in the Library. A recording or folder whose folder is gone goes back to the top.
  const folderIds = new Set(data.folders.map(f => f.id));
  for (const f of data.folders) if (!folderIds.has(f.parentId)) f.parentId = null;
  for (const i of data.items) if (!folderIds.has(i.folderId)) i.folderId = null;
  if (!data.theme) data.theme = { draft: structuredClone(DEFAULT_THEME), live: structuredClone(DEFAULT_THEME), publishedAt: null, publishedBy: null };
  data.theme.draft = sanitizeTheme(data.theme.draft);
  data.theme.live = sanitizeTheme(data.theme.live);
  // Once (Dec 2026): the band chose the sci-fi font for headings. A design still on the old default
  // (Shrikhand) switches to Oxanium; a heading font someone picked on purpose stays.
  if (!data.theme.sciFiHeadings) {
    for (const k of ['draft', 'live']) if (data.theme[k].type.display === 'Shrikhand') data.theme[k].type.display = 'Oxanium';
    data.theme.sciFiHeadings = true;
  }

  // Drop expired sessions.
  const now = Date.now();
  for (const [sid, s] of Object.entries(data.sessions)) if (now - s.seen > 30 * 864e5) delete data.sessions[sid];

  let timer = null;
  function flush() {
    clearTimeout(timer);
    timer = null;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    replaceFile(tmp, file);
  }
  const store = {
    data,
    save() { if (!timer) timer = setTimeout(flush, 120); },
    flush() { if (timer) flush(); }
  };
  if (!fs.existsSync(file)) flush();
  return store;
}
