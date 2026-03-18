@echo off
chcp 65001 > nul

cd /d c:\Users\mzha904\cc_test

echo === FCC Platform Setup ===
echo.

if exist "venv\Scripts\python.exe" (
    echo [OK] venv already exists, reinstalling packages...
    goto :install
)

echo [1/3] Creating venv...
py -3 -m venv venv
if errorlevel 1 (
    echo [FAIL] Could not create venv. Check Python is installed.
    echo Run: py -0 to see available versions
    pause
    exit /b 1
)
echo [OK] venv created.

:install
echo [2/3] Upgrading pip...
venv\Scripts\python.exe -m pip install --upgrade pip -q

echo [3/3] Installing packages from requirements.txt...
venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 (
    echo [FAIL] Package install failed. Check network connection.
    pause
    exit /b 1
)

echo.
echo === Setup complete! ===
echo Run "LaunchStreamlit.bat" or "LaunchFastAPI.bat"
pause
