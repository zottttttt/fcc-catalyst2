@echo off
chcp 65001 > nul

cd /d c:\Users\mzha904\cc_test

if not exist "venv\Scripts\python.exe" (
    echo [ERROR] venv not found. Run "Setup.bat" first.
    pause
    exit /b 1
)

echo Starting Streamlit at http://localhost:8501
echo Press Ctrl+C to stop.
echo.

start "" /b cmd /c "timeout /t 4 >nul && start http://localhost:8501"
venv\Scripts\python.exe -m streamlit run app\main.py --server.port 8501
pause
