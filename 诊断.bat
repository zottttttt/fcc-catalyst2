@echo off
chcp 65001 > nul
cd /d c:\Users\mzha904\cc_test

echo === Checking Python and packages ===
venv\Scripts\python.exe --version
echo.

echo === Testing imports ===
venv\Scripts\python.exe -c "import fastapi; print('[OK] fastapi', fastapi.__version__)"
venv\Scripts\python.exe -c "import xgboost; print('[OK] xgboost', xgboost.__version__)"
venv\Scripts\python.exe -c "import lightgbm; print('[OK] lightgbm', lightgbm.__version__)"
venv\Scripts\python.exe -c "import streamlit; print('[OK] streamlit', streamlit.__version__)"
venv\Scripts\python.exe -c "import optuna; print('[OK] optuna', optuna.__version__)"
echo.

echo === Testing server.py import ===
venv\Scripts\python.exe -c "import sys; sys.path.insert(0,'app'); import server; print('[OK] server.py loads fine')" 2>&1
echo.

echo === Testing app imports ===
venv\Scripts\python.exe -c "import sys; sys.path.insert(0,'.'); sys.path.insert(0,'app'); from api.routers import train, predict; print('[OK] api routers OK')" 2>&1
echo.

echo === Done. Check any [ERROR] lines above ===
pause
