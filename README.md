# Love Said Demeter Vault

The band's private home for audio and video. It runs on the studio PC.

- **Library:** every recording, sorted by recording date. Listen, mark moments, add notes and tags.
- **Upload:** drag in files or whole folders. The recording date is read from names like `2026-11-03`.
- **Fan app control:** choose who hears each recording on the fan app: Band only (the default), Free, Members or For sale.
- **Publishing:** prepare posts for YouTube, TikTok, Instagram and Facebook, and keep track of where each one went.
- **App design:** fonts, colors, background and home screen layout for the fan app, with a live phone preview.
- **Hi-fi:** keeps every original untouched and makes a lossless FLAC copy of each WAV and a 1080p copy of each video for members. Smaller copies are made for phones and free listeners.

Nothing to install from npm. It needs Node.js 22 or newer, and ffmpeg for the full feature set.

## Setting up the studio PC

These steps are for the two infrastructure members. Open **PowerShell** on the studio PC for the commands.

1. **Install Node.js, ffmpeg and Git.**
   ```
   winget install OpenJS.NodeJS.LTS
   winget install Gyan.FFmpeg
   winget install Git.Git
   ```
   Close PowerShell and open it again so all three are found.
2. **Download the Vault from GitHub.** The repository is private, so the person doing this needs a GitHub account that has been invited to it.
   ```
   git clone https://github.com/GhostOfMoria/lsd-vault "C:\LSD Vault"
   ```
   A browser window asks you to sign in to GitHub the first time. Windows remembers the sign-in, so the nightly updates work on their own after that.
3. **Choose where the library lives.** Use the biggest drive, ideally one used only for this. Open `config.json` (it's created on the first start) and set, for example:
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
   `"host": "0.0.0.0"` lets phones and laptops on the studio network open the Vault. Leave it as `"127.0.0.1"` to allow only the PC itself.
4. **Start it.** Double-click `start-vault.cmd`. Always start it this way: the window is what brings the Vault back after an update or a crash. When Windows asks about the firewall, allow **private networks** only.
5. **Create the first account** on the studio PC itself at `http://localhost:8484`. For safety, first-time setup only works on the PC itself. Then add the rest of the band in **Settings**.

### Updates install themselves

Nobody has to do anything at the studio when the code changes.

- Every night at 4 AM (`updateHour` in `config.json`), the Vault checks GitHub for new code. If there is some, it waits until nothing is uploading or processing, then restarts itself on the new version. It takes a few seconds.
- `start-vault.cmd` also gets the latest code every time it starts, so a restart of the PC picks up updates too.
- If the Vault ever crashes, `start-vault.cmd` starts it again after 30 seconds.
- An infrastructure member can install an update right away from **Settings → Updates → Check now**. Settings also shows which version is running.
- Updates never touch recordings, accounts or settings: those live in the library folder and `config.json`, which aren't part of the code.
- To stop automatic updates, set `"autoUpdate": false` in `config.json`.

### Listening from home: Tailscale

Tailscale is a free private network for up to 6 people. Only devices you approve can join, and nothing is opened to the internet.

1. Install Tailscale on the studio PC and sign in.
2. Each band member installs Tailscale on their phone or laptop and joins the same network.
3. The Vault's **Settings → Connecting from other devices** shows the address to use (it starts with `http://100.`).

Don't use router port-forwarding or a public tunnel for the Vault. It's the band's private archive.

### Start the Vault when the PC starts

1. Open **Task Scheduler** and choose **Create Task**.
2. On the **General** tab, check **Run whether user is logged on or not**.
3. On the **Triggers** tab, add **At startup**.
4. On the **Actions** tab, set the program to `C:\LSD Vault\start-vault.cmd` and set **Start in** to `C:\LSD Vault`.
5. In **Power & sleep** settings, set the PC to never sleep while plugged in.

### Backups

- The library folder holds everything: recordings sorted by date, plus the Vault's records in `.vault\db.json`.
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
  - `updater.js`: the nightly self-update.
- `public/`: the Vault's screens. Plain JavaScript modules, no build step.
- `fan/`: the fan app. It reads `/api/fan/feed` and `/api/fan/theme`.
- Develop on your own computer: double-click `start-vault.cmd` and open `http://localhost:8484`. Your test library goes in `vault-data`, which is never uploaded to GitHub.
- Push to `main` on GitHub and the studio PC installs it that night, or right away with **Check now**. Only push code that runs: test it locally first.
- Test on another port and library with `VAULT_PORT` and `VAULT_LIBRARY`.
