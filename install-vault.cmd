@echo off
rem Double-click to install the Love Said Demeter Vault on the studio PC. Safe to run again:
rem it skips what's already done and keeps the existing settings and recordings.
rem
rem Step 1 installs Node.js, Git and ffmpeg with winget. Step 2 downloads the Vault from GitHub.
rem Step 3 runs tools\setup.mjs, which asks where recordings go, sets the Vault to start with Windows and starts it.
rem
rem Testing: VAULT_SETUP_TEST=1 skips installs and pauses; VAULT_INSTALL_DIR and VAULT_REPO override the defaults.
setlocal EnableExtensions
title Install the Love Said Demeter Vault
set "REPO=https://github.com/GhostOfMoria/lsd-vault"
set "APPDIR=C:\LSD Vault"
if defined VAULT_REPO set "REPO=%VAULT_REPO%"
if defined VAULT_INSTALL_DIR set "APPDIR=%VAULT_INSTALL_DIR%"
set "PAUSE=pause"
if defined VAULT_SETUP_TEST set "PAUSE=rem"

echo.
echo   ==============================================
echo    Love Said Demeter Vault: installer
echo   ==============================================
echo.
echo   This sets up the band's Vault on this PC. It takes about 10 minutes.
echo.
echo     1. Installs the free tools the Vault needs: Node.js, Git and ffmpeg
echo     2. Downloads the Vault into %APPDIR%
echo     3. Asks where to keep the recordings, then starts the Vault
echo.
echo   If Windows asks "Do you want to allow this app to make changes?", click Yes.
echo.
%PAUSE%

echo.
echo   ---- Step 1 of 3: tools -------------------------
echo.
where winget >nul 2>nul
if errorlevel 1 goto no_winget
call :need node OpenJS.NodeJS.LTS "%ProgramFiles%\nodejs" Node.js
if errorlevel 1 goto tool_failed
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if not errorlevel 1 goto node_ok
echo   Node.js on this PC is too old. Updating it...
if not defined VAULT_SETUP_TEST winget upgrade --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto node_old
:node_ok
call :need git Git.Git "%ProgramFiles%\Git\cmd" Git
if errorlevel 1 goto tool_failed
call :need ffmpeg Gyan.FFmpeg "%LOCALAPPDATA%\Microsoft\WinGet\Links" ffmpeg
if errorlevel 1 echo   ffmpeg didn't install. The Vault still works. Hi-fi copies and video tools start once ffmpeg is installed.

echo.
echo   ---- Step 2 of 3: download the Vault ------------
echo.
if exist "%APPDIR%\.git\" goto update_vault
if exist "%APPDIR%\" goto folder_taken
echo   If a GitHub window asks you to sign in, choose "Sign in with your browser"
echo   and use the GitHub account that was invited to the band's repository.
echo.
git clone "%REPO%" "%APPDIR%"
if errorlevel 1 goto clone_failed
goto setup

:update_vault
echo   The Vault is already on this PC. Getting the latest version...
git -C "%APPDIR%" pull --ff-only
if errorlevel 1 echo   Couldn't get the latest version right now. Carrying on with the one already here.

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
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
set "PATH=%~3;%PATH%"
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
if defined VAULT_SETUP_TEST goto need_missing
echo   Installing %4...
winget install --id %2 -e --source winget --silent --accept-package-agreements --accept-source-agreements
where %1 >nul 2>nul
if not errorlevel 1 goto need_have
:need_missing
set "MISSING=%4"
exit /b 1
:need_have
echo   %4 is ready.
exit /b 0

rem ---------- problems ----------

:no_winget
echo   This PC is missing "App Installer", which the installer uses to get the tools.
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
echo   There's already a folder at %APPDIR% that isn't from GitHub.
echo   Rename it or move it somewhere else, then run this installer again.
goto stop

:clone_failed
echo.
echo   The Vault didn't download. Usually this means one of these:
echo     - The GitHub account you signed in with hasn't accepted the invite to the repository yet.
echo       Check that account's email for the invite from GitHub.
echo     - The PC isn't online.
echo   Then run this installer again.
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
