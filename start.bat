@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo  Twitch Emote Bar - install
echo ============================================
echo.
echo 1. Chrome will open the extensions page.
echo 2. Turn on "Developer mode" (top right).
echo 3. Click "Load unpacked".
echo 4. Select this folder:
echo    %CD%
echo 5. Open twitch.tv — the bar sits above chat.
echo.
explorer.exe "%CD%"

start "" chrome.exe "chrome://extensions/"
if errorlevel 1 start "" msedge.exe "edge://extensions/"

echo Done. You can close this window.
pause
