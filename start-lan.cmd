@echo off
setlocal
cd /d "%~dp0"

if not exist ".next\BUILD_ID" (
  echo No production build found; building first...
  call npm run build
  if errorlevel 1 goto :failed
)

echo.
echo Starting Touhou Cards on the LAN...
echo Keep this window open while other devices are playing.
echo.
node scripts\lan-server.mjs

echo.
echo The LAN server has stopped.
pause
exit /b 0

:failed
echo.
echo Build failed. See the messages above.
pause
exit /b 1
