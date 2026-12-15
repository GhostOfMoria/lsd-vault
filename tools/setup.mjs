// Step 3 of install-vault.cmd. Clears Windows' downloaded-file marks, asks where recordings go, gets ffmpeg,
// writes config.json, sets the Vault to run in the background from boot (a Task Scheduler task; falls back to a
// window at sign-in), adds a desktop shortcut, keeps the PC awake, offers Tailscale, then starts the Vault
// (or restarts a running one onto the new files) and opens it.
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

const startupFile = () => path.join(shellFolder('Startup', path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')), `${NAME}.cmd`);
function startWithWindows() {
  const file = startupFile();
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

// ---------- ffmpeg ----------
// Makes the hi-fi FLAC and 1080p copies. Downloaded from gyan.dev (the builder's own site), not GitHub,
// so it works on networks where GitHub is blocked. It goes in <Vault>\ffmpeg, which updates never touch.
const FFMPEG_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
const LOCAL_FF = path.join(ROOT, 'ffmpeg', 'bin');
const onPath = cmd => { try { execFileSync('where', [cmd], { stdio: 'ignore', windowsHide: true }); return true; } catch { return false; } };

async function downloadFfmpeg() {
  const work = path.join(ROOT, 'ffmpeg-download');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const zip = path.join(work, 'ffmpeg.zip');
  const res = await fetch(FFMPEG_URL);
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const out = fs.createWriteStream(zip);
  let got = 0, shown = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
    const pct = total ? Math.floor((got / total) * 10) : 0;
    if (pct > shown) { shown = pct; process.stdout.write(` ${pct * 10}%`); }
  }
  await new Promise((r, j) => out.end(e => (e ? j(e) : r())));
  console.log('');
  // Windows' own tar can unzip. Name it fully: Git's tar, if it comes first on PATH, can't.
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', work], { stdio: 'ignore', windowsHide: true });
  const inner = fs.readdirSync(work).map(d => path.join(work, d, 'bin')).find(b => fs.existsSync(path.join(b, 'ffmpeg.exe')));
  if (!inner) throw new Error('the download had no ffmpeg.exe in it');
  fs.rmSync(path.dirname(LOCAL_FF), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(LOCAL_FF), { recursive: true });
  fs.renameSync(inner, LOCAL_FF);
  fs.rmSync(work, { recursive: true, force: true });
}

// Returns the paths to put in config.json ('' means "use the one on PATH").
async function setupFfmpeg(config) {
  console.log('');
  say('HI-FI COPIES (ffmpeg)', '');
  const local = { ffmpegPath: path.join(LOCAL_FF, 'ffmpeg.exe'), ffprobePath: path.join(LOCAL_FF, 'ffprobe.exe') };
  if (config.ffmpegPath && fs.existsSync(config.ffmpegPath)) { say('ffmpeg is ready.'); return { ffmpegPath: config.ffmpegPath, ffprobePath: config.ffprobePath }; }
  if (fs.existsSync(local.ffmpegPath)) { say('ffmpeg is ready.'); return local; }
  if (onPath('ffmpeg')) { say('ffmpeg is ready.'); return { ffmpegPath: '', ffprobePath: '' }; }
  say('ffmpeg makes the lossless hi-fi copies for members, phone-friendly copies, and video clips.', 'Without it the Vault still works, but only WAV files get the full treatment.');
  if (!(await yes('Download ffmpeg now? It is about 120 MB.'))) return { ffmpegPath: '', ffprobePath: '' };
  try {
    process.stdout.write('  Downloading:');
    await downloadFfmpeg();
    say('ffmpeg is ready.');
    return local;
  } catch (e) {
    say(`ffmpeg did not download (${e.message}). Run this installer again later to retry.`);
    return { ffmpegPath: '', ffprobePath: '' };
  }
}

// ---------- files downloaded from the internet ----------
// Windows marks downloaded files (a hidden "Zone.Identifier" stream). A marked start-vault.cmd can make
// Windows ask "Do you want to run this file?" at every sign-in, with nobody there to answer. Remove the marks.
function unblock(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!['.git', 'vault-data', 'node_modules'].includes(entry.name)) unblock(p); continue; }
    try { fs.unlinkSync(`${p}:Zone.Identifier`); } catch { /* not marked */ }
  }
}

// ---------- running in the background ----------
// The Vault runs with no window, started by Windows when the PC boots (before anyone signs in), as the SYSTEM
// account: a task named "LSD Vault" in Task Scheduler runs tools\run-background.mjs. Setting that up needs
// administrator rights, so Windows asks once ("Do you want to allow this app to make changes?").
// If that's declined, the Vault falls back to starting in a window when someone signs in.
const TASK = 'LSD Vault';
const RUNNER = path.join(ROOT, 'tools', 'run-background.mjs');
const MARKER = path.join(ROOT, 'background.json'); // written once the task is set up
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function taskXml() {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Runs the Love Said Demeter Vault in the background whenever this PC is on. Made by install-vault.cmd. Its messages are in ${xmlEsc(path.join(ROOT, 'logs', 'vault.log'))}.</Description>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger><Enabled>true</Enabled><Delay>PT30S</Delay></BootTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
    <RestartOnFailure><Interval>PT1M</Interval><Count>99</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEsc(process.execPath)}</Command>
      <Arguments>"${xmlEsc(RUNNER)}"</Arguments>
      <WorkingDirectory>${xmlEsc(ROOT)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}
// Task Scheduler reads task files as UTF-16 with a byte-order mark.
const writeUtf16 = (file, text) => fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'utf16le')]));

// Sets up the task (and a firewall rule letting the studio network and Tailscale reach the Vault's port),
// then starts it. Returns true when it worked.
function installBackground(port) {
  // Work in the Vault folder, not %TEMP%: if Windows asks for a different administrator's password,
  // the helper runs as that person and can't reach this person's %TEMP%.
  const work = TEST || path.join(ROOT, 'background-setup');
  fs.mkdirSync(work, { recursive: true });
  const xml = path.join(work, 'task.xml');
  writeUtf16(xml, taskXml());
  if (TEST) {
    // No Task Scheduler in tests: start the background runner directly, as the task would.
    spawn(process.execPath, [RUNNER], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    fs.writeFileSync(MARKER, JSON.stringify({ task: TASK, test: true }, null, 2) + '\n');
    return true;
  }
  const done = path.join(work, 'done.txt');
  const helper = path.join(work, 'set-up-background.cmd');
  // Plain batch: schtasks and netsh are built into Windows. 100.64.0.0/10 and fd7a:115c:a1e0::/48 are
  // Tailscale's address ranges; LocalSubnet is the studio network.
  fs.writeFileSync(helper, [
    '@echo off',
    `schtasks /create /tn "${TASK}" /xml "${xml}" /f`,
    'if errorlevel 1 exit /b 1',
    `netsh advfirewall firewall delete rule name="${TASK}" >nul 2>nul`,
    `netsh advfirewall firewall add rule name="${TASK}" dir=in action=allow protocol=TCP localport=${port} remoteip=LocalSubnet,100.64.0.0/10,fd7a:115c:a1e0::/48 profile=any >nul`,
    `schtasks /run /tn "${TASK}" >nul`,
    `echo ok> "${done}"`,
    ''
  ].join('\r\n'));
  try {
    // Start-Process -Verb RunAs is what shows Windows' "allow this app to make changes?" prompt.
    const quoted = helper.replace(/'/g, "''");
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
      `Start-Process -FilePath '${quoted}' -Verb RunAs -Wait -WindowStyle Hidden`], { stdio: 'ignore', windowsHide: true });
  } catch { /* "No" was clicked, or this account can't approve changes */ }
  const ok = fs.existsSync(done);
  fs.rmSync(work, { recursive: true, force: true });
  if (ok) fs.writeFileSync(MARKER, JSON.stringify({ task: TASK, node: process.execPath, installedAt: new Date().toISOString() }, null, 2) + '\n');
  return ok;
}

// The Vault started the old way: a "start-vault.cmd" window. Returns the window's process id, or null.
function windowedLauncher(port) {
  const ps = `$c = Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; ` +
    'if ($c) { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)"; ' +
    '$q = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)"; ' +
    'if ($q -and $q.Name -eq "cmd.exe" -and $q.CommandLine -like "*start-vault*") { $q.ProcessId } }';
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }).trim();
    return /^\d+$/.test(out) ? Number(out) : null;
  } catch { return null; }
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
unblock(ROOT);
const fromGit = fs.existsSync(path.join(ROOT, '.git'));
let config = {};
if (fs.existsSync(CONFIG)) {
  try { config = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^﻿/, '')); } catch {
    say('', `config.json can't be read, so it will be made again. The old one is saved as config.json.broken.`);
    fs.copyFileSync(CONFIG, CONFIG + '.broken');
  }
}
const port = Number(process.env.VAULT_PORT) || Number(config.port) || 8484; // VAULT_PORT also overrides it in the server
const currentLib = config.libraryPath && !config.libraryPath.startsWith('.') ? config.libraryPath : null;
// Already set up before: this run installs an update. Keep every earlier answer and ask nothing new,
// so an update is just "double-click, press a key".
const updating = !!currentLib;
if (updating) { console.log(''); say('UPDATING THE VAULT', '', `Keeping your settings. Recordings stay in ${currentLib}`); }

const libraryPath = updating ? currentLib : await chooseLibrary(currentLib);
const ff = await setupFfmpeg(config);
config = {
  port: 8484, ffmpegPath: '', ffprobePath: '', secureCookies: false, autoUpdate: true, updateHour: 4,
  ...config,
  ...ff,
  host: '0.0.0.0', // band members' phones and laptops can reach it (studio network and Tailscale)
  libraryPath
};
fs.writeFileSync(CONFIG, JSON.stringify(config, null, 2) + '\n');

let background = fs.existsSync(MARKER);
let wantBackground = false;
if (!updating) {
  console.log('');
  say('STARTING WITH THE PC', '');
  say('The Vault should run whenever this PC is on, so the band can always reach it.');
  wantBackground = await yes('Run the Vault in the background whenever this PC is on? (recommended)');
  console.log('');
  if (await yes('Keep this PC from going to sleep while it is plugged in? (recommended)')) {
    say(stayAwake() ? 'Done. The screen can still turn off.' : 'That did not work. Set Sleep to "Never" in Settings > System > Power.');
  }
}
desktopShortcut(port);

if (!updating && !fs.existsSync(TAILSCALE)) {
  console.log('');
  say('LISTENING FROM HOME', '');
  say('Tailscale is a free private network so band members can reach the Vault from anywhere.', 'Only people you invite can join. Nothing is opened to the internet.');
  if (await yes('Install Tailscale now?')) {
    say('Installing Tailscale...');
    say(installTailscale() ? 'Installed. Sign in from the Tailscale icon near the clock when the installer finishes.' : 'Tailscale did not install. You can get it later from tailscale.com.');
  }
}
rl.close();

// Move to the background: new installs that said yes, and earlier installs that start in a window at sign-in.
const hadStartup = fs.existsSync(startupFile());
if (!background && (wantBackground || (updating && hadStartup))) {
  console.log('');
  say('RUNNING IN THE BACKGROUND', '');
  say('From now on the Vault starts when this PC turns on, even before anyone signs in.',
    'It has no window, so nobody can close it by accident.', '',
    'Windows will ask "Do you want to allow this app to make changes to your device?"', 'Click Yes.');
  background = installBackground(port);
  if (background) {
    if (hadStartup) fs.rmSync(startupFile(), { force: true }); // the window at sign-in isn't needed any more
    say('Done.');
  } else {
    startWithWindows();
    say("That didn't go through, so the Vault will start in a window when someone signs in, like before.",
      'Keep that window open. To try again, run this installer again.');
  }
} else if (!background && hadStartup) {
  startWithWindows(); // refresh it, in case the Vault folder moved
}

console.log('');
say('STARTING THE VAULT', '');
if (await portInUse(port)) {
  // Already running. If it runs in a window but should now run in the background, close the window's
  // restart loop first; the background runner takes over as soon as the port is free.
  const launcher = background ? windowedLauncher(port) : null;
  if (launcher) { try { execFileSync('taskkill', ['/PID', String(launcher), '/F'], { stdio: 'ignore', windowsHide: true }); } catch { /* already gone */ } }
  // Ask it to restart onto the files just installed. server/updater.js watches for this file and
  // restarts as soon as nothing is uploading or processing.
  fs.writeFileSync(path.join(ROOT, 'restart.flag'), new Date().toISOString());
  say(launcher ? 'Moving the running Vault into the background...' : 'The Vault is running. Asking it to restart on the new version...');
  let down = false, back = false;
  for (let i = 0; i < 60 && !down; i++) { await sleep(500); down = !(await portInUse(port)); }
  for (let i = 0; i < 90 && down && !back; i++) { await sleep(500); back = await portInUse(port); }
  say(back ? `Done. The Vault is running the new version${background ? ' in the background' : ''}.`
    : down ? `The Vault stopped but hasn't come back yet. Open http://localhost:${port} in a minute.${background ? ' If it still does not open, restart the PC.' : ' If it does not, look at its window.'}`
    : 'The Vault is busy with an upload or processing. It switches to the new version by itself when that finishes.');
} else if (background) {
  // The background task was just started, or runs from the next boot.
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await sleep(500); up = await portInUse(port); }
  if (up) { say('The Vault is running in the background.'); if (!TEST && !updating) cmdStart(`"" "http://localhost:${port}/"`); }
  else say("The Vault isn't running yet. Restart the PC: it starts by itself when the PC turns on.");
} else {
  cmdStart(`"${NAME}" "${START}"`);
  say('If Windows Security asks about Node.js, tick "Private networks" and click "Allow".');
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await sleep(500); up = await portInUse(port); }
  if (up) { say('The Vault is running.'); if (!TEST) cmdStart(`"" "http://localhost:${port}/"`); }
  else say(`The Vault is taking a while to start. Look at its window for a message, then open http://localhost:${port}`);
}

console.log('');
say(updating ? 'UPDATE FINISHED' : 'ALL SET', '');
say(`The Vault is installed in ${ROOT}`);
say(`Recordings go in ${libraryPath}`);
if (!updating) {
  say('');
  say('What to do now:');
  say('  1. In the browser window that opened, create your account. You become an infrastructure member.');
  say('  2. In Settings, add each band member with their email and a starting password.');
  say('  3. Sign in to Tailscale and invite the band (see "How to get into the Vault").');
}
say('');
say('Open the Vault any time with the "LSD Vault" icon on the desktop.');
if (background) say('It runs in the background whenever this PC is on. There is no window to keep open.');
if (!fromGit) say('You can delete the downloaded zip and its folder now.');
if (fromGit) {
  say('Updates install themselves every night. You never need to run this again,');
  say('but running it again is safe: it keeps your settings and recordings.');
} else {
  say('To update: download the newest Vault zip from the band\'s Drive, extract it,');
  say('and double-click install-vault.cmd in it. Your settings and recordings are kept.');
}
