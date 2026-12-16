# Love Said Demeter Vault

The band's private home for audio and video. It runs on the studio PC.

- **Home:** each band member's own page. Tap the star next to any recording (in the Library, on its page, or on the player bar) and it collects here, ready to play. Home also shows what you played lately and most, the newest uploads, and what fans see this week. Stars and plays are yours alone.
- **Library:** every recording, sorted by recording date. Listen, mark moments, add notes and tags. Make your own folders (folders inside folders work too) and move recordings into them: press **Select**, tick recordings, then **Move to…**. Deleting a folder never deletes recordings; what was inside moves up one level. These folders exist only in the Vault: the files on the studio PC stay in their date folders.
- **Upload:** drag in files or whole folders. The recording date is read from names like `2026-11-03`. Pick a folder under **Put new uploads in**, or start from a folder's **Add recordings** button. The X on an upload stops it at once.
- **Fan app control:** choose who hears each recording on the fan app: Band only (the default), Free, Members or For sale.
- **Publishing:** prepare posts for YouTube, TikTok, Instagram and Facebook, and keep track of where each one went.
- **App design:** fonts, colors, background and home screen layout for the fan app, with a live phone preview.
- **Band pages:** what fans read in the fan app's Band tab: the band's story, who plays what (with photos and each person's gear), gear, a studio tour, and any section you add. Sections can hold photos and a recording or video. Saves as a draft; fans see it when you press **Publish**.
- **Discover:** the fan app's Discover tab. Line up a **Jam of the Week** for the weeks ahead (a new one every Friday, or another day you pick), with a note for fans. You can make it free for everyone during its week. Each member also chooses up to 10 **top picks**. These show on the fan app right away. Band-only recordings never show to fans, and the Vault warns you when you pick one.
- **Hi-fi:** keeps every original untouched and makes a lossless FLAC copy of each WAV and a 1080p copy of each video for members. Smaller copies are made for phones and free listeners.

Nothing to install from npm. It needs Node.js 22 or newer, and ffmpeg for the full feature set.

## Setting up the studio PC

No typing needed. It takes about 10 minutes. There are two ways to get the Vault:

- **From the band's Google Drive (works when GitHub is blocked, for example behind a VPN):** download `LSD Vault.zip`, right-click it, choose **Extract All**, and double-click `install-vault.cmd` in the extracted folder. Updates come the same way: download the newest zip and run its `install-vault.cmd`. It switches the running Vault to the new version in seconds and asks nothing.
- **From GitHub:** download https://github.com/GhostOfMoria/lsd-vault/releases/latest/download/install-vault.cmd and double-click it. That Vault then updates itself every night.

Then:

1. If the browser warns about the file, choose **Keep**.
2. **Run it.** If Windows says "Windows protected your PC", click **More info**, then **Run anyway**. Then answer its questions:
   - Click **Yes** when Windows asks to allow changes. That's the tools installing.
   - Pick the drive for the recordings: the one with the most room. Press Enter to take the suggestion.
   - Press Enter (yes) to run the Vault in the background, keep the PC awake, and install Tailscale.
   - When Windows asks "Do you want to allow this app to make changes to your device?", click **Yes**. That's the Vault being set to start with the PC.
3. **Create the first account** in the browser window that opens. For safety, this only works on the studio PC itself. Then add the rest of the band in **Settings**.
4. **Sign in to Tailscale** from its icon near the clock, and invite the band (see below).

The installer puts the Vault in `C:\LSD Vault` and adds an **LSD Vault** icon to the desktop. The Vault then runs in the background whenever the PC is on: it starts when the PC turns on, even before anyone signs in, and it has no window, so nobody can close it by accident. Running the installer again is safe: it keeps the settings and recordings.

If the "allow changes" question is answered **No**, the Vault starts in a window when someone signs in to Windows instead. Keep that window open (minimizing is fine). Run the installer again any time to switch to the background.

### What the installer does

`install-vault.cmd` installs Node.js with winget, from nodejs.org.
- **Next to the Vault's files (the Drive zip):** it copies them into `C:\LSD Vault`. Settings, recordings and ffmpeg there are never touched.
- **On its own:** it installs Git and runs `git clone` into `C:\LSD Vault`.

It then runs `tools\setup.mjs`, which:
- removes Windows' "downloaded from the internet" marks, so starting the Vault never stops on a security prompt;
- downloads ffmpeg from gyan.dev (not GitHub) into `C:\LSD Vault\ffmpeg`;
- writes `config.json`;
- sets up the background Vault (one "allow changes" click): a task named **LSD Vault** in Windows Task Scheduler that runs `tools\run-background.mjs` as the SYSTEM account when the PC starts, plus a firewall rule that lets only the studio network and Tailscale reach the Vault's port. It notes this in `background.json`. If that's declined, it adds `Love Said Demeter Vault.cmd` to the Windows Startup folder instead;
- sets the PC never to sleep while plugged in;
- offers to install Tailscale;
- starts the Vault. If it's already running, it drops `restart.flag`, and the Vault restarts onto the new files once nothing is uploading or processing. A Vault still running in a window from before is handed over to the background.

When the Vault is already set up, the installer keeps every earlier answer and asks nothing, so an update is just a double-click. An older install that starts in a window at sign-in is moved to the background on its next update, after the one "allow changes" click.

To change settings by hand, edit `config.json`, for example:
   ```json
   {
     "port": 8484,
     "host": "0.0.0.0",
     "libraryPath": "D:\\LSD Vault Library",
     "ffmpegPath": "",
     "ffprobePath": "",
     "secureCookies": false,
     "autoUpdate": true,
     "updateHour": 4
   }
   ```
`"host": "0.0.0.0"` lets phones and laptops on the studio network open the Vault. `"127.0.0.1"` allows only the PC itself. Restart the Vault after changing it.

### The background Vault

- It has no window. Everything it prints goes to `C:\LSD Vault\logs\vault.log`; the one before is kept as `vault.old.log`.
- It does what `start-vault.cmd` does: gets updates before each start (GitHub installs), restarts right after an update, and starts again 30 seconds after a crash.
- To stop it: open **Task Scheduler**, find **LSD Vault** in the Task Scheduler Library, and click **End**. **Disable** keeps it from starting with the PC. **Run** starts it again. Restarting the PC also starts it.
- Don't start a second copy with `start-vault.cmd` while it runs: the second one waits for the port and takes over only when the first stops.

Without the background task, always start the Vault with `start-vault.cmd`, never by running `node` yourself: its window is what brings the Vault back after an update or a crash.

### Updates install themselves (GitHub installs)

Nobody has to do anything at the studio when the code changes. (A Vault installed from the Drive zip updates from a newer zip instead, as described above. Settings → Updates says which kind it is.)

- Every night at 4 AM (`updateHour` in `config.json`), the Vault checks GitHub for new code. If there is some, it waits until nothing is uploading or processing, then restarts itself on the new version. It takes a few seconds.
- The Vault also gets the latest code every time it starts, so a restart of the PC picks up updates too.
- If the Vault ever crashes, it starts again after 30 seconds.
- An infrastructure member can install an update right away from **Settings → Updates → Check now**. Settings also shows which version is running.
- Updates never touch recordings, accounts or settings: those live in the library folder and `config.json`, which aren't part of the code.
- To stop automatic updates, set `"autoUpdate": false` in `config.json`.

### Listening from home: Tailscale

Tailscale is a free private network for up to 6 people. Only devices you approve can join, and nothing is opened to the internet.

1. Install Tailscale on the studio PC and sign in.
2. Each band member installs Tailscale on their phone or laptop and joins the same network.
3. The Vault's **Settings → Connecting from other devices** shows the address to use (it starts with `http://100.`).

Don't use router port-forwarding or a public tunnel for the Vault. It's the band's private archive.

### Backups

- The library folder holds everything: recordings sorted by date, plus the Vault's records in `.vault\db.json` (including the band's Library folders).
- The Vault keeps a daily copy of its records in `.vault\backups` (the last 21 days).
- Copy the whole library folder to an external drive regularly. Windows **File History** can do it automatically.
- Deleted items go to `.vault\trash` with their files. Nothing is erased.

## What each recording gets

| | Kept | Hi-fi (members) | Standard (phones, free listeners) |
|---|---|---|---|
| Audio from the interface (WAV/AIFF) | Original, untouched | FLAC, lossless, same bit depth and sample rate | AAC 256 kb/s |
| FLAC, MP3, M4A | Original | The original | AAC 256 kb/s for FLAC |
| Phone video (often 4K HEVC) | Original, untouched | 1080p H.264, near-lossless (CRF 18), AAC 320 kb/s | 720p |

Without ffmpeg, WAV files still get waveforms, lengths, clips and fan previews. Everything else plays as the original if the browser can.

## Not built yet

- Fan accounts, memberships and payments (Helcim). Until then the fan app plays only free recordings and previews.
- Serving the fan app to the public. The plan is to keep the studio PC private and copy published files to Cloudflare R2, which has no bandwidth charges, with the fan app on Cloudflare Pages.
- One-click posting to YouTube, TikTok, Instagram and Facebook. Each platform has to review the app first.
- Live streaming.
- Replacing a phone video's sound with the audio-interface recording from the same session.

## For developers

- `server/`: Node.js with no dependencies.
  - `index.js`: routes.
  - `jobs.js`: ffmpeg processing.
  - `media.js`: files, streaming and WAV tools.
  - `store.js`: JSON records.
  - `auth.js`: accounts.
  - `theme.js`: fan app design, including the font lists.
  - `features.js`: stars and plays, Band pages, Jam of the Week and top picks (`band.js` checks the Band pages).
  - `updater.js`: the nightly self-update.
- `public/`: the Vault's screens. Plain JavaScript modules, no build step.
- `fan/`: the fan app. It reads `/api/fan/feed`, `/api/fan/theme`, `/api/fan/band` and `/api/fan/discover`.
- Develop on your own computer: double-click `start-vault.cmd` and open `http://localhost:8484`. Your test library goes in `vault-data`, which is never uploaded to GitHub.
- Push to `main` on GitHub and the studio PC installs it that night, or right away with **Check now**. Only push code that runs: test it locally first.
- Test on another port and library with `VAULT_PORT` and `VAULT_LIBRARY`.
