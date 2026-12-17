// Sends the latest committed version of the Vault to the studio PC and installs it there.
//   node tools/send-update.mjs           send the last commit
//   node tools/send-update.mjs --setup   change the Vault address or the deploy key
// Or double-click "Send to studio.cmd" in the Vault folder.
//
// It needs the studio Vault's address on the private network (the studio network or Tailscale) and a
// deploy key made in the Vault (Settings > Updates). Both are kept on this PC only, in
// %APPDATA%\LSD Vault\send-update.json, never in the repository.
// On the studio PC, server/remote-update.js checks that the new version starts before installing it.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = process.env.VAULT_SEND_CONFIG || path.join(process.env.APPDATA || os.homedir(), 'LSD Vault', 'send-update.json');
const FORMAT = 'lsd-vault-update-1';
// Never sent: the same names the studio PC refuses to write (server/remote-update.js).
const KEEP = new Set(['config.json', 'restart.flag', 'version.json', 'vault-data', '.git', 'ffmpeg', 'ffmpeg-download', 'logs',
  'background.json', 'background-setup', 'update-staging', 'update-backup', 'node_modules']);
const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6 }).trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const say = (...a) => console.log(...a);
const stop = msg => { console.error(`\n${msg}\n`); process.exit(1); };

// ----- settings: the Vault's address and the deploy key -----
function readConfig() { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return null; } }
async function setup(old) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  say('\nFirst, where is the studio Vault? Use the address band members open, for example');
  say('  http://100.101.102.103:8484 (Tailscale) or http://192.168.1.20:8484 (studio network).');
  say('Settings > "Connecting from other devices" in the Vault shows it.');
  let url = (await rl.question(`Vault address${old?.url ? ` [${old.url}]` : ''}: `)).trim() || old?.url || '';
  if (url && !/^https?:\/\//i.test(url)) url = 'http://' + url;
  url = url.replace(/\/+$/, '');
  say('\nNext, the deploy key. An infrastructure member makes it in the Vault: Settings > Updates >');
  say('"Make a deploy key". It starts with lsdv_.');
  const key = (await rl.question(`Deploy key${old?.key ? ' [keep the one saved]' : ''}: `)).trim() || old?.key || '';
  rl.close();
  if (!/^https?:\/\/[^\s/]+$/i.test(url)) stop('That address doesn\'t look right. Run it again with --setup.');
  if (!/^lsdv_[\w-]{20,}$/.test(key)) stop('That deploy key doesn\'t look right. Copy it again from the Vault and run with --setup.');
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ url, key }, null, 2));
  say(`Saved on this PC (${CONFIG}).`);
  return { url, key };
}

async function call(cfg, method, url, body, ms = 20_000) {
  let r;
  try {
    r = await fetch(cfg.url + url, {
      method,
      headers: { 'X-Vault': '1', Authorization: `Bearer ${cfg.key}`, ...(body ? { 'Content-Type': 'application/octet-stream' } : {}) },
      body,
      signal: AbortSignal.timeout(ms)
    });
  } catch (e) {
    const err = new Error(`Couldn't reach the Vault at ${cfg.url} (${e.cause?.code || e.name}).`);
    err.offline = true;
    throw err;
  }
  const j = await r.json().catch(() => ({}));
  // Plain ASCII for the Windows console, which garbles curly quotes.
  if (!r.ok) throw new Error(String(j.error || `The Vault answered ${r.status}.`).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u2026/g, '...'));
  return j;
}

// ----- the update: every file in the last commit -----
function bundle() {
  const [commit, date, subject] = git(['log', '-1', '--format=%h%x09%cI%x09%s']).split('\t');
  const list = git(['ls-tree', '-r', '-z', 'HEAD']).split('\0').filter(Boolean)
    .map(l => { const [meta, p] = l.split('\t'); return { type: meta.split(' ')[1], path: p }; })
    .filter(f => f.type === 'blob' && !KEEP.has(f.path.split('/')[0].toLowerCase()));
  // One git process for all the contents: "<sha> blob <size>\n<bytes>\n" per file.
  const r = spawnSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: list.map(f => `HEAD:${f.path}`).join('\n') + '\n', maxBuffer: 256e6 });
  if (r.status !== 0) stop(`Couldn't read the files from git: ${r.stderr}`);
  const out = r.stdout;
  let at = 0;
  const files = list.map(f => {
    const nl = out.indexOf(10, at);
    const size = Number(out.toString('latin1', at, nl).split(' ')[2]);
    const data = out.subarray(nl + 1, nl + 1 + size);
    at = nl + 1 + size + 1;
    return { path: f.path, data: data.toString('base64') };
  });
  return { version: { commit, date, subject }, body: zlib.gzipSync(JSON.stringify({ format: FORMAT, version: { commit, date, subject }, files })), count: files.length };
}

// ----- main -----
const args = process.argv.slice(2);
let cfg = readConfig();
if (!cfg || args.includes('--setup')) cfg = await setup(cfg);
if (args.includes('--setup')) process.exit(0);

say('\nLove Said Demeter Vault: sending an update to the studio PC');
if (git(['status', '--porcelain'])) say('Note: there are changes that aren\'t committed. Only the last commit is sent.');
try {
  const ahead = Number(git(['rev-list', '--count', '@{u}..HEAD']));
  if (ahead) say(`Note: ${ahead} commit(s) aren't on GitHub yet. Push them too, so GitHub has the same code.`);
} catch { /* no upstream */ }

let before;
try { before = await call(cfg, 'GET', '/api/update/version'); }
catch (e) { stop(`${e.message}\n${e.offline ? 'Is the studio PC on, and is this PC on Tailscale or the studio network?' : 'Run it again with --setup to change the address or key.'}`); }
if (before.isClone) stop('That Vault was installed from GitHub and updates itself from there (Settings > Updates > Check now).');

const b = bundle();
say(`Studio PC now:  ${before.current ? `${before.current.commit}  ${before.current.subject}` : 'unknown version'}`);
say(`Sending:        ${b.version.commit}  ${b.version.subject}`);
say(`                ${b.count} files, ${(b.body.length / 1024).toFixed(0)} KB`);
if (before.current?.commit === b.version.commit) say('(The studio PC already has this version. Sending it again anyway.)');
say('\nThe studio PC test-starts the new version first. This takes up to a minute...');

let r;
try { r = await call(cfg, 'POST', '/api/update/push', b.body, 180_000); }
catch (e) { stop(`Not installed: ${e.message}`); }
say(`Installed: ${r.changed} file(s) changed, ${r.added} added.`);
if (!r.restart) {
  say('\nThe Vault there wasn\'t started by its launcher, so it can\'t restart itself.');
  say('It uses the new version the next time it starts.');
  process.exit(0);
}

say('The Vault restarts on the new version as soon as nobody is uploading or processing.');
const until = Date.now() + 10 * 60_000;
let waitingSaid = false;
while (Date.now() < until) {
  await sleep(3000);
  let v;
  try { v = await call(cfg, 'GET', '/api/update/version', null, 5000); } catch { continue; } // restarting
  if (v.rolledBack === b.version.commit && v.current?.commit !== b.version.commit) {
    stop(`The new version crashed when the studio PC started it, so it went back to ${v.current?.commit || 'the old version'} on its own.\nThe Vault there is running as before. The reason is in logs\\vault.log on the studio PC. Fix it and send again.`);
  }
  if (v.current?.commit === b.version.commit) {
    say(`\nDone. The studio PC is running ${b.version.commit}. If it crashes in the next 2 minutes, it goes back to the old version on its own.`);
    process.exit(0);
  }
  if (!waitingSaid && Date.now() > until - 9 * 60_000) { say('Still waiting: someone may be uploading, or a recording is processing...'); waitingSaid = true; }
}
say('\nThe update is installed and waiting for the Vault to be idle. It switches over on its own.');
