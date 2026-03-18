# -*- coding: utf-8 -*-
"""
模型训练管理页面
- 展示当前模型状态（已训练/未训练、R² 表格，含 CV 指标）
- 支持参数配置，一键训练所有 XGBoost + LightGBM 模型
- 支持 Optuna 每目标超参调优（可选）
- 训练完成后自动选最优模型并保存元数据
"""

import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import streamlit as st
import pandas as pd
import numpy as np
import json
from pathlib import Path
from datetime import datetime
from sklearn.model_selection import train_test_split, KFold
from sklearn.metrics import r2_score, mean_absolute_error
from sklearn.preprocessing import LabelEncoder
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor
import optuna
optuna.logging.set_verbosity(optuna.logging.WARNING)

from config import DATA_PATH, MODELS_DIR, PRIORITY_TARGETS, UNRELIABLE_TARGETS, COMP_PREFIXES, OIL_COL, CONSTANT_TARGETS, OUTLIER_SENSITIVE_TARGETS
from model_io import load_meta, save_meta, save_label_encoder, models_trained

st.set_page_config(page_title="模型训练 | FCC 催化剂平台", layout="wide")

# ── 管理员密码保护 ────────────────────────────────────────
def _check_admin() -> bool:
    """验证管理员身份。通过后在 session 中记录，避免每次重复输入。"""
    if st.session_state.get("admin_ok"):
        return True
    st.title("模型训练管理")
    st.warning("此页面仅限管理员使用，请输入密码。")
    pwd = st.text_input("管理员密码", type="password", key="admin_pwd_input")
    if st.button("登录", type="primary"):
        correct = st.secrets.get("admin_password", "")
        if correct and pwd == correct:
            st.session_state.admin_ok = True
            st.rerun()
        else:
            st.error("密码错误，请重试。")
    return False

if not _check_admin():
    st.stop()

st.title("模型训练管理")
st.markdown("在此页面训练 XGBoost + LightGBM 模型，支持 5 折交叉验证和 Optuna 超参调优。")

# ── 当前模型状态 ─────────────────────────────────────────
st.subheader("当前模型状态")

if models_trained():
    meta = load_meta()
    train_time  = meta.get("train_time", "未知")
    n_targets   = len(meta.get("targets", []))
    use_optuna  = meta.get("use_optuna", False)
    best_model_map = meta.get("best_model", {})
    cv_r2_map   = meta.get("cv_r2", {})

    optuna_tag = "（含 Optuna 调优）" if use_optuna else ""
    st.success(f"模型已就绪 {optuna_tag} | 训练时间：{train_time} | 覆盖目标：{n_targets} 个")

    r2_data  = meta.get("r2", {})
    mae_data = meta.get("mae", {})
    if r2_data:
        rows = []
        for t, r2 in sorted(r2_data.items(), key=lambda x: -x[1]):
            flag = ""
            if t in UNRELIABLE_TARGETS:
                flag = "⚠️ 低可信"
            elif t in PRIORITY_TARGETS:
                flag = "⭐ 核心"

            cv_info = cv_r2_map.get(t, {})
            rows.append({
                "目标变量":   t,
                "R²（最优）": round(r2, 4),
                "MAE":        round(mae_data.get(t, 0), 4),
                "CV XGB":     f"{cv_info.get('xgb_mean', '-'):.4f}±{cv_info.get('xgb_std', 0):.4f}" if cv_info else "—",
                "CV LGB":     f"{cv_info.get('lgb_mean', '-'):.4f}±{cv_info.get('lgb_std', 0):.4f}" if cv_info else "—",
                "最佳模型":   best_model_map.get(t, "XGB"),
                "备注":       flag,
            })
        df_meta = pd.DataFrame(rows)
        st.dataframe(df_meta, use_container_width=True, hide_index=True)
else:
    st.warning("尚未训练模型，请点击下方「开始训练」按钮")

st.divider()

# ── 训练参数设置 ─────────────────────────────────────────
st.subheader("训练参数设置")

col1, col2, col3, col4 = st.columns(4)
n_est  = col1.number_input("n_estimators（树的数量）", 100, 1000, 300, step=50,
                            help="Optuna 开启时作为搜索上限参考")
lr     = col2.number_input("learning_rate（学习率）", 0.01, 0.3, 0.05, step=0.01,
                            format="%.2f")
depth  = col3.number_input("max_depth（树深度）", 3, 10, 6)
test_r = col4.slider("测试集比例", 0.1, 0.3, 0.2, step=0.05)

st.markdown("---")
col_a, col_b = st.columns(2)
use_optuna   = col_a.checkbox("使用 Optuna 自动调参（每目标独立搜索最优超参）",
                               help="开启后训练时间显著增加，建议用 n_trials=20 快速验证")
n_trials     = col_b.slider("Optuna 搜索次数（n_trials）", 10, 100, 20, step=10,
                             disabled=not use_optuna,
                             help="次数越多结果越好，但耗时线性增长")

if use_optuna:
    st.info(f"Optuna 调优已开启：每个目标将搜索 {n_trials} 组超参（XGB + LGB 各 {n_trials} 次，3折CV目标函数）")

st.info(f"数据文件：`{DATA_PATH}`")

# ── 工具函数 ─────────────────────────────────────────────

def _remove_iqr_outliers(X_use, y_use, multiplier=3.0):
    q1, q3 = y_use.quantile(0.25), y_use.quantile(0.75)
    iqr = q3 - q1
    mask = (y_use >= q1 - multiplier * iqr) & (y_use <= q3 + multiplier * iqr)
    return X_use[mask].copy(), y_use[mask].copy()


def _add_engineered_features(X):
    X = X.copy()
    t1, t2 = "T1_反应温度", "T2_剂油比"
    if t1 in X.columns and t2 in X.columns:
        X["EF_T1xT2"] = X[t1] * X[t2]
    z_cols = [c for c in X.columns if c.split("_")[0].startswith("Z")
              and c.split("_")[0][1:].isdigit()]
    if z_cols:
        X["EF_Z_total"] = X[z_cols].fillna(0).sum(axis=1)
    re_cols = [c for c in X.columns if c.startswith("FM7_") or c.startswith("FM8_")]
    if re_cols:
        X["EF_RE_total"] = X[re_cols].fillna(0).sum(axis=1)
    if "EF_RE_total" in X.columns and "EF_Z_total" in X.columns:
        X["EF_RE_Z_ratio"] = X["EF_RE_total"] / (X["EF_Z_total"] + 1e-6)
    return X


def _encode_oil_split(X_tr, X_val, oil_col):
    le = LabelEncoder()
    le.fit(X_tr[oil_col])
    X_tr  = X_tr.copy()
    X_val = X_val.copy()
    X_tr[oil_col]  = le.transform(X_tr[oil_col])
    X_val[oil_col] = X_val[oil_col].apply(lambda v: v if v in le.classes_ else "未知")
    X_val[oil_col] = le.transform(X_val[oil_col])
    return X_tr, X_val


def _cv_score(X_use, y_use, xgb_params, lgb_params, n_splits=5):
    kf = KFold(n_splits=n_splits, shuffle=True, random_state=42)
    cv_r2_xgb, cv_r2_lgb = [], []
    for tr_i, val_i in kf.split(X_use):
        Xf_tr, Xf_val = _encode_oil_split(X_use.iloc[tr_i], X_use.iloc[val_i], OIL_COL)
        yf_tr, yf_val = y_use.iloc[tr_i], y_use.iloc[val_i]

        m_xgb = XGBRegressor(**xgb_params, random_state=42, n_jobs=-1, verbosity=0)
        m_xgb.fit(Xf_tr, yf_tr, verbose=False)
        cv_r2_xgb.append(r2_score(yf_val, m_xgb.predict(Xf_val)))

        m_lgb = LGBMRegressor(**lgb_params, random_state=42, n_jobs=-1, verbose=-1)
        m_lgb.fit(Xf_tr, yf_tr)
        cv_r2_lgb.append(r2_score(yf_val, m_lgb.predict(Xf_val)))

    return (float(np.mean(cv_r2_xgb)), float(np.std(cv_r2_xgb)),
            float(np.mean(cv_r2_lgb)), float(np.std(cv_r2_lgb)))


def _optuna_tune(X_use, y_use, n_trials_each):
    kf3 = KFold(n_splits=3, shuffle=True, random_state=0)

    def _obj_xgb(trial):
        p = dict(
            n_estimators    = trial.suggest_int("n_estimators", 100, 800, step=50),
            max_depth       = trial.suggest_int("max_depth", 3, 10),
            learning_rate   = trial.suggest_float("learning_rate", 0.01, 0.3, log=True),
            subsample       = trial.suggest_float("subsample", 0.6, 1.0),
            colsample_bytree= trial.suggest_float("colsample_bytree", 0.6, 1.0),
            min_child_weight= trial.suggest_int("min_child_weight", 1, 20),
        )
        scores = []
        for tr_i, val_i in kf3.split(X_use):
            Xf_tr, Xf_val = _encode_oil_split(X_use.iloc[tr_i], X_use.iloc[val_i], OIL_COL)
            m = XGBRegressor(**p, random_state=42, n_jobs=-1, verbosity=0)
            m.fit(Xf_tr, y_use.iloc[tr_i], verbose=False)
            scores.append(r2_score(y_use.iloc[val_i], m.predict(Xf_val)))
        return float(np.mean(scores))

    def _obj_lgb(trial):
        p = dict(
            n_estimators    = trial.suggest_int("n_estimators", 100, 800, step=50),
            max_depth       = trial.suggest_int("max_depth", 3, 10),
            learning_rate   = trial.suggest_float("learning_rate", 0.01, 0.3, log=True),
            subsample       = trial.suggest_float("subsample", 0.6, 1.0),
            colsample_bytree= trial.suggest_float("colsample_bytree", 0.6, 1.0),
            min_child_weight= trial.suggest_int("min_child_weight", 1, 20),
        )
        scores = []
        for tr_i, val_i in kf3.split(X_use):
            Xf_tr, Xf_val = _encode_oil_split(X_use.iloc[tr_i], X_use.iloc[val_i], OIL_COL)
            m = LGBMRegressor(**p, random_state=42, n_jobs=-1, verbose=-1)
            m.fit(Xf_tr, y_use.iloc[tr_i])
            scores.append(r2_score(y_use.iloc[val_i], m.predict(Xf_val)))
        return float(np.mean(scores))

    study_xgb = optuna.create_study(direction="maximize",
                                    sampler=optuna.samplers.TPESampler(seed=42))
    study_xgb.optimize(_obj_xgb, n_trials=n_trials_each, show_progress_bar=False)

    study_lgb = optuna.create_study(direction="maximize",
                                    sampler=optuna.samplers.TPESampler(seed=42))
    study_lgb.optimize(_obj_lgb, n_trials=n_trials_each, show_progress_bar=False)

    return (study_xgb.best_params, study_xgb.best_value,
            study_lgb.best_params, study_lgb.best_value)


# ── 训练按钮 ─────────────────────────────────────────────
st.divider()
train_btn = st.button("开始训练所有模型", type="primary", use_container_width=True)

if train_btn:
    Path(MODELS_DIR).mkdir(exist_ok=True)
    status = st.empty()
    prog   = st.progress(0, text="正在加载数据...")
    status.info("正在读取数据文件...")

    try:
        df = pd.read_excel(str(DATA_PATH), sheet_name="ML_data", engine="openpyxl")
    except Exception as e:
        st.error(f"读取数据失败：{e}")
        st.stop()

    status.info(f"数据加载完成：{df.shape[0]} 行 × {df.shape[1]} 列")

    target_cols  = [c for c in df.columns if c.startswith("C")]
    feature_cols = [c for c in df.columns if not c.startswith("C")]
    X = df[feature_cols].copy()
    Y = df[target_cols].copy()

    # 配方列 NaN → 0
    for col in feature_cols:
        prefix = col.split("_")[0]
        if prefix in COMP_PREFIXES and col in X.columns:
            X[col] = X[col].fillna(0.0)

    # Oil 列：填 "未知"，保持字符串（编码在每次 split 内进行，避免泄漏）
    X[OIL_COL] = X[OIL_COL].fillna("未知")

    # 保存推理用编码器（fit 在全量数据，供预测接口使用）
    le_inference = LabelEncoder()
    le_inference.fit(X[OIL_COL])
    save_label_encoder(le_inference)

    # 添加派生特征（对焦炭等目标有显著提升）
    X = _add_engineered_features(X)
    feature_cols = X.columns.tolist()

    # 计算特征范围（min/max/median），保存到 meta 供合作方 EXE 使用
    bounds_for_meta = {}
    for col in feature_cols:
        if col == OIL_COL:
            continue  # 分类列，由 oil_classes 处理
        col_data = X[col].dropna()
        if len(col_data) > 0:
            bounds_for_meta[col] = [float(col_data.min()), float(col_data.max()), float(col_data.median())]
        else:
            bounds_for_meta[col] = [0.0, 100.0, 0.0]

    # 默认超参
    base_xgb_params = dict(n_estimators=int(n_est), learning_rate=float(lr),
                            max_depth=int(depth), subsample=0.8, colsample_bytree=0.8)
    base_lgb_params = dict(n_estimators=int(n_est), learning_rate=float(lr),
                            max_depth=int(depth), subsample=0.8, colsample_bytree=0.8)

    # 逐目标训练
    r2_results, mae_results, cv_results, best_model_map = {}, {}, {}, {}
    optuna_params_log = {}
    log_rows = []
    targets_to_train = PRIORITY_TARGETS + [c for c in target_cols if c not in PRIORITY_TARGETS]
    targets_in_data  = [t for t in targets_to_train if t in Y.columns]
    n_total = len(targets_in_data)
    log_box = st.empty()

    for i, target in enumerate(targets_in_data):
        pct = (i + 1) / n_total
        prog.progress(pct, text=f"训练中：{target}  ({i+1}/{n_total})")

        y = Y[target]
        valid = y.notna()
        X_use, y_use = X[valid].copy(), y[valid].copy()

        if len(y_use) < 50:
            log_rows.append({"目标": target, "状态": "跳过（样本不足）",
                             "R²（最优）": "—", "MAE": "—", "CV XGB": "—",
                             "CV LGB": "—", "最佳模型": "—", "样本数": len(y_use)})
            continue

        # 近常量目标：跳过回归训练
        if target in CONSTANT_TARGETS:
            r2_results[target]     = 0.0
            mae_results[target]    = round(float(y_use.std()), 6)
            best_model_map[target] = "MEAN"
            cv_results[target]     = {"xgb_mean": 0.0, "xgb_std": 0.0,
                                      "lgb_mean": 0.0, "lgb_std": 0.0}
            log_rows.append({
                "目标": target, "状态": "近常量（不训练）",
                "R²（最优）": "N/A", "MAE": round(float(y_use.std()), 6),
                "CV XGB": "—", "CV LGB": "—", "最佳模型": "MEAN", "样本数": len(y_use),
            })
            log_box.dataframe(pd.DataFrame(log_rows), use_container_width=True, hide_index=True)
            continue

        # 异常值敏感目标：IQR 3x 过滤
        if target in OUTLIER_SENSITIVE_TARGETS:
            X_use, y_use = _remove_iqr_outliers(X_use, y_use, multiplier=3.0)
            if len(y_use) < 50:
                log_rows.append({"目标": target, "状态": "过滤后样本不足",
                                 "R²（最优）": "—", "MAE": "—", "CV XGB": "—",
                                 "CV LGB": "—", "最佳模型": "—", "样本数": len(y_use)})
                continue

        # Optuna 调优 or 默认超参 + 5折CV
        if use_optuna:
            xgb_p, xgb_cv_r2, lgb_p, lgb_cv_r2 = _optuna_tune(X_use, y_use, int(n_trials))
            cv_mean_xgb, cv_std_xgb = xgb_cv_r2, 0.0
            cv_mean_lgb, cv_std_lgb = lgb_cv_r2, 0.0
            optuna_params_log[target] = {"XGB": xgb_p, "LGB": lgb_p}
        else:
            cv_mean_xgb, cv_std_xgb, cv_mean_lgb, cv_std_lgb = _cv_score(
                X_use, y_use, base_xgb_params, base_lgb_params
            )
            xgb_p, lgb_p = base_xgb_params, base_lgb_params

        # 最终 80/20 训练
        X_tr_raw, X_te_raw, y_tr, y_te = train_test_split(
            X_use, y_use, test_size=float(test_r), random_state=42)
        X_tr, X_te = _encode_oil_split(X_tr_raw, X_te_raw, OIL_COL)

        xgb_model = XGBRegressor(**xgb_p, random_state=42, n_jobs=-1, verbosity=0)
        xgb_model.fit(X_tr, y_tr, eval_set=[(X_te, y_te)], verbose=False)
        y_xgb = xgb_model.predict(X_te)
        r2_xgb  = float(r2_score(y_te, y_xgb))
        mae_xgb = float(mean_absolute_error(y_te, y_xgb))

        lgb_model = LGBMRegressor(**lgb_p, random_state=42, n_jobs=-1, verbose=-1)
        lgb_model.fit(X_tr, y_tr)
        y_lgb = lgb_model.predict(X_te)
        r2_lgb  = float(r2_score(y_te, y_lgb))
        mae_lgb = float(mean_absolute_error(y_te, y_lgb))

        # 基于 CV R² 选最佳模型
        best_type = "XGB" if cv_mean_xgb >= cv_mean_lgb else "LGB"
        best_r2   = r2_xgb  if best_type == "XGB" else r2_lgb
        best_mae  = mae_xgb if best_type == "XGB" else mae_lgb

        r2_results[target]     = round(best_r2,  4)
        mae_results[target]    = round(best_mae, 4)
        best_model_map[target] = best_type
        cv_results[target] = {
            "xgb_mean": round(cv_mean_xgb, 4), "xgb_std": round(cv_std_xgb, 4),
            "lgb_mean": round(cv_mean_lgb, 4), "lgb_std": round(cv_std_lgb, 4),
        }

        # 保存模型文件
        xgb_model.save_model(str(Path(MODELS_DIR) / f"model_xgb_{target}.json"))
        lgb_model.booster_.save_model(str(Path(MODELS_DIR) / f"model_lgb_{target}.txt"))

        log_rows.append({
            "目标":       target,
            "状态":       "完成",
            "R²（最优）": round(best_r2, 4),
            "MAE":        round(best_mae, 4),
            "CV XGB":     f"{cv_mean_xgb:.4f}±{cv_std_xgb:.4f}",
            "CV LGB":     f"{cv_mean_lgb:.4f}±{cv_std_lgb:.4f}",
            "最佳模型":   best_type,
            "样本数":     len(y_use),
        })
        log_box.dataframe(pd.DataFrame(log_rows), use_container_width=True, hide_index=True)

    # 保存元数据
    meta = {
        "train_time":    datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "n_estimators":  int(n_est),
        "learning_rate": float(lr),
        "max_depth":     int(depth),
        "test_size":     float(test_r),
        "use_optuna":    bool(use_optuna),
        "targets":       targets_in_data,
        "r2":            r2_results,
        "mae":           mae_results,
        "cv_r2":         cv_results,
        "best_model":    best_model_map,
        "feature_order": feature_cols,
        "oil_classes":   le_inference.classes_.tolist(),
        "bounds":        bounds_for_meta,
    }
    if use_optuna:
        meta["optuna_params"] = optuna_params_log
    save_meta(meta)

    prog.progress(1.0, text="训练完成！")
    status.success(f"全部 {len(r2_results)} 个模型训练完成！已保存至 {MODELS_DIR}")

    # 清理缓存（让预测/优化页面重新加载模型）
    st.cache_data.clear()
    st.cache_resource.clear()

    # 汇总展示
    result_df = pd.DataFrame(log_rows).sort_values("R²（最优）", ascending=False)
    st.subheader("训练结果汇总（按最优 R² 降序）")
    st.dataframe(result_df, use_container_width=True, hide_index=True)

    if use_optuna:
        st.subheader("Optuna 最优超参（部分目标）")
        opt_rows = []
        for t, ps in list(optuna_params_log.items())[:6]:
            opt_rows.append({
                "目标": t,
                "最佳模型": best_model_map.get(t, "XGB"),
                **{f"XGB_{k}": round(v, 4) if isinstance(v, float) else v
                   for k, v in ps.get("XGB", {}).items()},
            })
        if opt_rows:
            st.dataframe(pd.DataFrame(opt_rows), use_container_width=True, hide_index=True)
