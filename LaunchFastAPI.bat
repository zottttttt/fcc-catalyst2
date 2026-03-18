@echo off
chcp 65001 > nul

cd /d c:\Users\mzha904\cc_test

if not exist "venv\Scripts\python.exe" (
    echo [ERROR] venv not found. Run "Setup.bat" first.
    pause
    exit /b 1
)

echo Killing any process on port 8000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING 2^>nul') do taskkill /F /PID %%a >nul 2>&1

echo Starting FastAPI at http://localhost:8000
echo Press Ctrl+C to stop.
echo.

start "" /b cmd /c "timeout /t 4 >nul && start http://localhost:8000"
venv\Scripts\python.exe -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
pause
