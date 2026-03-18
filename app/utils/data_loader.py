# -*- coding: utf-8 -*-
"""
数据加载模块：读取 ml_A_all.xlsx，返回预处理后的特征和目标
使用 @st.cache_data 避免重复读取 Excel
"""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pandas as pd
import streamlit as st
from sklearn.preprocessing import LabelEncoder
from config import DATA_PATH, COMP_PREFIXES, OIL_COL


def _get_col_prefix(col_name: str) -> str:
    """从列名中提取前缀，如 'M1-1_S-1土' → 'M1-1'"""
    return col_name.split("_")[0]


def is_comp_col(col_name: str) -> bool:
    """判断是否为配方类特征列（NaN→0）"""
    return _get_col_prefix(col_name) in COMP_PREFIXES


@st.cache_data(show_spinner="正在加载训练数据...")
def load_training_data():
    """
    读取 ml_A_all.xlsx，返回 (X_df, Y_df, le, oil_classes, feature_cols, target_cols)
    - X_df: 已预处理的特征 DataFrame（组成列NaN→0，oil已编码）
    - Y_df: 目标变量 DataFrame
    - le: 已拟合的 LabelEncoder（用于推理时编码）
    - oil_classes: 原料油类别列表
    - feature_cols: 特征列名列表（顺序与训练时一致）
    - target_cols: 目标列名列表
    """
    df = pd.read_excel(str(DATA_PATH), sheet_name="ML_data", engine="openpyxl")

    # 分离特征列和目标列（与 train_xgb_lgb.py 逻辑一致）
    target_cols  = [c for c in df.columns if c.startswith("C")]
    feature_cols = [c for c in df.columns if not c.startswith("C")]

    X = df[feature_cols].copy()
    Y = df[target_cols].copy()

    # 配方列 NaN → 0（未添加该组分 = 0，符合催化剂配方逻辑）
    for col in feature_cols:
        if is_comp_col(col) and col in X.columns:
            X[col] = X[col].fillna(0.0)

    # 编码原料油
    le = LabelEncoder()
    X[OIL_COL] = X[OIL_COL].fillna("未知")
    X[OIL_COL] = le.fit_transform(X[OIL_COL])

    oil_classes = le.classes_.tolist()
    return X, Y, le, oil_classes, feature_cols, target_cols


def add_engineered_features(X: pd.DataFrame) -> pd.DataFrame:
    """
    添加派生特征以提升部分目标（尤其是焦炭 C1）的预测精度。
    所有派生列名以 'EF_' 开头，仅在原始列存在时才添加。
    训练和推理侧必须统一调用此函数以保持特征一致。
    """
    X = X.copy()

    t1_col = "T1_反应温度"
    t2_col = "T2_剂油比"

    # T1 × T2：温度与剂油比的交互项（对焦炭、转化率影响显著）
    if t1_col in X.columns and t2_col in X.columns:
        X["EF_T1xT2"] = X[t1_col] * X[t2_col]

    # 分子筛总量 Z_total = Z1 + Z2 + ... + Z13
    z_cols = [c for c in X.columns if c.split("_")[0].startswith("Z") and
              c.split("_")[0][1:].isdigit()]
    if z_cols:
        X["EF_Z_total"] = X[z_cols].fillna(0).sum(axis=1)

    # 稀土总量 RE_total = FM7 + FM8（对焦炭和汽油选择性影响显著）
    re_cols = [c for c in X.columns if c.startswith("FM7_") or c.startswith("FM8_")]
    if re_cols:
        X["EF_RE_total"] = X[re_cols].fillna(0).sum(axis=1)

    # 稀土/分子筛比（催化活性与选择性的近似指标）
    if "EF_RE_total" in X.columns and "EF_Z_total" in X.columns:
        X["EF_RE_Z_ratio"] = X["EF_RE_total"] / (X["EF_Z_total"] + 1e-6)

    return X


def get_feature_groups(feature_cols: list) -> dict:
    """
    将特征列按组分类，返回 {组名: [列名列表]}
    组名：M, FM, Z, FZ, L, T, oil
    """
    from config import GROUP_PREFIXES, L_PREFIXES, T_COLS, OIL_COL
    groups = {g: [] for g in ["M", "FM", "Z", "FZ", "L", "T", "oil"]}

    for col in feature_cols:
        if col == OIL_COL:
            groups["oil"].append(col)
        elif col in T_COLS:
            groups["T"].append(col)
        else:
            prefix = _get_col_prefix(col)
            matched = False
            for group_name, prefixes in GROUP_PREFIXES.items():
                if prefix in prefixes:
                    groups[group_name].append(col)
                    matched = True
                    break
            if not matched and prefix in L_PREFIXES:
                groups["L"].append(col)

    return groups


def get_data_bounds(X: pd.DataFrame, feature_cols: list) -> dict:
    """
    从训练数据中推导各特征的实际范围，用于 UI 输入限制
    返回 {列名: (min, max, median)}
    """
    bounds = {}
    for col in feature_cols:
        col_data = X[col].dropna()
        if len(col_data) == 0:
            bounds[col] = (0.0, 100.0, 0.0)
        else:
            bounds[col] = (
                float(col_data.min()),
                float(col_data.max()),
                float(col_data.median()),
            )
    return bounds
