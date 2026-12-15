// Step 3 of install-vault.cmd. Asks where recordings go, writes config.json, sets the Vault to start with
// Windows, adds a desktop shortcut, keeps the PC awake, offers Tailscale, then starts the Vault and opens it.
// Safe to run again: existing answers become the defaults and nothing is overwritten without asking.
//
// Keep console text plain ASCII: the Windows console garbles curly quotes.
// Testing: VAULT_SETUP_TEST=<folder> writes the shortcuts there and skips powercfg, winget and the browser.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config.json');
const START = path.join(ROOT, 'start-vault.cmd');
const TEST = process.env.VAULT_SETUP_TEST && process.env.VAULT_SETUP_TEST !== '1' ? process.env.VAULT_SETUP_TEST : null;
const NAME = 'Love Said Demeter Vault';

// Answers are queued as lines arrive, so typed-ahead or piped answers aren't lost.
// If input ends, every remaining question takes its default.
const rl = readline.createInterface({ input: process.stdin });
const lines = [], waiting = [];
let ended = false;
rl.on('line', l => (waiting.length ? waiting.shift()(l) : lines.push(l)));
rl.on('close', () => { ended = true; while (waiting.length) waiting.shift()(''); });
const nextLine = () => (lines.length ? Promise.resolve(lines.shift()) : ended ? Promise.resolve('') : new Promise(r => waiting.push(r)));
const ask = async (q, def = '') => {
  process.stdout.write(`  ${q}`);
  const a = (await nextLine()).trim();
  if (!process.stdin.isTTY) process.stdout.write(`${a}\n`); // echo piped answers so the log reads right
  return a || def;
};
const yes = async q => !/^n/i.test(await ask(`${q} [Y/n] `, 'y'));
const say = (...lines) => console.log(lines.map(l => `  ${l}`).join('\n'));
const gb = n => `${Math.round(n / 1e9).toLocaleString('en-US')} GB`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 1. where the recordings go ----------
function drives() {
  const out = [];
  for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    try {
      const s = fs.statfsSync(`${L}:\\`);
      const total = s.blocks * s.bsize;
      if (total > 8e9) out.push({ letter: L, free: s.bavail * s.bsize, total });
    } catch { /* no drive, or an empty card reader */ }
  }
  return out;
}

function canWrite(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe);
    return true;
  } catch { return false; }
}

async function chooseLibrary(current) {
  console.log('');
  say('WHERE SHOULD THE RECORDINGS LIVE?', '');
  if (current) {
    say(`Right now they're in: ${current}`);
    if (await yes('Keep them there?')) return current;
    say('The recordings already there will NOT move. Copy the whole folder to the new place first,', 'or the Vault starts empty there.');
    if (!/^y/i.test(await ask('Pick a new place anyway? [y/N] ', 'n'))) return current;
    console.log('');
  }
  const list = drives();
  const best = list.reduce((a, d) => (!a || d.free > a.free ? d : a), null);
  say('Pick the drive with the most room. Recordings, especially video, take a lot of space.', '');
  list.forEach((d, i) => say(`  ${i + 1})  ${d.letter}:   ${gb(d.free)} free of ${gb(d.total)}${d === best ? '   <- most room' : ''}`));
  console.log('');
  for (;;) {
    const def = best ? String(list.indexOf(best) + 1) : '';
    const a = await ask(`Type a number and press Enter${def ? ` (just Enter picks ${best.letter}:)` : ''}, or type a full folder path: `, def);
    let dir = null;
    const n = Number(a);
    if (Number.isInteger(n) && list[n - 1]) dir = `${list[n - 1].letter}:\\LSD Vault Library`;
    else if (/^[a-z]:\\/i.test(a)) dir = path.resolve(a);
    if (!dir) { say("That isn't one of the numbers or a folder like D:\\Band Recordings. Try again."); continue; }
    if (dir.toLowerCase().startsWith(ROOT.toLowerCase() + path.sep)) { say('Keep the recordings outside the Vault program folder. Pick another place.'); continue; }
    if (!canWrite(dir)) { say(`Couldn't create files in ${dir}. Pick another place.`); continue; }
    say(`Recordings will go in: ${dir}`);
    return dir;
  }
}

// ---------- 2. shortcuts and power ----------
function shellFolder(name, fallback) {
  if (TEST) return TEST;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Shell Folders', '/v', name], { encoding: 'utf8', windowsHide: true });
    const m = out.match(/REG_SZ\s+(.+)\s*$/m);
    if (m && fs.existsSync(m[1].trim())) return m[1].trim();
  } catch { /* use the fallback */ }
  return fallback;
}

function startWithWindows() {
  const dir = shellFolder('Startup', path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'));
  const file = path.join(dir, `${NAME}.cmd`);
  fs.writeFileSync(file, `@echo off\r\nrem Starts the Vault (minimized) when this person signs in to Windows. Made by install-vault.cmd.\r\nstart "${NAME}" /min "${START}"\r\n`);
  return file;
}

function desktopShortcut(port) {
  const dir = shellFolder('Desktop', path.join(process.env.USERPROFILE || '', 'Desktop'));
  const file = path.join(dir, 'LSD Vault.url');
  fs.writeFileSync(file, `[InternetShortcut]\r\nURL=http://localhost:${port}/\r\n`);
  return file;
}

function stayAwake() {
  if (TEST) return true;
  try {
    execFileSync('powercfg', ['/change', 'standby-timeout-ac', '0'], { stdio: 'ignore', windowsHide: true });
    execFileSync('powercfg', ['/change', 'hibernate-timeout-ac', '0'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch { return false; }
}

const TAILSCALE = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
function installTailscale() {
  if (TEST) return true;
  try {
    execFileSync('winget', ['install', '--id', 'Tailscale.Tailscale', '-e', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements'], { stdio: 'inherit' });
    return true;
  } catch { return fs.existsSync(TAILSCALE); }
}

// ---------- 3. start ----------
const portInUse = port => new Promise(resolve => {
  const s = net.connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});
// cmd's "start" needs its arguments exactly as written, quotes included.
const cmdStart = args => spawn('cmd.exe', [`/d /c start ${args}`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true }).unref();

// ---------- run ----------
let config = {};
if (fs.existsSync(CONFIG)) {
  try { config = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch {
    say('', `config.json can't be read, so it will be made again. The old one is saved as config.json.broken.`);
    fs.copyFileSync(CONFIG, CONFIG + '.broken');
  }
}
const port = Number(process.env.VAULT_PORT) || Number(config.port) || 8484; // VAULT_PORT also overrides it in the server
const currentLib = config.libraryPath && !config.libraryPath.startsWith('.') ? config.libraryPath : null;

const libraryPath = await chooseLibrary(currentLib);
config = {
  port: 8484, ffmpegPath: '', ffprobePath: '', secureCookies: false, autoUpdate: true, updateHour: 4,
  ...config,
  host: '0.0.0.0', // band members' phones and laptops can reach it (studio network and Tailscale)
  libraryPath
};
fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2) + '\n');

console.log('');
say('STARTING WITH THE PC', '');
say('The Vault should run whenever this PC is on, so the band can always reach it.');
if (await yes('Start the Vault automatically when you sign in to Windows? (recommended)')) {
  startWithWindows();
  say('Done. Tip: keep this PC signed in, or set Windows to sign in automatically.');
}
console.log('');
if (await yes('Keep this PC from going to sleep while it is plugged in? (recommended)')) {
  say(stayAwake() ? 'Done. The screen can still turn off.' : 'That did not work. Set Sleep to "Never" in Settings > System > Power.');
}
desktopShortcut(port);

console.log('');
say('LISTENING FROM HOME', '');
if (fs.existsSync(TAILSCALE)) say('Tailscale is already installed.');
else {
  say('Tailscale is a free private network so band members can reach the Vault from anywhere.', 'Only people you invite can join. Nothing is opened to the internet.');
  if (await yes('Install Tailscale now?')) {
    say('Installing Tailscale...');
    say(installTailscale() ? 'Installed. Sign in from the Tailscale icon near the clock when the installer finishes.' : 'Tailscale did not install. You can get it later from tailscale.com.');
  }
}
rl.close();

console.log('');
say('STARTING THE VAULT', '');
if (await portInUse(port)) say('The Vault is already running. It picks up the new version tonight on its own.');
else {
  cmdStart(`"${NAME}" "${START}"`);
  say('If Windows Security asks about Node.js, tick "Private networks" and click "Allow".');
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await sleep(500); up = await portInUse(port); }
  if (up) { say('The Vault is running.'); if (!TEST) cmdStart(`"" "http://localhost:${port}/"`); }
  else say(`The Vault is taking a while to start. Look at its window for a message, then open http://localhost:${port}`);
}

console.log('');
say('ALL SET', '');
say(`The Vault is installed in ${ROOT}`);
say(`Recordings go in ${libraryPath}`);
say('');
say('What to do now:');
say('  1. In the browser window that opened, create your account. You become an infrastructure member.');
say('  2. In Settings, add each band member with their email and a starting password.');
say('  3. Sign in to Tailscale and invite the band (see "How to get into the Vault").');
say('');
say('Open the Vault any time with the "LSD Vault" icon on the desktop.');
say('Updates install themselves every night. You never need to run this again,');
say('but running it again is safe: it keeps your settings and recordings.');
