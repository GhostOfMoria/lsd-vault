# Love Said Demeter: Vault and fan app

The streaming platform for the band **Love Said Demeter**. It has two parts, both served by one Node.js server:

- **The Vault** (`public/`, `server/`): the band's private library for audio and video. Members upload, listen, add moments and notes, cut clips, choose what fans can hear, prepare social posts, and design the fan app.
- **The fan app** (`fan/`): the psychedelic public web app. It reads only what the band has published.

There is no outside developer. The band builds and runs this with Claude Code. Nobody can fix a broken build by hand at the studio, so every change must keep the server starting and working.

## The band and what they decided

- The music is live, improvised play. Many recordings stay private (band only, the default). Released tracks are public. Full jams are for paying members. Free shorts and videos on other platforms point fans to the full jams.
- Members get hi-fi: lossless audio (FLAC at the original bit depth and rate) and 1080p video. Free listeners get standard copies (AAC 256k, 720p).
- Money: memberships, tips, paid live shows, sales of downloads and merch. Payments will go through **Helcim** (US and Canada only, interchange-plus pricing, no monthly fee). Not built yet.
- Hosting: a bandmate's **studio PC** runs the Vault and stores everything. Google Drive was dropped. Free options come first.
- Access: the studio PC stays private. Band members reach it over the studio network or **Tailscale** (free for up to 6 people). Never port-forward the Vault or put it behind a public tunnel. Cloudflare's free Tunnel forbids serving video anyway.
- Proposed but not confirmed: serve published files to fans from Cloudflare R2 (no egress fees) with the fan app on Cloudflare Pages.
- Fan app: a web app first (installable), no native apps yet.
- Live shows: phone cameras plus the band's audio interface. Fans watch in the app with live chat while the same stream goes to YouTube and others. Not built yet.
- Roles: every band member is an admin of content. Two **infrastructure** members manage accounts and the studio PC.
- The user works remotely: they can't touch the studio PC. They develop on their own PC and ship through GitHub.

## Installing on the studio PC

The bandmate at the studio doesn't use the command line. They download the installer from https://github.com/GhostOfMoria/lsd-vault/releases/latest/download/install-vault.cmd and double-click it.
- The download is the `install-vault.cmd` asset on the latest GitHub release (tag `installer`). **Whenever `install-vault.cmd` changes, re-upload it:** `gh release upload installer install-vault.cmd --clobber`. `tools/setup.mjs` needs no re-upload: the installer clones the latest `main`.
- It installs Node.js, Git and ffmpeg with winget, then runs `git clone` into `C:\LSD Vault`. The repository is public, so no GitHub account or sign-in is needed, here or for the nightly updates.
- It then runs `tools/setup.mjs`, which:
  - asks which drive holds the recordings;
  - writes `config.json` with `host 0.0.0.0`;
  - adds a Startup-folder entry that starts `start-vault.cmd` minimized at sign-in;
  - turns off sleep on AC power;
  - offers Tailscale;
  - adds a desktop `LSD Vault.url`;
  - starts the Vault and opens the browser.
- It's safe to re-run: steps already done are skipped and existing answers are kept.
- Test it without touching the PC: set `VAULT_SETUP_TEST=<scratch folder>` (shortcuts go there; no winget, powercfg or browser), `VAULT_INSTALL_DIR`, `VAULT_REPO` (a local bare repo) and `VAULT_PORT`, then pipe the answers in.

## How code reaches the studio PC

1. Develop and test on this PC: double-click `start-vault.cmd`, open `http://localhost:8484`. The local library is `vault-data/` (gitignored).
2. Commit and push to `main` on GitHub (see Links). The repository is **public**: never commit passwords, keys, `config.json`, recordings or anyone's personal details. Commits use the owner's GitHub no-reply address. The Vault's safety relies on its sign-in and on staying off the public internet, not on the code being secret.
3. The studio PC installs it on its own:
   - `server/updater.js` checks GitHub every night at `updateHour` (4 AM). If there are new commits, it waits until no upload or processing job is running, flushes the store and exits with code **75**.
   - `start-vault.cmd` loops: it runs `git pull --ff-only` before every start, restarts on exit 75 right away, and restarts after 30 s on a crash. Exit code 0 (Ctrl+C) stops it.
   - It only self-restarts when `VAULT_LAUNCHER=1` is set (by `start-vault.cmd`). Started any other way, it only reports that an update is waiting.
   - Infrastructure members can press **Settings → Updates → Check now** to install right away. The page reloads on the new version.
   - Git runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` so an unattended PC never waits on a sign-in window. None is needed while the repository is public. If it ever goes private again, the studio PC needs a GitHub sign-in stored by Git Credential Manager.
4. Updates never touch recordings, accounts or settings: they live in the library folder and `config.json`, both outside git.

Pushes go straight to the band's live system, so run the checks below before every push and never push code that fails to start.
- If broken code does get out, the Vault crash-loops. Every 30 s it pulls again, so a pushed fix takes over within about 30 s. This was tested.
- This happened once: a "harmless" one-line comment edit made after testing broke `updater.js`. Re-run `node --check` after every edit, however small, right before committing.

## Running and checking

- Node.js 22 or newer, ES modules, **no npm dependencies**. Keep it that way: the studio PC runs straight from a `git clone`, with no install or build step.
- ffmpeg is optional. Without it WAV files still get waveforms, clips and previews. ffmpeg isn't installed on the user's PC, so FLAC, 1080p and video processing are untested here.
- Run a second instance for tests: set `VAULT_PORT` and `VAULT_LIBRARY` (e.g. a scratch folder). First-time setup only works from localhost.
- Before pushing:
  - `node --check` every changed JS file.
  - Start a test instance and exercise the API you changed (sign in, `X-Vault: 1` header on every mutating request).
  - For UI changes, look at the screen. Headless Edge over the DevTools protocol works for screenshots.
- `config.json` is created on first start with defaults: `port 8484`, `host 127.0.0.1` (`0.0.0.0` on the studio PC), `libraryPath ./vault-data`, `ffmpegPath`, `ffprobePath`, `secureCookies false`, `autoUpdate true`, `updateHour 4`.

## Code map

- `server/index.js`: config, routes, static files, CSP, startup and shutdown.
- `server/store.js`: JSON store at `<library>/.vault/db.json`. Atomic writes (temp file, then rename, retried on Windows EPERM/EBUSY), 120 ms debounce, daily backups in `.vault/backups` (last 21).
- `server/auth.js`: scrypt passwords (10+ chars), `vault_sid` session cookie (HttpOnly, SameSite=Lax, 30 days), login throttling (8 failures per 15 min), roles `infra` and `member`.
- `server/media.js`: library paths, Range streaming, WAV reading, peaks and cutting without ffmpeg.
- `server/jobs.js`: one-at-a-time ffmpeg queue (`process`, `clip`, `preview`). Queued jobs resume after a restart.
- `server/theme.js`: the fan app's design. Font allowlists grouped by style, palettes, sections, defaults, `sanitizeTheme`.
- `server/updater.js`: the nightly self-update.
- `install-vault.cmd` + `tools/setup.mjs`: the double-click installer for the studio PC.
- `start-vault.cmd`: the launcher loop (pull, run, restart on 75, retry after crashes). It adds the usual Node.js and Git folders to PATH in case PATH is stale.
- `server/util.js`: helpers. `guessDate()` reads the recording date from file or folder names (YYYY-MM-DD, then M-D-YY(YY), then month names; US day-month order).
- `public/js/`: the Vault UI. Plain ES modules, hash routing, no build step.
  - `ui.js`: the `html` tagged template escapes every value; nest `html` results or use `raw()` for trusted markup. Also icons, toasts, dialogs, `debounce` (with `flush` and `cancel`).
  - `store.js`: API calls with the `X-Vault: 1` header, shared state, polling (2.5 s while anything processes, otherwise 20 s).
  - `views/*.js`: one file per screen. Each view gets a fresh host element and returns `{ destroy() }`. Attach listeners to the view's root, never to `#view`, and remove any `document` or `window` listeners in `destroy`.
  - `views/design.js`: App design. Draft autosaves; Publish copies draft to live. Font dropdowns load only the sample's letters from Google Fonts (`text=`) and try the highlighted font on in the phone preview.
- `fan/`: the fan app. `fan.js` (screens), `psy.js` (WebGL background with calm mode and reduced-motion support), `fan.css`. Preview mode (`?preview=1`) takes the draft theme from the Vault over `postMessage`, same origin only.

## Library layout (on the studio PC)

```
<library>/YYYY/YYYY-MM-DD/<original file names>
<library>/.vault/db.json, backups/, derived/<id>/ (listen, hifi, poster, preview), trash/, brand/ (logos), incoming/
```

Originals are never changed. Deleting moves the item and its files to `.vault/trash`.

## Rules to keep

- Private by default: new items are `off` (band only). The fan API must never expose `off` items. Free items get the standard copy; members and for-sale items get only the preview until fan accounts and payments exist.
- Every mutating request needs `X-Vault: 1` (CSRF). Infra-only routes pass `'infra'` to `route()`. Public routes pass `'none'`.
- Keep the CSP: scripts only from self; styles and fonts only from self and Google Fonts.
- Never let user input reach HTML unescaped, file paths unguarded (`absPath`/`relPath` guard the library), or the theme unsanitized.
- New fonts: add them to the groups in `server/theme.js` and check each name against `https://fonts.googleapis.com/css2?family=Name` (an unknown family returns 400). Body fonts are loaded at weights 400, 600 and 700. Leave out color fonts (Nabla, Honk, Bungee Spice): they ignore the theme colors.
- `.cmd` files must keep CRLF line endings, because batch `goto` misbehaves with LF.
  - `.gitattributes` marks them `-text`, so git stores them exactly as written and a raw download from GitHub keeps CRLF. Write them with CRLF.
  - In batch files, avoid `( ... )` blocks around `%PATH%` or anything else that may contain parentheses: use `goto` instead.
- Console text the Vault prints should be plain ASCII: the Windows console garbles curly quotes and "…".
- Social posts need video: audio-only items are refused.

## Writing style for anything people read

The band isn't technical. In the UI, docs and messages: short sentences, plain words, say what to do and what happens. No jargon without a one-line explanation.

## Not built yet

- Fan accounts, memberships and payments (Helcim: Recurring API, HelcimPay.js, webhooks).
- Serving the fan app to the public (the R2 plus Pages proposal).
- One-click posting to YouTube, TikTok, Instagram and Facebook (each platform reviews the app first).
- Live streaming with chat, and simulcast to other platforms.
- Replacing a phone video's sound with the audio-interface recording from the same session.

## Links

- Design doc (Claude Docs; outdated: still describes Google Drive, Stripe and Cloudflare Stream): https://claude.ai/artifact/74fbwKmSAuTTh3fMXnBVkL
- Fan app prototype canvas: https://claude.ai/artifact/Qy6fq8iLo9thbG6hx1Y6Zz
- Band instructions, "How to get into the Vault": https://claude.ai/artifact/2vh4XtgbkaiYamvEHF18Ej
- GitHub repository (public): https://github.com/GhostOfMoria/lsd-vault
- Installer download: https://github.com/GhostOfMoria/lsd-vault/releases/latest/download/install-vault.cmd
