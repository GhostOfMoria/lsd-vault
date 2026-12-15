@echo off
rem Double-click to install or update the Love Said Demeter Vault on the studio PC. Safe to run again:
rem it keeps the existing settings and recordings.
rem
rem Two ways it gets the Vault:
rem  - From a download (the band's Drive zip): this file sits next to the Vault's files. It copies them
rem    into C:\LSD Vault. No GitHub needed. Running the copy from a newer zip installs that update.
rem  - On its own (the GitHub release link): it downloads the Vault with git. The Vault then updates itself nightly.
rem Step 3 runs tools\setup.mjs: recordings drive, ffmpeg (from gyan.dev, not GitHub), start with Windows,
rem Tailscale, then starts the Vault or restarts it on the new files.
rem
rem Testing: VAULT_SETUP_TEST=<folder> skips installs and pauses; VAULT_INSTALL_DIR and VAULT_REPO override the defaults.
setlocal EnableExtensions
title Install the Love Said Demeter Vault
set "REPO=https://github.com/GhostOfMoria/lsd-vault"
set "APPDIR=C:\LSD Vault"
if defined VAULT_REPO set "REPO=%VAULT_REPO%"
if defined VAULT_INSTALL_DIR set "APPDIR=%VAULT_INSTALL_DIR%"
set "PAUSE=pause"
if defined VAULT_SETUP_TEST set "PAUSE=rem"

rem Where this file is, without the trailing backslash.
set "SRC=%~dp0"
set "SRC=%SRC:~0,-1%"
set "MODE=github"
if exist "%SRC%\server\index.js" set "MODE=files"
set "STEP2=Downloads the Vault from GitHub into %APPDIR%"
if "%MODE%"=="files" set "STEP2=Copies the Vault into %APPDIR%"

echo.
echo   ==============================================
echo    Love Said Demeter Vault: installer
echo   ==============================================
echo.
if "%MODE%"=="files" goto intro
if defined VAULT_SETUP_TEST goto intro
rem Opened from inside a zip: Windows ran just this one file from a temporary folder.
echo "%SRC%" | find /i "\AppData\Local\Temp\" >nul
if not errorlevel 1 goto in_zip

:intro
echo   This installs the band's Vault on this PC, or updates it. It takes about 10 minutes.
echo.
echo     1. Installs Node.js, the free tool the Vault runs on
echo     2. %STEP2%
echo     3. Asks where to keep the recordings, then starts the Vault
echo.
echo   If Windows asks "Do you want to allow this app to make changes?", click Yes.
echo.
%PAUSE%

echo.
echo   ---- Step 1 of 3: tools -------------------------
echo.
call :need node OpenJS.NodeJS.LTS "%ProgramFiles%\nodejs" Node.js
if defined NOWINGET goto no_winget
if errorlevel 1 goto tool_failed
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if not errorlevel 1 goto node_ok
echo   Node.js on this PC is too old. Updating it...
if not defined VAULT_SETUP_TEST winget upgrade --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto node_old
:node_ok
if "%MODE%"=="files" goto copy_files
call :need git Git.Git "%ProgramFiles%\Git\cmd" Git
if defined NOWINGET goto no_winget
if errorlevel 1 goto tool_failed

echo.
echo   ---- Step 2 of 3: download the Vault ------------
echo.
if exist "%APPDIR%\.git\" goto update_vault
rem Installed from a download before: keep that copy and carry on.
if exist "%APPDIR%\server\index.js" goto setup
if exist "%APPDIR%\" goto folder_taken
git clone "%REPO%" "%APPDIR%"
if errorlevel 1 goto clone_failed
goto setup

:update_vault
echo   The Vault is already on this PC. Getting the latest version...
git -C "%APPDIR%" pull --ff-only
if errorlevel 1 echo   Couldn't get the latest version right now. Carrying on with the one already here.
goto setup

:copy_files
echo.
echo   ---- Step 2 of 3: copy the Vault ----------------
echo.
if /i "%SRC%"=="%APPDIR%" goto setup
if not exist "%APPDIR%\" goto do_copy
if not exist "%APPDIR%\server\index.js" goto folder_taken
:do_copy
echo   Copying the Vault into %APPDIR%...
rem Settings, recordings and ffmpeg in the destination are never touched.
robocopy "%SRC%" "%APPDIR%" /E /XF config.json restart.flag /XD vault-data .git ffmpeg ffmpeg-download /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto copy_failed
echo   Done.

:setup
echo.
echo   ---- Step 3 of 3: set up -------------------------
node "%APPDIR%\tools\setup.mjs"
if errorlevel 1 goto setup_failed
echo.
%PAUSE%
exit /b 0

rem ---------- helpers ----------

rem :need <command> <winget id> <folder it installs to> <name>
:need
set "NOWINGET="
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
set "PATH=%~3;%PATH%"
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
if defined VAULT_SETUP_TEST goto need_missing
where winget >nul 2>nul
if errorlevel 1 goto need_nowinget
echo   Installing %4...
winget install --id %2 -e --source winget --silent --accept-package-agreements --accept-source-agreements
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
:need_missing
set "MISSING=%4"
exit /b 1
:need_nowinget
set "NOWINGET=1"
exit /b 1
:need_have
echo   %4 is ready.
exit /b 0

rem ---------- problems ----------

:in_zip
echo   This installer was opened from inside the zip, so it can't see the Vault's files.
echo.
echo     1. Close this window.
echo     2. Right-click the zip file and choose "Extract All...", then click Extract.
echo     3. In the folder that opens, double-click install-vault.cmd.
goto stop

:no_winget
echo   This PC is missing "App Installer", which the installer uses to get Node.js.
echo   The Microsoft Store will open on it now. Click Get or Update, then run this installer again.
start "" "ms-windows-store://pdp/?ProductId=9NBLGGH4NNS1"
goto stop

:tool_failed
echo.
echo   %MISSING% didn't install. Check that the PC is online, then run this installer again.
goto stop

:node_old
echo.
echo   Node.js couldn't be updated. Uninstall Node.js in Settings, Apps, then run this installer again.
goto stop

:folder_taken
echo   There's already a folder at %APPDIR% that isn't the Vault.
echo   Rename it or move it somewhere else, then run this installer again.
goto stop

:clone_failed
echo.
echo   The Vault didn't download from GitHub. Check that the PC is online.
echo   If GitHub is blocked on this network, ask for the Vault zip from the band's Drive instead.
goto stop

:copy_failed
echo.
echo   The Vault's files couldn't be copied into %APPDIR%. Close any open Vault files and try again.
goto stop

:setup_failed
echo.
echo   Setup didn't finish. Run this installer again: it carries on from where it stopped.
goto stop

:stop
echo.
echo   Send a photo of this window to whoever looks after the Vault if you get stuck.
%PAUSE%
exit /b 1
