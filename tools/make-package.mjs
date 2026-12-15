// Builds the Vault zip for the band's Google Drive, for studio PCs that can't reach GitHub.
//   node tools/make-package.mjs [output.zip]
// The zip holds the committed code (git archive, so .cmd files keep CRLF and nothing uncommitted or
// private sneaks in), plus version.json (which version this is) and "START HERE.txt".
// Default output: "LSD Vault.zip" on the Desktop. Upload it to Drive with "Manage versions" so the
// link the band already has keeps working.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

const dirty = git(['status', '--porcelain']);
if (dirty) {
  console.error('There are uncommitted changes. Commit them first: the zip only holds committed code.\n' + dirty);
  process.exit(1);
}

const [commit, date, subject] = git(['log', '-1', '--format=%h%x09%cI%x09%s']).split('\t');
const version = JSON.stringify({ commit, date, subject, packagedAt: new Date().toISOString() }, null, 2) + '\n';
const day = new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const startHere = [
  `Love Said Demeter Vault - version ${commit} (${day})`,
  '',
  'TO INSTALL OR UPDATE THE VAULT ON THE STUDIO PC',
  '',
  '1. If you are looking at this inside the zip: close this, right-click the zip file,',
  '   choose "Extract All...", then click Extract.',
  '2. In the extracted folder, double-click install-vault.cmd.',
  '   If Windows says "Windows protected your PC", click More info, then Run anyway.',
  '3. Follow what it says. Updates keep all recordings, accounts and settings.',
  '',
  'When it says it is finished, you can delete the zip and the extracted folder.',
  ''
].join('\r\n');

const desktop = path.join(os.homedir(), 'Desktop');
const out = path.resolve(process.argv[2] || path.join(fs.existsSync(desktop) ? desktop : ROOT, 'LSD Vault.zip'));
fs.rmSync(out, { force: true });
git(['archive', '--format=zip', '-o', out, `--add-virtual-file=version.json:${version}`, `--add-virtual-file=START HERE.txt:${startHere}`, 'HEAD']);
console.log(`Made ${out}\n  version ${commit} (${day}): ${subject}\n  ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
