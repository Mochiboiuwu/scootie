@echo off
title Scootie
cd /d "%~dp0"

echo.
echo   SCOOTIE
echo   =======
echo.

where npm >nul 2>nul
if errorlevel 1 (
  echo   Node.js ist nicht installiert.
  echo.
  echo   Hol es dir hier:  https://nodejs.org
  echo   Die LTS-Version reicht. Danach diese Datei nochmal starten.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo   Erster Start - Bausteine werden installiert.
  echo   Das dauert ein bis zwei Minuten, aber nur dieses eine Mal.
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   Installation fehlgeschlagen. Siehe Meldung oben.
    echo.
    pause
    exit /b 1
  )
  echo.
)

echo   Server startet. Der Browser oeffnet sich gleich von selbst.
echo   Falls nicht:  http://localhost:5173
echo.
echo   ZUM BEENDEN: dieses Fenster schliessen.
echo   Solange es offen ist, laeuft das Spiel.
echo.

call npm run dev

echo.
echo   Server beendet.
pause
