@echo off
:: ─────────────────────────────────────────────────────────────────
:: serve.bat  —  Start a local HTTP server for Document Analysis Assistant
:: Double-click this file OR run it from a terminal.
:: ─────────────────────────────────────────────────────────────────

echo.
echo  Document Analysis AI Assistant — Local Server
echo  ─────────────────────────────────────────────

:: ── Option 1: Node.js ─────────────────────────────────────────
where node >nul 2>nul
if %ERRORLEVEL%==0 (
    echo  [OK] Node.js found — starting on http://localhost:3000
    echo  Press Ctrl+C to stop.
    echo.
    start "" http://localhost:3000
    npx --yes serve . --listen 3000
    goto :end
)

:: ── Option 2: Python 3 ────────────────────────────────────────
where python >nul 2>nul
if %ERRORLEVEL%==0 (
    python -c "import sys; exit(0 if sys.version_info.major==3 else 1)" >nul 2>nul
    if %ERRORLEVEL%==0 (
        echo  [OK] Python 3 found — starting on http://localhost:3000
        echo  Press Ctrl+C to stop.
        echo.
        start "" http://localhost:3000
        python -m http.server 3000
        goto :end
    )
)

where python3 >nul 2>nul
if %ERRORLEVEL%==0 (
    echo  [OK] Python3 found — starting on http://localhost:3000
    echo  Press Ctrl+C to stop.
    echo.
    start "" http://localhost:3000
    python3 -m http.server 3000
    goto :end
)

:: ── Option 3: PowerShell (always available on Windows) ────────
echo  [OK] Using PowerShell built-in server on http://localhost:3000
echo  Press Ctrl+C to stop.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"

:end
