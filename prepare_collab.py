# -*- coding: utf-8 -*-
"""
准备合作方版 app_collab/ 目录。
由 Build_EXE.bat 调用，不要直接运行。
"""

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).parent
APP_SRC  = ROOT / "app"
APP_DEST = ROOT / "app_collab"

# ── 复制 app/ → app_collab/ ──────────────────────────────────
if APP_DEST.exists():
    shutil.rmtree(APP_DEST)
shutil.copytree(APP_SRC, APP_DEST)

# ── 删除训练页和密码文件 ──────────────────────────────────────
for remove in [
    APP_DEST / "pages" / "3_训练.py",
    APP_DEST / ".streamlit" / "secrets.toml",
]:
    if remove.exists():
        remove.unlink()

# ── 修改 main.py：去掉训练相关描述 ────────────────────────────
main_path = APP_DEST / "main.py"
text = main_path.read_text(encoding="utf-8")

# 替换功能表格（去掉训练行）
text = text.replace(
    "| **模型训练** | 本地训练/更新 XGBoost 模型 | 首次使用或数据更新后 |\n",
    "",
)

# 替换快速开始说明
old_guide = (
    "1. 首先前往 **「模型训练」** 页面，点击「开始训练」完成模型训练（约需 2-5 分钟）\n"
    "2. 训练完成后，前往 **「产率预测」** 页面输入配方进行预测\n"
    "3. 如需寻找最优配方，使用 **「反向设计」** 页面设置目标并运行优化"
)
new_guide = (
    "1. 前往 **「产率预测」** 页面，输入催化剂配方参数进行预测\n"
    "2. 如需寻找最优配方，使用 **「反向设计」** 页面设置目标并运行优化"
)
text = text.replace(old_guide, new_guide)

main_path.write_text(text, encoding="utf-8")

print("[OK] app_collab prepared successfully.")
