@echo off
rem Double-click to start the Love Said Demeter Vault. Close this window to stop it.
rem
rem It keeps itself up to date: before every start it gets the latest code from GitHub, and every night
rem the Vault checks for new code and restarts itself (exit code 75) when nobody is uploading.
rem If the Vault crashes, it starts again after 30 seconds.
title Love Said Demeter Vault
cd /d "%~dp0"
rem Never let git open a sign-in window on an unattended PC.
set GIT_TERMINAL_PROMPT=0
set GCM_INTERACTIVE=never
rem Tells the Vault it may restart itself to install updates: this window brings it back.
set VAULT_LAUNCHER=1
rem Find Node.js and Git in their usual folders too, in case PATH hasn't caught up with a fresh install.
set "PATH=%PATH%;%ProgramFiles%\nodejs;%ProgramFiles%\Git\cmd"

:start
if not exist ".git\" goto run
where git >nul 2>nul
if errorlevel 1 goto run
echo Checking GitHub for updates...
git pull --ff-only --quiet
if errorlevel 1 echo Couldn't get updates right now. Starting the version already here.

:run
node server\index.js
set code=%errorlevel%
if "%code%"=="75" (
  echo.
  echo Installing an update...
  goto start
)
if "%code%"=="0" goto stopped
echo.
echo The Vault stopped unexpectedly. It will start again in 30 seconds. Close this window to keep it stopped.
rem ping waits without needing a keyboard, so this also works when Task Scheduler runs it in the background.
ping -n 31 127.0.0.1 >nul
goto start

:stopped
echo.
echo The Vault has stopped. Press any key to close this window.
pause >nul
