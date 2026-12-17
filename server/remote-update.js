// Updates sent from a band member's own PC ("Send to studio"), for a studio PC that can't reach GitHub.
//
// An infrastructure member makes a deploy key in Settings > Updates. tools/send-update.mjs, run on a
// developer's PC, packs the latest commit and posts it to /api/update/push over the private network
// (the studio network or Tailscale; the Vault is never on the public internet), with that key.
//
// Before anything is replaced, the new version must start: it runs once from update-staging/ on a
// spare port with an empty library, and has to answer. Then only the files that changed are written,
// the old copies go to update-backup/, and restart.flag makes the Vault restart once it's idle.
// update-backup/pending.json lists what changed. If the new version crashes within 2 minutes of
// starting, tools/run-background.mjs puts the old files back. Running fine for 2 minutes confirms it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fail, sendJSON } from './util.js';
import { throttle } from './auth.js';

export const FORMAT = 'lsd-vault-update-1';
// Top-level names an update never writes: the studio PC's own settings, data, tools and logs.
export const KEEP = new Set(['config.json', 'restart.flag', 'version.json', 'vault-data', '.git', 'ffmpeg', 'ffmpeg-download', 'logs',
  'background.json', 'background-setup', 'update-staging', 'update-backup', 'node_modules']);
const CONFIRM_MS = 120_000;
const MAX_BYTES = 60 * 1024 * 1024;

// A safe relative path inside the Vault folder, or null.
export function cleanPath(p) {
  if (typeof p !== 'string' || p.length > 240 || !/^[\w .()\-+@,/]+$/.test(p)) return null;
  const parts = p.split('/');
  if (parts.some(s => !s || s === '.' || s === '..' || /[. ]$/.test(s))) return null;
  if (KEEP.has(parts[0].toLowerCase())) return null;
  return parts.join('/');
}

const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) fail(413, 'That update is too large.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Starts the staged version on a spare port with an empty library. It must answer within 30 seconds.
async function trialRun(dir) {
  const port = await freePort();
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'lsd-vault-trial-'));
  const env = { ...process.env, VAULT_PORT: String(port), VAULT_LIBRARY: lib };
  delete env.VAULT_LAUNCHER;   // the trial copy must never restart or update anything
  delete env.VAULT_BACKGROUND;
  const child = spawn(process.execPath, [path.join(dir, 'server', 'index.js')], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let out = '', exited = null;
  child.stdout.on('data', d => { out = (out + d).slice(-4000); });
  child.stderr.on('data', d => { out = (out + d).slice(-4000); });
  child.once('exit', code => { exited = code ?? 1; });
  try {
    const until = Date.now() + 30_000;
    while (Date.now() < until && exited === null) {
      await sleep(400);
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/me`, { signal: AbortSignal.timeout(2000) });
        const j = await r.json();
        if (r.ok && 'needsSetup' in j) return;
      } catch { /* not up yet */ }
    }
    // The error itself, not the stack trace under it.
    const lines = out.trim().split(/\r?\n/).filter(l => l.trim() && !/^\s+at /.test(l) && !/^Node\.js v/.test(l));
    const last = lines.slice(-4).join('\n');
    fail(422, `The new version didn’t start, so nothing was installed.${last ? `\n${last}` : ''}`);
  } finally {
    if (exited === null) { child.kill(); await sleep(300); }
    fs.rmSync(lib, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function registerRemoteUpdate({ route, db, root, updater, activity, userName }) {
  const S = db.data.settings;
  const STAGING = path.join(root, 'update-staging');
  const BACKUP = path.join(root, 'update-backup');
  const PENDING = path.join(BACKUP, 'pending.json');
  let installing = false;

  // ----- the deploy key (infrastructure members only) -----
  const keyInfo = () => {
    const k = S.deployKey;
    return k ? { on: true, createdAt: k.createdAt, createdBy: userName(k.createdBy), lastUsed: k.lastUsed || null } : { on: false };
  };
  route('GET', '/api/system/deploy-key', ({ res }) => sendJSON(res, 200, keyInfo()), 'infra');
  route('POST', '/api/system/deploy-key', ({ res, user }) => {
    const key = 'lsdv_' + crypto.randomBytes(32).toString('base64url');
    S.deployKey = { hash: sha(key).toString('hex'), createdAt: Date.now(), createdBy: user.id, lastUsed: null };
    activity(user, `${user.name} made a new deploy key for sending updates`);
    db.save();
    sendJSON(res, 201, { key, ...keyInfo() });
  }, 'infra');
  route('DELETE', '/api/system/deploy-key', ({ res, user }) => {
    if (S.deployKey) activity(user, `${user.name} turned off sending updates from other PCs`);
    delete S.deployKey;
    db.save();
    sendJSON(res, 200, keyInfo());
  }, 'infra');

  // Requests from send-update.mjs carry the key instead of a sign-in.
  function needKey(req) {
    const k = S.deployKey;
    const m = /^Bearer\s+(\S{10,200})$/.exec(req.headers.authorization || '');
    const t = throttle(`deploy|${req.socket.remoteAddress}`);
    if (!k?.hash || !m || !crypto.timingSafeEqual(sha(m[1]), Buffer.from(k.hash, 'hex'))) {
      t.failed();
      fail(401, k ? 'That deploy key is wrong. Make a new one in the Vault: Settings, Updates.' : 'Sending updates is turned off. Make a deploy key in the Vault: Settings, Updates.');
    }
    t.ok();
    k.lastUsed = Date.now();
    db.save();
  }

  route('GET', '/api/update/version', ({ req, res }) => {
    needKey(req);
    // The launcher writes rolled-back.json when it undid an update that crashed (tools/run-background.mjs).
    let rolledBack = null;
    try { rolledBack = JSON.parse(fs.readFileSync(path.join(BACKUP, 'rolled-back.json'), 'utf8')).to?.commit || null; } catch { /* none */ }
    sendJSON(res, 200, { current: updater.state.current, installing, restarting: updater.state.restarting, canRestart: updater.state.canRestart, isClone: updater.state.isClone, rolledBack });
  }, 'none');

  route('POST', '/api/update/push', async ({ req, res }) => {
    needKey(req);
    if (updater.state.isClone) fail(409, 'This Vault was installed from GitHub and updates itself from there: Settings, Updates, Check now.');
    if (installing) fail(409, 'Another update is being installed. Try again in a minute.');
    installing = true;
    try {
      let b;
      try { b = JSON.parse(zlib.gunzipSync(await readBody(req, MAX_BYTES), { maxOutputLength: 4 * MAX_BYTES })); } catch (e) { if (e.status) throw e; fail(400, 'That update couldn’t be read.'); }
      const v = b?.version;
      if (b?.format !== FORMAT || !v || !/^[0-9a-f]{7,40}$/.test(v.commit) || !Array.isArray(b.files) || !b.files.length || b.files.length > 3000) fail(400, 'That isn’t a Vault update.');
      const version = { commit: v.commit, date: String(v.date || '').slice(0, 40), subject: String(v.subject || '').slice(0, 300), sentAt: new Date().toISOString() };
      const seen = new Set();
      const files = b.files.map(f => {
        const p = cleanPath(f?.path);
        if (!p || typeof f.data !== 'string' || seen.has(p.toLowerCase())) fail(400, `The update has a file the Vault won’t write: ${String(f?.path).slice(0, 80)}`);
        seen.add(p.toLowerCase());
        return { path: p, data: Buffer.from(f.data, 'base64') };
      });
      if (!seen.has('server/index.js')) fail(400, 'That isn’t a Vault update.');

      // 1. Stage it and make sure it starts.
      fs.rmSync(STAGING, { recursive: true, force: true, maxRetries: 5 });
      for (const f of files) {
        const dest = path.join(STAGING, ...f.path.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, f.data);
      }
      await trialRun(STAGING);

      // 2. Swap in only what changed, keeping the old copies.
      fs.rmSync(BACKUP, { recursive: true, force: true, maxRetries: 5 });
      fs.mkdirSync(BACKUP, { recursive: true });
      const changed = [], added = [];
      for (const f of files) {
        const dest = path.join(root, ...f.path.split('/'));
        let cur = null;
        try { cur = fs.readFileSync(dest); } catch { /* new file */ }
        if (cur && cur.equals(f.data)) continue;
        if (cur) {
          const keep = path.join(BACKUP, ...f.path.split('/'));
          fs.mkdirSync(path.dirname(keep), { recursive: true });
          fs.writeFileSync(keep, cur);
          changed.push(f.path);
        } else added.push(f.path);
      }
      const VERSION = path.join(root, 'version.json');
      if (fs.existsSync(VERSION)) fs.copyFileSync(VERSION, path.join(BACKUP, 'version.json'));
      fs.writeFileSync(PENDING, JSON.stringify({ from: updater.state.current, to: version, changed, added, versionFile: fs.existsSync(VERSION), at: Date.now() }, null, 2));
      for (const p of [...changed, ...added]) {
        const dest = path.join(root, ...p.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, files.find(f => f.path === p).data);
      }
      fs.writeFileSync(VERSION, JSON.stringify(version, null, 2) + '\n');

      // 3. Restart on the new files once nobody is uploading or processing (updater.js watches the flag).
      if (updater.state.canRestart) fs.writeFileSync(path.join(root, 'restart.flag'), 'remote update\n');
      activity(null, `An update was sent to the Vault: ${version.commit} (${version.subject.slice(0, 80)})`);
      console.log(`Update ${version.commit} was sent from another PC: ${changed.length} file(s) changed, ${added.length} added.`);
      sendJSON(res, 200, { installed: version, changed: changed.length, added: added.length, restart: updater.state.canRestart });
    } finally {
      installing = false;
      fs.rmSync(STAGING, { recursive: true, force: true, maxRetries: 5 });
    }
  }, 'none');

  return {
    // Running fine for 2 minutes confirms a sent update; the backup stays until the next one.
    start() {
      // The launcher undid a sent update that crashed: say so in Recent activity, once.
      const RB = path.join(BACKUP, 'rolled-back.json');
      try {
        const rb = JSON.parse(fs.readFileSync(RB, 'utf8'));
        if (!rb.noted) {
          activity(null, `The update ${rb.to?.commit} crashed when it started, so the Vault went back to ${rb.from?.commit || 'the version before'}`);
          fs.writeFileSync(RB, JSON.stringify({ ...rb, noted: true }, null, 2));
        }
      } catch { /* nothing was undone */ }
      let p;
      try { p = JSON.parse(fs.readFileSync(PENDING, 'utf8')); } catch { return; }
      const ok = () => { try { fs.renameSync(PENDING, path.join(BACKUP, 'confirmed.json')); } catch { /* gone */ } };
      if (p?.to?.commit !== updater.state.current?.commit) return ok(); // something else was installed since
      setTimeout(() => { ok(); console.log(`Update ${p.to.commit} is running fine.`); }, CONFIRM_MS).unref?.();
    }
  };
}
