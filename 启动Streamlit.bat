@echo off
chcp 65001 > nul
title FCC Catalyst Platform (Streamlit)
echo ============================================
echo  FCC 催化剂产率预测平台 - Streamlit 界面
echo ============================================
echo.

cd /d c:\Users\mzha904\cc_test

REM ── 自动寻找 Python ───────────────────────────────────
set PYTHON=

if exist "venv\Scripts\python.exe" (
    set PYTHON=venv\Scripts\python.exe
    echo [OK] 使用本地虚拟环境 venv\
    goto :found_python
)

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
"%PYTHON%" -c "import streamlit, xgboost, pandas" >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] 缺少必要依赖，请先运行 "安装环境.bat"
    pause
    exit /b 1
)

REM ── 清理端口 8501 ────────────────────────────────────
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8501 ^| findstr LISTENING 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)

echo.
echo 服务启动中... 浏览器将自动打开 http://localhost:8501
echo 按 Ctrl+C 停止服务
echo.

"%PYTHON%" -m streamlit run app\main.py --server.port 8501
pause
