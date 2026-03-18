@echo off
chcp 65001 > nul
cd /d c:\Users\mzha904\cc_test

echo === Downloading cloudflared (one-time setup) ===
echo.

if exist "cloudflared.exe" (
    echo [OK] cloudflared.exe already exists, skipping download.
    goto :done
)

echo Downloading cloudflared.exe from Cloudflare...
powershell -Command "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'cloudflared.exe'"

if exist "cloudflared.exe" (
    echo [OK] cloudflared.exe downloaded successfully.
) else (
    echo [FAIL] Download failed. Please check your internet connection.
    echo You can also download manually from:
    echo   https://github.com/cloudflare/cloudflared/releases/latest
    echo Then place cloudflared.exe in this folder.
    pause
    exit /b 1
)

:done
echo.
echo === Setup complete! ===
echo Now run "LaunchPublic.bat" to start the platform with a public URL.
pause
