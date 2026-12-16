// The upload queue: drop files or whole folders, two upload at a time, with progress.
import { api, putItem, syncSoon } from './store.js';

const MEDIA = /\.(wav|wave|mp3|m4a|aac|flac|ogg|oga|opus|aif|aiff|mp4|m4v|mov|webm|mkv|avi)$/i;
const listeners = new Set();
let seq = 0;

const LIVE = ['checking', 'waiting', 'uploading'];

export const uploads = {
  list: [],
  skippedOther: 0,
  folderId: null,  // the Vault folder new uploads go into (null: the top of the Library)
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  get active() { return this.list.filter(u => LIVE.includes(u.status)).length; },
  clearDone() { this.list = this.list.filter(u => !['done', 'skipped', 'canceled'].includes(u.status)); this.skippedOther = 0; emit(); },
  // Stops right away: the connection closes and the studio PC throws away what it got.
  cancel(id) {
    const u = this.list.find(x => x.id === id);
    if (!u || !LIVE.includes(u.status)) return;
    u.status = 'canceled';
    const xhr = u.xhr;
    u.xhr = null;
    if (xhr) xhr.abort();
    emit();
    pump();
  },
  cancelAll() {
    // Mark them all first, so nothing waiting starts when the running ones stop.
    const running = this.list.filter(u => LIVE.includes(u.status));
    for (const u of running) u.status = 'canceled';
    for (const u of running) { const xhr = u.xhr; u.xhr = null; if (xhr) xhr.abort(); }
    emit();
  },
  retry(id) {
    const u = this.list.find(x => x.id === id);
    if (u) { u.status = 'waiting'; u.error = ''; u.loaded = 0; emit(); pump(); }
  },
  async add(entries) {
    const media = entries.filter(e => MEDIA.test(e.file.name));
    this.skippedOther += entries.length - media.length;
    if (!media.length) { emit(); return; }
    const folderId = this.folderId;
    const batch = media.map(e => ({ id: ++seq, file: e.file, path: e.path || e.file.name, folderId, status: 'checking', loaded: 0, total: e.file.size, item: null, error: '' }));
    this.list.push(...batch);
    emit();
    let matches = [];
    try {
      ({ matches } = await api('POST', '/api/upload/check', { files: batch.map(u => ({ name: u.file.name, size: u.file.size })) }));
    } catch { /* upload them all; the studio PC still keeps them apart */ }
    batch.forEach((u, i) => {
      if (u.status !== 'checking') return;  // canceled while checking
      if (matches[i]) { u.status = 'skipped'; u.existingId = matches[i]; } else u.status = 'waiting';
    });
    emit();
    pump();
  }
};

const emit = () => { for (const fn of listeners) fn(); };

function pump() {
  while (uploads.list.filter(u => u.status === 'uploading').length < 2) {
    const u = uploads.list.find(x => x.status === 'waiting');
    if (!u) break;
    send(u);
  }
}

function send(u) {
  u.status = 'uploading';
  u.started = performance.now();
  const xhr = new XMLHttpRequest();
  u.xhr = xhr;
  xhr.open('PUT', '/api/upload');
  xhr.setRequestHeader('X-Vault', '1');
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');
  xhr.setRequestHeader('X-File-Name', encodeURIComponent(u.file.name));
  xhr.setRequestHeader('X-File-Path', encodeURIComponent(u.path));
  xhr.setRequestHeader('X-Last-Modified', String(u.file.lastModified || ''));
  if (u.folderId) xhr.setRequestHeader('X-Folder-Id', encodeURIComponent(u.folderId));
  let last = 0;
  xhr.upload.onprogress = e => {
    if (u.xhr !== xhr) return;
    u.loaded = e.loaded;
    const now = performance.now();
    if (now - last > 200) { last = now; emit(); }
  };
  xhr.onload = () => {
    if (u.xhr !== xhr) return;  // canceled
    u.xhr = null;
    let data = null;
    try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
    if (xhr.status === 201 && data?.item) {
      u.status = 'done';
      u.loaded = u.total;
      u.item = data.item;
      putItem(data.item);
      syncSoon();
    } else {
      u.status = 'error';
      u.error = data?.error || `Upload failed (${xhr.status || 'connection lost'}).`;
    }
    emit();
    pump();
  };
  xhr.onerror = () => { if (u.xhr !== xhr) return; u.xhr = null; u.status = 'error'; u.error = 'Lost the connection to the studio PC.'; emit(); pump(); };
  xhr.onabort = () => { if (u.xhr === xhr) { u.xhr = null; u.status = 'canceled'; emit(); pump(); } };
  xhr.send(u.file);
  emit();
}

// Turns a drop (files and folders) into a flat list of { file, path }.
export async function entriesFromDrop(dataTransfer) {
  const roots = [...dataTransfer.items].map(i => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter(Boolean);
  if (!roots.length) return [...dataTransfer.files].map(f => ({ file: f, path: f.name }));
  const out = [];
  async function walk(entry, prefix) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: prefix + file.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      }
    }
  }
  for (const r of roots) await walk(r, '');
  return out;
}

export const entriesFromInput = input => [...input.files].map(f => ({ file: f, path: f.webkitRelativePath || f.name }));
