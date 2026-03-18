# -*- coding: utf-8 -*-
"""
FCC 催化剂平台 - 合作方版启动器
由 PyInstaller 打包为 EXE，双击后自动打开浏览器进入预测界面。
"""

import sys
import os
import threading
import time
import webbrowser
from pathlib import Path


def get_base() -> Path:
    """获取资源根目录（PyInstaller 打包后为 _MEIPASS，开发模式为脚本目录）"""
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS)
    return Path(__file__).parent


def open_browser():
    """延迟 5 秒后自动打开浏览器"""
    time.sleep(5)
    webbrowser.open("http://localhost:8501")


def main():
    base = get_base()

    # 告诉 config.py 根目录在哪里（models/ 也在这里）
    os.environ["FCC_ROOT"] = str(base)

    # 把 app_collab 加入模块搜索路径
    app_dir = str(base / "app_collab")
    if app_dir not in sys.path:
        sys.path.insert(0, app_dir)

    app_main = str(base / "app_collab" / "main.py")

    # 后台线程：等待 Streamlit 启动后自动打开浏览器
    t = threading.Thread(target=open_browser, daemon=True)
    t.start()

    # 启动 Streamlit
    from streamlit.web import cli as stcli

    sys.argv = [
        "streamlit",
        "run",
        app_main,
        "--server.port=8501",
        "--server.headless=true",
        "--global.developmentMode=false",
    ]
    stcli.main()


if __name__ == "__main__":
    main()
