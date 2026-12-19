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
- The user works remotely: they can't touch the studio PC. They develop on their own PC, push to GitHub, and hand the studio a Drive zip (see below).

## Installing on the studio PC

The bandmate at the studio doesn't use the command line, and GitHub blocks their network ("Access is temporarily restricted", likely their VPN). The band doesn't want to drop the VPN. So the studio PC is installed and updated **from a zip on the band's Google Drive**; GitHub is the fallback route.

`install-vault.cmd` works both ways:
- **Drive zip (files mode):** the installer sits next to `server\index.js`. It robocopies the files into `C:\LSD Vault`, skipping `config.json`, `restart.flag`, `vault-data`, `.git`, `ffmpeg` and `ffmpeg-download`. No Git, no GitHub. If it was opened from inside the zip without extracting (it then runs from `%TEMP%`), it explains how to extract and stops.
- **GitHub (standalone):** the `install-vault.cmd` asset on the GitHub release (tag `installer`, https://github.com/GhostOfMoria/lsd-vault/releases/latest/download/install-vault.cmd). It installs Git and runs `git clone`. The repository is public, so no sign-in is needed. **Whenever `install-vault.cmd` changes, re-upload it:** `gh release upload installer install-vault.cmd --clobber`.

Both run Node.js through winget (from nodejs.org, which isn't blocked). Git and ffmpeg via winget come from GitHub, so they're avoided in files mode. Then `tools/setup.mjs`:
  - removes the `Zone.Identifier` (downloaded-from-internet) marks under the Vault folder, so starting the Vault never stops on a security prompt;
  - asks which drive holds the recordings;
  - downloads ffmpeg essentials from gyan.dev into `<Vault>\ffmpeg\bin` (Windows' own `tar.exe` unzips it) and sets `ffmpegPath` and `ffprobePath`;
  - writes `config.json` with `host 0.0.0.0`;
  - sets up the **background Vault** (the user chose this; no window to close, starts at boot before sign-in):
    - a Task Scheduler task **LSD Vault** (XML in UTF-16 with a BOM, boot trigger with a 30 s delay, runs as SYSTEM `S-1-5-18`, no time limit, runs on battery, restart on failure) running `node tools\run-background.mjs`;
    - a firewall rule **LSD Vault** for the port, from `LocalSubnet` and Tailscale's ranges only.
    - Both need admin: setup writes `background-setup\set-up-background.cmd` in the Vault folder (not `%TEMP%`, in case another admin's password is used) and runs it with PowerShell `Start-Process -Verb RunAs` (one UAC Yes). Success writes `background.json`.
    - If UAC is declined it falls back to a Startup-folder entry that starts `start-vault.cmd` minimized at sign-in.
    - Never tested for real as SYSTEM: this dev PC's shell isn't elevated. Tested: the runner, the handover, crash recovery, and the XML (registered as a user-level task, then deleted).
  - turns off sleep on AC power;
  - offers Tailscale;
  - adds a desktop `LSD Vault.url`;
  - starts the Vault and opens the browser. If the Vault is already running, it writes `restart.flag`. `server/updater.js` polls for that flag every 3 s and restarts (exit 75) once idle, and the launcher brings it back on the new files.
  - Handover from a windowed Vault: it finds the `cmd.exe` running `start-vault.cmd` that owns the listening node (PowerShell `Get-NetTCPConnection` + `Win32_Process`), kills only that `cmd.exe`, then writes `restart.flag`. Node exits gracefully; the background runner waits for the port and takes over.
- When `config.json` already has a library, the run counts as an **update**: no questions, just copy, then restart. It's safe to re-run. An update of an install that has the Startup entry but no `background.json` moves it to the background (one UAC Yes).
- **Don't change `start-vault.cmd` in an update unless you must.** cmd re-reads a running batch file from disk by byte offset, so overwriting it under a running window can make that window run garbage. The background runner is JavaScript loaded once, so updates never affect it until the next boot.
- Test it without touching the PC: set `VAULT_SETUP_TEST=<scratch folder>` (shortcuts go there; no winget, powercfg or browser), `VAULT_INSTALL_DIR`, `VAULT_REPO` (a local bare repo) and `VAULT_PORT`, then pipe the answers in.

## How code reaches the studio PC

1. Develop and test on this PC: double-click `start-vault.cmd`, open `http://localhost:8484`. The local library is `vault-data/` (gitignored).
2. Commit and push to `main` on GitHub (see Links). The repository is **public**: never commit passwords, keys, `config.json`, recordings or anyone's personal details. Commits use the owner's GitHub no-reply address. The Vault's safety relies on its sign-in and on staying off the public internet, not on the code being secret.
3. The studio PC installs it on its own:
   - `server/updater.js` checks GitHub every night at `updateHour` (4 AM). If there are new commits, it waits until no upload or processing job is running, flushes the store and exits with code **75**.
   - The launcher loops: it runs `git pull --ff-only` before every start, restarts on exit 75 right away, and restarts after 30 s on a crash. Exit code 0 (Ctrl+C) stops it. On the studio PC the launcher is `tools/run-background.mjs` (log in `logs\vault.log`); on a dev PC it's `start-vault.cmd`.
   - It only self-restarts when `VAULT_LAUNCHER=1` is set (by either launcher). Started any other way, it only reports that an update is waiting.
   - Infrastructure members can press **Settings → Updates → Check now** to install right away. The page reloads on the new version.
   - Git runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never` so an unattended PC never waits on a sign-in window. None is needed while the repository is public. If it ever goes private again, the studio PC needs a GitHub sign-in stored by Git Credential Manager.
4. Updates never touch recordings, accounts or settings: they live in the library folder and `config.json`, both outside git.
5. **For the Drive-installed studio PC** (the current setup), after pushing:
   - Run `node tools/make-package.mjs`. It makes `LSD Vault.zip` on the Desktop from the last commit (`git archive`), with `version.json` and `START HERE.txt`, and refuses if there are uncommitted changes.
   - Tell the user to upload it to the band's Drive with **Manage versions → Upload new version**, so the shared link stays the same.
   - The bandmate downloads it, extracts it, and double-clicks `install-vault.cmd`.
   - Settings → Updates shows the installed version (from `version.json`) and explains this.
6. **Send to studio** (remote deploy, no Drive): once the studio PC runs a version with `server/remote-update.js`, a member can send the last commit straight to it.
   - An infra member turns it on in **Settings → Updates → Send updates from another PC**: **Make a deploy key** shows the key once (`lsdv_...`). Only its sha256 is stored (`db.data.settings.deployKey`). A new key replaces the old one; **Turn off** removes it.
   - On the sending PC, double-click `Send to studio.cmd` (runs `tools/send-update.mjs`). The first run asks for the Vault address (studio network or Tailscale, e.g. `http://studio-pc:8484`) and the key, saved in `%APPDATA%\LSD Vault\send-update.json` (never in the repository; `--setup` changes them). It bundles HEAD (`git ls-tree` + `git cat-file --batch`, gzipped JSON, format `lsd-vault-update-1`), warns about uncommitted or unpushed work, sends it, and waits until the new version answers.
   - The Vault (`POST /api/update/push`, Bearer key, throttled, refused on a Git clone) writes the files to `update-staging/` and first starts that copy on a spare port with an empty library. If it doesn't start, nothing is installed (422 with the error). Otherwise it backs up the files it changes to `update-backup/` with `pending.json`, writes them, and restarts when idle (`restart.flag`). Files in `KEEP` (config, data, logs, ffmpeg...) are never touched. Deleted files are left in place.
   - After 120 s of running, `pending.json` becomes `confirmed.json`. If the Vault crashes within 120 s of starting, `tools/run-background.mjs` puts the backed-up files back (`rolled-back.json`), the old version starts, and Recent activity says so. `start-vault.cmd` has no rollback. The launcher is loaded once, so a new rollback rule only applies after the studio PC restarts.
   - Still make the Drive zip now and then, so a fresh install has the latest version.

Pushes go straight to the band's live system, so run the checks below before every push and never push code that fails to start.
- If broken code does get out, the Vault crash-loops. Every 30 s it pulls again, so a pushed fix takes over within about 30 s. This was tested.
- This happened once: a "harmless" one-line comment edit made after testing broke `updater.js`. Re-run `node --check` after every edit, however small, right before committing.

## Running and checking

- Node.js 22 or newer, ES modules, **no npm dependencies**. Keep it that way: the studio PC runs straight from a `git clone`, with no install or build step.
- ffmpeg is optional. Without it WAV files still get waveforms, clips and previews. ffmpeg isn't installed on the user's PC; to test with it, point `ffmpegPath` at a copy (e.g. from gyan.dev).
  - Tested with it: 24-bit/48 kHz WAV gives a 24-bit FLAC hi-fi copy, a 256k AAC standard copy and an AAC preview.
  - Still untested: video (1080p copies, posters, video clips) and real phone footage.
- Run a second instance for tests: set `VAULT_PORT` and `VAULT_LIBRARY` (e.g. a scratch folder). First-time setup only works from localhost.
- Before pushing:
  - `node --check` every changed JS file.
  - Start a test instance and exercise the API you changed (sign in, `X-Vault: 1` header on every mutating request).
  - For UI changes, look at the screen. Headless Edge over the DevTools protocol works for screenshots.
- `config.json` is created on first start with defaults: `port 8484`, `host 127.0.0.1` (`0.0.0.0` on the studio PC), `libraryPath ./vault-data`, `ffmpegPath`, `ffprobePath`, `secureCookies false`, `autoUpdate true`, `updateHour 4`.

## Code map

- `server/index.js`: config, routes, static files, CSP, startup and shutdown.
- `server/store.js`: JSON store at `<library>/.vault/db.json`. Atomic writes (temp file, then rename, retried on Windows EPERM/EBUSY), 120 ms debounce, daily backups in `.vault/backups` (last 21). A one-time step on load (`theme.sciFiHeadings`) moved saved designs from the old Shrikhand headings to Oxanium.
- `server/auth.js`: scrypt passwords (10+ chars), `vault_sid` session cookie (HttpOnly, SameSite=Lax, 30 days), login throttling (8 failures per 15 min), roles `infra` and `member`.
- `server/media.js`: library paths, Range streaming, WAV reading, peaks and cutting without ffmpeg.
- `server/jobs.js`: one-at-a-time ffmpeg queue (`process`, `clip`, `preview`, `wave`). Queued jobs resume after a restart.
  - Waveforms: processing writes `derived/<id>/wave.bin` (2000 loudest-sample values, then 2000 average-loudness values, 0-255; `encodeWave` in `media.js`), sets `item.waveAt`, and keeps the 200-value `item.peaks` summary for lists. WAV is read in small windows, so no ffmpeg is needed; other files need ffmpeg.
  - `wave` jobs draw them for older recordings, started at boot for every ready item without `waveAt`. They are background work: other jobs go first, they don't count as busy (`isBusy`, `status().waiting`, so updates and deletes don't wait), and leftovers rerun after a restart. A file that can't be read gets `waveAt: -1`; Reprocess retries.
  - Served at `GET /api/items/:id/wave` (members) and `/fan-media/:id/wave` (fan-visible items only; the fan feed's `wave` field is `waveAt`), both with `?v=<waveAt>`.
- `server/theme.js`: the fan app's design. Font allowlists grouped by style (headings with a Sci-fi group first, body text, dates; headings and dates default to Oxanium, `headingWeight` 400 or 700), palettes, sections, defaults, `sanitizeTheme`. A home section or tab added later is inserted at its default position in older saved designs. The Jam of the Week section is always moved to the top (pinned); App design hides its arrows.
- `server/features.js`: built on the library, registered from `index.js` (`registerFeatures`):
  - Stars and plays, per user: `db.data.personal[userId] = { stars: [ids, newest first], plays: { id: { n, last } } }`. `GET /api/items` returns `mine` for the signed-in user. Routes `PUT /api/me/stars/:id { on }`, `POST /api/me/plays/:id`. The browser counts a play after 30 s of listening (half of shorter recordings); seeking isn't listening (`playCounter` in `public/js/store.js`).
  - Band pages: `db.data.band = { draft, live, publishedAt, publishedBy }`, cleaned by `server/band.js` (`sanitizeBand`: up to 20 sections of type `text` (text, photos, itemId), `people` or `gear` (cards: name, role, text, details, photo)). Photos are `img-<id>.<ext>` in `.vault/brand`, shrunk in the browser to 1600 px before upload (`PUT /api/band/image`). `/fan-media/img/:file` serves a photo publicly only when the published pages show it; signed-in members see draft photos. Unused photos are deleted a day later, on publish or discard.
  - Discover: `db.data.discover = { day (0-6, default 5 Friday), jotw: [{ start, itemId, note, freeWeek }], picks: { userId: { name, list: [{ itemId, note }] } } }`. A week starts on `day` (studio PC local date). Fans see the newest started entry whose recording is on the fan app; an empty week keeps the last one up. `freeWeek` makes that recording count as free (`fanAccess` in `index.js`) for 7 days from its start, never for `off` items. Only this week and later can be changed. Changing `day` moves future weeks to the new day; the current one stays.
  - Deleting a recording removes it from stars, plays, Jam of the Week, picks and Band pages (`forgetItem`).
- `server/news.js` (`registerNews`): the fan app's news feed.
  - `db.data.news = [{ id, text (3000), photos (up to 10 Band-page-style `img-` names), itemId, state: 'draft' | 'live', at, by, createdAt, updatedAt, editedBy }]`. `live` with `at` in the future is scheduled; nothing runs at that time, `GET /api/fan/news` just starts including it. A time already passed or more than a year away is refused.
  - Routes `GET/POST /api/news`, `PATCH/DELETE /api/news/:id` (each answers with the whole list and the server's `now`). Activity entries carry `newsId` (posted, scheduled, taken off).
  - Fans get `{ id, text, photos, at, itemId }`, newest 60, no author. A recording shows only while it's fan-visible; a post left with nothing to show is hidden.
  - Photos: uploaded through `PUT /api/band/image`. `features.addImageUser` makes `cleanImages` keep them and `/fan-media/img/` serve the ones in live posts.
- `server/songs.js` (`registerSongs`, registered before team so tasks can check `getSong`, and before the gallery, so it gets `getPhoto` as a lazy function): the songs the band is writing.
  - `db.data.songs = [{ id, title (unique, 120), stage, bpm (20-400, one decimal, or null), key, meter (40 chars each), docUrl (http(s) only; `https://` added if missing), itemIds (up to 30 recordings), photoIds (up to 60 gallery photos; the first is the cover), notes: [{ id, text (4000), by, at, editedAt }], createdBy, createdAt, updatedAt, updatedBy }]`, `db.data.songsAt`.
  - Stages: idea, writing, arranging, rehearsing, ready, shelved (`STAGES`).
  - Routes `GET/POST /api/songs`, `PATCH/DELETE /api/songs/:id`, `POST /api/songs/:id/notes`, `PATCH/DELETE /api/songs/:id/notes/:nid`; each answers with the whole list. Only a note's author edits it; the author or an infra member deletes it.
  - Activity entries carry `songId` (and `songNoteId` for notes): new song, rename, stage change, doc linked, note.
  - Deleting a song keeps its tasks (they lose `songId`). Deleting a recording unlinks it (`forgetItem`).
  - For the gallery: `addPhotos` (a photo sent from a song's page), `setPhotoSongs` (a photo's songs, set from the photo), `forgetPhoto`.
- `server/gallery.js` (`registerGallery`): the band's photo gallery. Band only: nothing here reaches the fan app.
  - Each photo is a folder `<library>/.vault/photos/<id>/`: `original.<ext>` exactly as sent (JPEG, PNG, WebP, GIF, HEIC, HEIF, AVIF, up to 40 MB; it may hold the camera's location), plus `view.jpg` (2048 px) and `thumb.jpg` (640 px), usually made by the **browser**.
  - **iPhone photos (HEIC/HEIF)** are converted on the studio PC (`server/photo-convert.js`), because computer browsers can't open them. The browser sends the file alone (`convert: true`, one part); so does any photo the browser fails to open. ffmpeg makes `full.jpg` (the whole photo), then `view.jpg` and `thumb.jpg` from it, one photo at a time; the photo gets `jpg: true`, and its download is the JPEG (`/jpeg`), with the iPhone file still at `/original`.
    - Needs ffmpeg 7.1 or later (`ffmpegCanHeic`): iPhones store a photo as a grid of 512-pixel tiles. Tested with gyan.dev 9.1 and real tile-grid HEICs (about 1 s each). Without ffmpeg the upload is refused with a message to re-run the installer.
    - Portrait iPhone photos are stored sideways with an `irot` box. ffmpeg 9.1 turns them itself, even with `-noautorotate`. `heifInfo` reads the box and the stored size (`ispe`): only if the result still has the stored size does the Vault turn it (for older ffmpeg). Tested by adding an irot box to a sample (`heic-rotate.mjs` in the session scratchpad).
    - On the iPhone itself, Safari usually hands over a JPEG already; HEIC mostly arrives from computers.
  - `db.data.photos = [{ id, ext, name, size, w, h, jpg, caption (500), takenOn, by, at, editedAt, editedBy }]`, `db.data.photosAt`. `takenOn` comes from the EXIF date (read in the browser for JPEGs, on the studio PC for converted photos), else the file's date.
  - `POST /api/photos`: one photo per request. The body is original + view + thumb back to back; the `X-Photo` header (URL-encoded JSON) gives `parts` (their lengths), `name`, `type`, `w`, `h`, `takenOn` and an optional `songId`. view and thumb must start like a JPEG. `PATCH /api/photos/:id` (caption, takenOn; anyone), `PUT /api/photos/:id/songs { songIds }`, `DELETE /api/photos/:id` (moves the folder to `.vault/trash/<date> photo-<id>`, takes it off songs). Files: `GET /api/photos/:id/thumb|view` (cached for good), `/jpeg` (converted photos) and `/original` (downloads).
  - Photos one person adds within 15 minutes (to the gallery, or to the same song) make one activity entry: `photos: [ids]`, `photoId`, and `songId` if they went on a song.
- `server/team.js` (`registerTeam`): the band working together.
  - Tasks: `db.data.tasks = [{ id, title, notes, assignees: [userIds], due, itemId, songId, done, doneAt, doneBy, createdBy, createdAt }]`, `db.data.tasksAt` (last change). Routes `GET/POST /api/tasks`, `PATCH/DELETE /api/tasks/:id`; each answers with the whole list plus `users` (id and name only). No assignees means up for grabs. The newest 200 done tasks are kept.
  - Activity entries can carry `momentId`, `note`, `taskId` and `for` (user ids it concerns): `activity(user, text, itemId, more)`. Adding a moment and changing a recording's notes make entries; notes typed by the same person within 30 minutes merge into one. Items track `notesBy`/`notesAt` (`notesByName` in `itemOut`).
  - Notifications: `db.data.personal[userId].seenAt`. `GET /api/items` returns `mine` with `unread`, `openTasks`, `tasksAt`, `songsAt`, `photosAt`, `photoCount` and `activityAt`, so the 20 s poll tells Home, Tasks, Songs and the Gallery when to reload. `POST /api/me/seen { at }`.
- `server/updater.js`: the nightly self-update.
- `server/remote-update.js`: the deploy key and the Send to studio routes (`/api/system/deploy-key`, `/api/update/version`, `/api/update/push`). See step 6 above.
- `tools/send-update.mjs` + `Send to studio.cmd`: the sending side.
- `install-vault.cmd` + `tools/setup.mjs`: the double-click installer and updater for the studio PC.
- `tools/make-package.mjs`: builds the Drive zip.
- `start-vault.cmd`: the windowed launcher loop (pull, run, restart on 75, retry after crashes). It adds the usual Node.js and Git folders to PATH in case PATH is stale. Used on dev PCs, and on the studio PC only if the background task was declined.
- `tools/run-background.mjs`: the background launcher run by the LSD Vault task. Same loop as `start-vault.cmd`. It waits while another copy holds the port, writes `logs\vault.log` (rotated at 5 MB), and sets `safe.directory=*` through `GIT_CONFIG_*` env vars so Git works as SYSTEM in a folder owned by the installer's account.
- `server/util.js`: helpers. `guessDate()` reads the recording date from file or folder names (YYYY-MM-DD, then M-D-YY(YY), then month names; US day-month order).
- `public/js/`: the Vault UI. Plain ES modules, hash routing, no build step.
  - **Never navigate with `location.hash = ...` or plain link navigation.** On the user's phone, probably an iPhone home-screen web app, every hash navigation reloaded the whole page and killed the music. `app.js` intercepts clicks on `a[href^="#/"]`, and code calls `go(hash)` from `ui.js` (`history.pushState` plus a `vault:route` event). Back, Forward and typed addresses still route through `popstate`/`hashchange`. `route()` skips a hash it already drew.
  - `player.js`: one `Audio` for the whole app, so music keeps playing across screens. It saves item, position and queue to `sessionStorage` (`vault.nowPlaying`); after any reload, `restorePlayer()` brings the bar back at the same spot. The position bar is a custom pointer-driven slider (tap or drag, seek on release) with moment dots. The waveform on the item page scrubs the same way.
    - On phones the position bar sits on top of the player, away from the bottom edge. Dragging near the bottom made iPhone Safari slide its own bar in and the screen jump. The shell is `100dvh` and only `#view` scrolls (`body:has(.shell)` doesn't), so Safari's bars stay put. The bottom padding leaves room for the home line (`env(safe-area-inset-bottom)`, which needs `viewport-fit=cover`).
  - **No zoom** (the band asked): both apps set `maximum-scale=1, user-scalable=no`, CSS `touch-action: pan-x pan-y` on `html`, and block Safari's `gesturestart` (iPhones ignore the meta tag for pinching). Keep `touch-action: none` on the scrubbers.
  - `ui.js`: the `html` tagged template escapes every value; nest `html` results or use `raw()` for trusted markup. Also icons, `folderArt` (the drawn folder, colored by CSS `--c`), `dayColor`/`idColor` (one of 8 colors, `[data-c]` in the CSS), toasts, dialogs, `debounce` (with `flush` and `cancel`), `go`.
  - The look (the band asked for it to feel like theirs, not clinical): dark, with the fan app's colors as accents, headings and dates in Oxanium (sci-fi, after the band's logo; the band asked for it in every heading, in both apps) and text in Figtree, all from Google Fonts with system fallbacks. A logo set in App design replaces the rainbow ring in the sidebar and shows in the phone top bar. Lime (`--accent`) stays the color for actions and what's playing.
  - `store.js`: API calls with the `X-Vault: 1` header, shared state (`items`, `folders`, `posts`, `system`), polling (2.5 s while anything processes, otherwise 20 s). `GET /api/items` returns the folders too.
  - `folders.js`: the band's Library folders (`folderOf`, `trail`, `pathName`, `within`, `folderOptions`, `newFolder`, the `pickFolder` dialog). Folders live only in `db.json` (`folders: [{ id, name, parentId, day? }]`, `item.folderId`; null is the top). Files on disk never move.
    - **Session folders** have `day: 'YYYY-MM-DD'`. They show inside that recording session in the Library, hold only recordings from that date, and can't hold folders (the server refuses). `homeFolder(i)` is where a recording shows when browsing (a session folder's recordings show in the folder around it); `sessionFolder(i)` is its session folder, if the dates match. Changing a recording's date takes it out of a session folder (server `homeFor`). `childFolders`, `tree` and the folder menus leave session folders out; `folderOptions(sel, top, day)` and `pickFolder({ day })` add that date's. Folder names only clash within the same parent and session. `sessionFolderDialog` makes or edits one: name plus tick boxes for the session's recordings.
    - Routes: `POST/PATCH/DELETE /api/folders`, `POST /api/library/move`, `PATCH /api/items/:id { folderId }`, upload header `X-Folder-Id`. Deleting a folder moves its contents up one level. Clips follow their recording's folder. The fan API never shows folders.
  - `views/library.js`: `#/library` and `#/library/<folder id>`. Browsing shows a folder's own contents; search and filters look inside every folder below. **Select** mode ticks recordings and folders for **Move to…**.
    - The band's own folders come first (colored tiles), then one card per recording session (date), newest first, with year labels. Each session has its own color from its date, a calendar tile and the title "<Weekday> session". A session opens to show its session folders, then its other recordings; each level is indented with a guide line. An open session has **+ Folder**; a session folder has **Edit**. On a computer, recordings can be dragged onto a folder, or back into their session.
    - Opening and closing is done in place (`setOpen`), remembered in `sessionStorage` (`vault.open`: `s:<date>`, `f:<id>`). `openInLibrary(day, folderId)` opens one for the next visit (the item page's back link uses it). `#/library/<session folder id>` sends you to its session.
    - The list skips a redraw when the markup hasn't changed, so the 20 s poll doesn't swap rows under a finger.
  - **Don't redraw a list with `innerHTML` while someone may be tapping it.** A button replaced between press and release never gets the click. The upload list did this every 200 ms, so the X missed taps. `views/upload.js` now updates rows in place.
  - `views/*.js`: one file per screen. Each view gets a fresh host element and returns `{ destroy() }`. Attach listeners to the view's root, never to `#view`, and remove any `document` or `window` listeners in `destroy`.
  - `views/home.js`: `#/home`, the default screen: a landing page (the band asked for it instead of long lists). A banner (date, greeting, pills for new notifications, your tasks and Jam of the Week, main buttons, and a **Jump back in** card: what's playing, else your last play, else the newest upload), tiles for every screen with a live status line, then two folding cards: **Your stars** and **Notifications** (the rest of the band's activity, with dots for new; marked seen while the card is open). Folded cards are saved in `localStorage` `vault.home.closed.<user id>`. Parts redraw only when their markup changes. Notification links: `#/item/<id>?m=<moment id>` (selects that moment), `?notes=1` (scrolls to the notes), `#/tasks?t=<id>`, `#/news?p=<id>`, `#/songs/<id>?n=<note id>`, `#/gallery?p=<ids, newest first>` (opens the first one still there). The tiles follow the sidebar's order, 4 across on a computer.
  - `views/notes.js`: `#/notes`, Band notes: every moment, recording Notes text and song note, newest first, with search and Everyone/Others/Mine. `bandNotes()` is shared with Home's tile.
  - `share.js`: **Share** (`shareBtn(id)` in `ui.js`, one click handler in `app.js`) on the recording page, the player bar, Jump back in and star rows. Pick members, a message (quick phrases), and "start at" the current position if it's playing. `POST /api/items/:id/share { to, text, t }` makes an activity entry with `share`, `msg`, `t` and `only`: only the sender and those people see it (`/api/activity` and the unread count filter on `visibleTo`). `GET /api/members` gives ids and names.
  - `views/tasks.js` + `tasks.js`: `#/tasks`. Groups: Yours, Up for grabs (with Take it), Everyone else, Done (folded). A Song dropdown (`?song=<id>`, or `-` for tasks with no song) shows when any task has a song. `taskDialog` adds and edits (who, due date, song, a recording). `taskRow` and `taskClick` are shared with the song page. The sidebar shows your open tasks and unread notifications.
  - `views/songs.js` + `songs.js`: `#/songs` and `#/songs/<id>`.
    - The list is a board of stage columns on wide screens (over 1300 px) and a list by stage below that; Shelved is folded.
    - A song's page: stage buttons, Details (BPM with **Tap** tempo, key and time signature with suggestions, the song doc link), Tasks, Recordings (play, link, unlink), Photos and Notes.
    - Photos: **Add photos** opens `pickPhotos` (tick photos from the gallery, or Upload new, which go on the song at once). Photos dropped on the card upload onto the song. The first photo is the cover: it shows in the song's header and as a banner on its card in the list. Open a photo to make it the cover.
    - Details save as you type (debounced, "Saved" note). A field being typed in is never overwritten by the poll; the doc link saves on Enter or leaving the field.
  - `views/band.js`: Band pages editor, draft and Publish like App design, with a phone preview (`/fan/?preview=1#/band`, sent `{ type: 'band' }` messages).
  - `views/discover.js`: Jam of the Week schedule and your top picks. Changes are live at once. Typed notes save quietly (debounced) and are flushed before any button redraws the screen. There is no Publish step: a floating note (`#dsaved`) shows "Saving…" then "Saved. Live on the fan app." Each top pick puts its number and buttons on one line and the recording below (side by side, phones squeezed the title into single words).
  - CSS class names are global: `.fpick*` is the App design font dropdown, `.folder-list`/`.fpick-row` the Move to… dialog. A shared name once broke the font dropdowns.
  - `pickers.js`: `pickRecording` (stars first, searchable) and `uploadImage`.
  - `views/gallery.js` + `photos.js`: `#/gallery` (`?song=<id>` or `-` filters, `?p=` opens a photo). Photos grouped by the month taken; search; Add photos or drop them on the page.
    - `photos.js`: the list (`loadPhotos`, `takePhotos`, emits `photos`), `uploadPhotos` (makes the copies, sends one at a time with XHR for progress; `uploadLine` shows it), `pickPhotos` and `photoViewer` (big photo, arrows, ←/→ keys and swiping; caption and date save as you type; which songs it's on; cover; download the original; delete).
    - Drag and drop: `app.js` sends any file dropped on a screen to Upload. A part of a screen marked `data-own-drop` (the Gallery page, a song's Photos card) handles its own drops, and the "Drop to add to the Vault" cover stays hidden there.
  - The sidebar: Home, Library, Songs, Tasks, Band notes, Gallery, Upload, Publishing, then Fan app (News feed, App design, Band pages, Discover, Open fan app), then Vault (Settings). On phones it's one row that scrolls sideways.
  - Stars: `starBtn(id)` in `ui.js`; one click handler in `app.js` toggles any `[data-star]` and updates every star on screen in place.
  - `views/news.js`: `#/news`, News feed. A composer at the top (text, photos, a recording, Now or Pick a time, Save as draft), then Scheduled, Drafts and On the fan app. Edit loads a post into the composer; a post already live keeps its time (Save changes). It warns when the attached recording is band only.
  - Waveforms: `fan/wave.js` draws them in both apps (the Vault imports `/fan/wave.js`). A detailed outline of the peaks plus a solid body of the average loudness, mirrored, with a left-to-right gradient of the fan app's `accent2` to `accent` (the Vault sets `--wave-1`/`--wave-2` from the published theme in `app.js`). Full color when it isn't playing; once playing, the part still to come is dimmer, with a playhead. Past a fan preview it's grey. `loadWave` fetches `wave.bin` once per visit; the 200-value summary shows until then.
  - `views/design.js`: App design. Draft autosaves; Publish copies draft to live. Font dropdowns load only the sample's letters from Google Fonts (`text=`) and try the highlighted font on in the phone preview.
- `fan/`: the fan app. `fan.js` (screens: Home, Jams, jam page, Discover, Band, Live, Join. Home: the Jam of the Week pinned to the top as a small card (`jotwPin`), then the **News** feed (5 posts, Show more adds cards in place), then the other sections; every date goes through `dateTag()` so it uses the design's date font, `--dates`), `psy.js` (WebGL background with calm mode and reduced-motion support), `fan.css`. Preview mode (`?preview=1`) takes the draft theme from the Vault over `postMessage`, same origin only, and fetches the Band pages draft with `/api/fan/band?draft=1` (only honored for a signed-in member).
  - **← Vault** in the fan app's header shows only when `/api/me` has a signed-in band member (never in preview). It goes back to the Vault screen they were on (`localStorage` `vault.lastScreen`, set on every Vault route). From a home-screen icon the Vault opens the fan app in the same window, so the way back stays in the app.
  - Play and pause update buttons in place (`showPlaying`), and resizing only redraws waveforms. Don't go back to re-rendering the screen on audio events: it would kill a video playing on the Band page.

## Library layout (on the studio PC)

```
<library>/YYYY/YYYY-MM-DD/<original file names>
<library>/.vault/db.json, backups/, derived/<id>/ (listen, hifi, poster, preview, wave.bin), trash/, brand/ (logos, Band page and news photos), photos/<id>/ (the gallery: original, view.jpg, thumb.jpg, full.jpg for converted iPhone photos), incoming/
```

Originals are never changed. Deleting moves the item and its files to `.vault/trash`. The folders band members make in the Library are records in `db.json`, not folders on disk.

## Rules to keep

- Private by default: new items are `off` (band only). The fan API must never expose `off` items. Free items get the standard copy; members and for-sale items get only the preview until fan accounts and payments exist.
- Every mutating request needs `X-Vault: 1` (CSRF). Infra-only routes pass `'infra'` to `route()`. Public routes pass `'none'`.
- Keep the CSP: scripts only from self; styles and fonts only from self and Google Fonts.
- Never let user input reach HTML unescaped, file paths unguarded (`absPath`/`relPath` guard the library), or the theme unsanitized.
- New fonts: add them to the groups in `server/theme.js` and check each name against `https://fonts.googleapis.com/css2?family=Name` (an unknown family returns 400). Body fonts are loaded at weights 400, 600 and 700, date fonts at 400 and 700 (Google Fonts serves what a font has). Leave out color fonts (Nabla, Honk, Bungee Spice): they ignore the theme colors.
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
- Installer download (GitHub route): https://github.com/GhostOfMoria/lsd-vault/releases/latest/download/install-vault.cmd
- Drive zip: `LSD Vault.zip` in the band's Google Drive (link held by the user).
