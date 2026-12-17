@echo off
rem Sends the last committed version of the Vault to the studio PC and installs it there.
rem The first time, it asks for the Vault's address and a deploy key (Vault: Settings, Updates).
rem See tools\send-update.mjs.
cd /d "%~dp0"
node tools\send-update.mjs %*
echo.
pause
