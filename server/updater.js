// Keeps the studio PC on the latest code from GitHub without anyone touching it.
//
// Every night (config.updateHour, 4 AM by default) the Vault asks GitHub whether there are new commits.
// If there are, it waits until nothing is uploading or processing, saves its records and exits with
// UPDATE_EXIT_CODE. start-vault.cmd sees that code, runs `git pull` and starts the Vault again.
// start-vault.cmd also pulls on every start, so a fix pushed after a bad update is picked up within a minute.
//
// Only runs when the folder is a git clone and config.autoUpdate isn't false.
//
// Installed from a download instead (the band's Drive zip, for PCs that can't reach GitHub): updates come
// from running a newer zip's install-vault.cmd. It copies the new files in and drops `restart.flag`; this
// module sees the flag and restarts the same way. The zip's version.json says which version is installed.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const UPDATE_EXIT_CODE = 75;
const IDLE_POLL_MS = 60_000;
const FLAG_POLL_MS = 3_000;

export function createUpdater({ root, config, isIdle, restart }) {
  const isClone = fs.existsSync(path.join(root, '.git'));
  const FLAG = path.join(root, 'restart.flag');
  const VERSION_FILE = path.join(root, 'version.json');
  const hour = Number.isInteger(config.updateHour) && config.updateHour >= 0 && config.updateHour <= 23 ? config.updateHour : 4;
  // Restarting is only safe under start-vault.cmd, which brings the Vault back. Started any other way
  // (npm start, node server/index.js), the Vault only reports that an update is waiting.
  const canRestart = process.env.VAULT_LAUNCHER === '1';
  const state = {
    enabled: isClone && config.autoUpdate !== false,
    isClone,
    source: isClone ? 'github' : fs.existsSync(VERSION_FILE) ? 'download' : 'unknown',
    canRestart,
    hour,
    current: null,     // { commit, date, subject }
    behind: 0,         // commits waiting on GitHub
    lastCheck: null,
    lastError: '',
    restarting: false
  };
  let timer = null, idleTimer = null, flagTimer = null;

  // Never let git open a sign-in window on an unattended PC: fail fast instead.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  const git = args => new Promise((resolve, reject) => {
    execFile('git', args, { cwd: root, env, timeout: 120_000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim().split('\n').pop()));
      else resolve(stdout.trim());
    });
  });

  async function readCurrent() {
    if (!isClone) {
      try {
        const v = JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
        if (v && typeof v.commit === 'string') state.current = { commit: v.commit, date: String(v.date || ''), subject: String(v.subject || '') };
      } catch { /* not from a download either */ }
      return;
    }
    try {
      const [commit, date, subject] = (await git(['log', '-1', '--format=%h%x09%cI%x09%s'])).split('\t');
      state.current = { commit, date, subject };
    } catch (e) { state.lastError = `Couldn’t read the installed version: ${e.message}`; }
  }

  async function check() {
    if (!isClone) throw new Error('This copy of the Vault wasn’t installed from GitHub, so it can’t update itself.');
    state.lastCheck = Date.now();
    try {
      await git(['fetch', '--quiet', 'origin']);
      state.behind = Number(await git(['rev-list', '--count', 'HEAD..@{u}'])) || 0;
      state.lastError = '';
    } catch (e) {
      state.lastError = `Couldn’t reach GitHub: ${e.message}`;
      throw new Error(state.lastError);
    }
    return state.behind;
  }

  // Restart as soon as nobody is uploading and nothing is processing.
  function restartWhenIdle(message) {
    if (state.restarting || !canRestart) return;
    state.restarting = true;
    const tryNow = () => {
      if (!isIdle()) { idleTimer = setTimeout(tryNow, IDLE_POLL_MS); return; }
      // Plain dots: the Windows console garbles the ellipsis character.
      console.log(`${message} Restarting...`);
      restart(UPDATE_EXIT_CODE);
    };
    tryNow();
  }
  const fromGitHub = () => `Installing ${state.behind} update(s) from GitHub.`;

  // install-vault.cmd just copied new files in and asks for a restart.
  function watchFlag() {
    try { fs.rmSync(FLAG, { force: true }); } catch { /* already gone */ } // this start already runs the new files
    flagTimer = setInterval(() => {
      if (!fs.existsSync(FLAG)) return;
      try { fs.rmSync(FLAG, { force: true }); } catch { return; }
      if (canRestart) restartWhenIdle('Switching to the version the installer just copied in.');
      else console.log('The installer copied in a new version. Restart the Vault with start-vault.cmd to use it.');
    }, FLAG_POLL_MS);
    flagTimer.unref?.();
  }

  async function nightly() {
    try { if (await check()) restartWhenIdle(fromGitHub()); }
    catch (e) { console.error(`[update] ${e.message}`); }
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    const next = new Date();
    next.setHours(hour, 0, 0, 0);
    if (next <= new Date()) next.setDate(next.getDate() + 1);
    timer = setTimeout(nightly, next - Date.now());
    timer.unref?.();
  }

  return {
    state,
    async start() {
      await readCurrent();
      watchFlag();
      if (state.enabled) schedule();
    },
    // "Check now" in Settings. Restarts right away (once idle) when there's something new.
    async checkNow() {
      const behind = await check();
      if (behind && canRestart) setTimeout(() => restartWhenIdle(fromGitHub()), 1500); // let the reply reach the browser first
      return behind;
    },
    stop() { clearTimeout(timer); clearTimeout(idleTimer); clearInterval(flagTimer); }
  };
}
