@echo off
chcp 65001 > nul
title FCC Catalyst Platform (FastAPI)
echo ============================================
echo  FCC 催化剂产率预测平台 - FastAPI 后端
echo ============================================
echo.

cd /d c:\Users\mzha904\cc_test

REM ── 自动寻找 Python ───────────────────────────────────
set PYTHON=

REM 1. 优先使用本地虚拟环境（由 安装环境.bat 创建）
if exist "venv\Scripts\python.exe" (
    set PYTHON=venv\Scripts\python.exe
    echo [OK] 使用本地虚拟环境 venv\
    goto :found_python
)

REM 2. 尝试系统 python
where python >nul 2>&1
if %ERRORLEVEL%==0 (
    set PYTHON=python
    echo [OK] 使用系统 Python
    goto :found_python
)

echo.
echo [ERROR] 找不到 Python！请先双击运行 "安装环境.bat"
pause
exit /b 1

:found_python

REM ── 检查关键依赖 ─────────────────────────────────────
"%PYTHON%" -c "import fastapi, xgboost, pandas" >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] 缺少必要依赖，请先运行 "安装环境.bat"
    pause
    exit /b 1
)

REM ── 清理端口 8000 ────────────────────────────────────
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)

REM ── 自动打开浏览器 ───────────────────────────────────
start "" /b cmd /c "timeout /t 3 >nul && start http://localhost:8000"

echo.
echo 服务启动中... 浏览器将自动打开 http://localhost:8000
echo 按 Ctrl+C 停止服务
echo.

"%PYTHON%" -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
pause
