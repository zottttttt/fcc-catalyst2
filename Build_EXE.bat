@echo off
chcp 65001 > nul
cd /d c:\Users\mzha904\cc_test

echo === FCC Platform - Build Collaborator EXE ===
echo.

REM Check venv
if not exist "venv\Scripts\python.exe" (
    echo [ERROR] venv not found. Run Setup.bat first.
    pause
    exit /b 1
)

REM Check trained models
if not exist "models\training_meta.json" (
    echo [ERROR] No trained models found.
    echo Please train the model first before building the EXE.
    pause
    exit /b 1
)

echo [OK] Models found.
echo.

REM Step 1: Prepare app_collab directory
echo [1/4] Preparing app_collab directory...
venv\Scripts\python.exe prepare_collab.py
if errorlevel 1 (
    echo [ERROR] Failed to prepare app_collab.
    pause
    exit /b 1
)
echo.

REM Step 2: Install PyInstaller if needed
echo [2/4] Checking PyInstaller...
venv\Scripts\python.exe -c "import PyInstaller" 2>nul
if errorlevel 1 (
    echo Installing PyInstaller...
    venv\Scripts\pip.exe install pyinstaller --quiet
    if errorlevel 1 (
        echo [ERROR] Failed to install PyInstaller.
        rmdir /s /q "app_collab" 2>nul
        pause
        exit /b 1
    )
)
echo [OK] PyInstaller ready.
echo.

REM Step 3: Build EXE
echo [3/4] Building EXE (this takes 3-5 minutes)...
echo.
venv\Scripts\python.exe -m PyInstaller collab.spec --clean --noconfirm

if errorlevel 1 (
    echo.
    echo [ERROR] Build failed. Check the error messages above.
    rmdir /s /q "app_collab" 2>nul
    pause
    exit /b 1
)

REM Step 4: Clean up
echo.
echo [4/4] Cleaning up...
rmdir /s /q "app_collab" 2>nul
rmdir /s /q "build" 2>nul

echo.
echo ============================================================
echo  Build complete!
echo.
echo  Output: dist\FCC
echo.
echo  Next steps:
echo  1. Compress dist\FCC into a ZIP file
echo  2. Send the ZIP to your collaborators
echo  3. They extract it and double-click FCC.exe
echo ============================================================
echo.
pause
