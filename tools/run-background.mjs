// Runs the Vault with no window, so it keeps going whatever happens on the screen.
// Windows starts this when the PC boots, before anyone signs in: install-vault.cmd adds an "LSD Vault"
// task to Task Scheduler that runs it as the SYSTEM account. It does the same job as start-vault.cmd:
//   - on a GitHub install, pulls updates before each start;
//   - starts the server, and starts it again right away after an update (exit code 75);
//   - after a crash, starts it again 30 seconds later;
//   - stops when the server stops on purpose (exit code 0).
// Everything the Vault prints goes to logs\vault.log (the previous log is kept as logs\vault.old.log).
//
// This file stays loaded while the Vault runs, so changes to it take effect at the next boot,
// or when the installer restarts the task.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOGS = path.join(ROOT, 'logs');
const LOG = path.join(LOGS, 'vault.log');
const UPDATE_EXIT_CODE = 75;
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.mkdirSync(LOGS, { recursive: true });
const log = msg => { try { fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${msg}\r\n`); } catch { /* disk full: keep going */ } };
function rotate() {
  try { if (fs.statSync(LOG).size > 5e6) fs.renameSync(LOG, path.join(LOGS, 'vault.old.log')); } catch { /* no log yet */ }
}

function port() {
  if (Number(process.env.VAULT_PORT)) return Number(process.env.VAULT_PORT);
  try { return Number(JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8').replace(/^﻿/, '')).port) || 8484; } catch { return 8484; }
}
const portFree = p => new Promise(resolve => {
  const s = net.connect({ port: p, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); resolve(false); });
  s.once('error', () => resolve(true));
});

const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
const env = {
  ...process.env,
  PATH: [process.env.PATH, path.dirname(process.execPath), path.join(programFiles, 'Git', 'cmd')].filter(Boolean).join(path.delimiter),
  VAULT_LAUNCHER: '1',      // lets the server restart itself for updates
  VAULT_BACKGROUND: '1',
  GIT_TERMINAL_PROMPT: '0', // never wait on a sign-in prompt nobody can see
  GCM_INTERACTIVE: 'never',
  // The Vault folder belongs to the person who installed it, not to SYSTEM. Without this, Git refuses
  // to work in it ("dubious ownership").
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'safe.directory',
  GIT_CONFIG_VALUE_0: '*'
};

function pullUpdates() {
  if (!fs.existsSync(path.join(ROOT, '.git'))) return;
  const r = spawnSync('git', ['pull', '--ff-only', '--quiet'], { cwd: ROOT, env, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  if (r.status === 0) log('Checked GitHub for updates.');
  else log(`Couldn't get updates right now (${(r.stderr || r.error?.message || 'no answer').trim()}). Starting the version already here.`);
}

function runServer() {
  return new Promise(resolve => {
    const out = fs.openSync(LOG, 'a');
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { cwd: ROOT, env, stdio: ['ignore', out, out], windowsHide: true });
    const done = code => { try { fs.closeSync(out); } catch { /* already closed */ } resolve(code); };
    child.once('error', e => { log(`Couldn't start the server: ${e.message}`); done(1); });
    child.once('exit', code => done(code));
  });
}

log(`Background runner started (Node.js ${process.version}).`);
for (;;) {
  rotate();
  // A Vault started another way (start-vault.cmd) may still hold the port. Wait for it to stop.
  let waited = false;
  while (!(await portFree(port()))) {
    if (!waited) log(`Another copy of the Vault is using port ${port()}. Waiting for it to stop...`);
    waited = true;
    await sleep(2000);
  }
  pullUpdates();
  log('Starting the Vault.');
  const code = await runServer();
  if (code === UPDATE_EXIT_CODE) { log('Installing an update...'); continue; }
  if (code === 0) { log('The Vault was stopped on purpose.'); break; }
  log(`The Vault stopped unexpectedly (exit code ${code}). It will start again in 30 seconds.`);
  await sleep(30_000);
}
