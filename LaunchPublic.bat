@echo off
chcp 65001 > nul
cd /d c:\Users\mzha904\cc_test

echo === FCC Platform - Public Launch ===
echo.

if not exist "venv\Scripts\python.exe" (
    echo [ERROR] venv not found. Run "Setup.bat" first.
    pause
    exit /b 1
)

if not exist "cloudflared.exe" (
    echo [ERROR] cloudflared.exe not found. Run "InstallCloudflared.bat" first.
    pause
    exit /b 1
)

echo [1/2] Starting Streamlit in background...
start "Streamlit" /min venv\Scripts\python.exe -m streamlit run app\main.py --server.port 8501 --server.headless true

echo Waiting for Streamlit to start...
timeout /t 5 > nul

echo [2/2] Starting Cloudflare Tunnel...
echo.
echo ============================================================
echo  Look for a line like:
echo  https://xxxx-xxxx-xxxx.trycloudflare.com
echo  ---> Copy that URL and share it with your collaborators!
echo ============================================================
echo.

cloudflared.exe tunnel --url http://localhost:8501
pause
