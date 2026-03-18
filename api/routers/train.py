# -*- coding: utf-8 -*-
"""
训练端点：POST /api/train（异步后台任务）
GET /api/train/{job_id}（轮询进度）

优化点：
  - 修复编码器泄漏：LabelEncoder 只在训练集上 fit
  - 新增 5 折交叉验证：提供 CV mean R² ± std
  - 同时训练 XGBoost + LightGBM，自动选择最佳模型（基于 CV R²）
  - 支持 Optuna 每目标超参调优（use_optuna=True 时启用）
"""

import uuid
import threading
import traceback
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
import optuna
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sklearn.model_selection import train_test_split, KFold
from sklearn.metrics import r2_score, mean_absolute_error
from sklearn.preprocessing import LabelEncoder
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor

from api import deps
from app.config import COMP_PREFIXES, OIL_COL, PRIORITY_TARGETS, CONSTANT_TARGETS, OUTLIER_SENSITIVE_TARGETS
from app.model_io import save_meta, save_label_encoder

optuna.logging.set_verbosity(optuna.logging.WARNING)

router = APIRouter()

# ── 训练任务内存存储 ─────────────────────────────────────
train_jobs: dict = {}


class TrainRequest(BaseModel):
    n_estimators:   int   = 300
    learning_rate:  float = 0.05
    max_depth:      int   = 6
    test_size:      float = 0.2
    use_lgb:        bool  = True   # 同时训练 LightGBM 并自动选最优
    use_optuna:     bool  = False  # Optuna 每目标超参调优
    n_optuna_trials: int  = 30     # Optuna 搜索次数


class TrainJobStatus(BaseModel):
    job_id:         str
    status:         str
    progress:       int
    current_target: Optional[str] = None
    results:        Optional[list] = None
    error:          Optional[str] = None


# ── 工具函数 ─────────────────────────────────────────────

def _remove_iqr_outliers(X_use, y_use, multiplier=3.0):
    q1, q3 = y_use.quantile(0.25), y_use.quantile(0.75)
    iqr = q3 - q1
    mask = (y_use >= q1 - multiplier * iqr) & (y_use <= q3 + multiplier * iqr)
    return X_use[mask].copy(), y_use[mask].copy()


def _add_engineered_features(X: pd.DataFrame) -> pd.DataFrame:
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


def _encode_oil_split(X_tr: pd.DataFrame, X_val: pd.DataFrame, oil_col: str):
    """在训练集上 fit LE，transform 训练集和验证集（处理未见类别 → '未知'）"""
    le = LabelEncoder()
    le.fit(X_tr[oil_col])
    X_tr  = X_tr.copy()
    X_val = X_val.copy()
    X_tr[oil_col]  = le.transform(X_tr[oil_col])
    X_val[oil_col] = X_val[oil_col].apply(
        lambda v: v if v in le.classes_ else "未知"
    )
    X_val[oil_col] = le.transform(X_val[oil_col])
    return X_tr, X_val


def _cv_score(X_use: pd.DataFrame, y_use: pd.Series, oil_col: str,
              xgb_params: dict, lgb_params: dict, n_splits: int = 5):
    """5折CV，返回 (cv_mean_xgb, cv_std_xgb, cv_mean_lgb, cv_std_lgb)"""
    kf = KFold(n_splits=n_splits, shuffle=True, random_state=42)
    cv_r2_xgb, cv_r2_lgb = [], []

    for tr_idx, val_idx in kf.split(X_use):
        Xf_tr, Xf_val = _encode_oil_split(
            X_use.iloc[tr_idx], X_use.iloc[val_idx], oil_col
        )
        yf_tr  = y_use.iloc[tr_idx]
        yf_val = y_use.iloc[val_idx]

        xgb_f = XGBRegressor(**xgb_params, random_state=42, n_jobs=-1, verbosity=0)
        xgb_f.fit(Xf_tr, yf_tr, verbose=False)
        cv_r2_xgb.append(r2_score(yf_val, xgb_f.predict(Xf_val)))

        lgb_f = LGBMRegressor(**lgb_params, random_state=42, n_jobs=-1, verbose=-1)
        lgb_f.fit(Xf_tr, yf_tr)
        cv_r2_lgb.append(r2_score(yf_val, lgb_f.predict(Xf_val)))

    return (
        float(np.mean(cv_r2_xgb)), float(np.std(cv_r2_xgb)),
        float(np.mean(cv_r2_lgb)), float(np.std(cv_r2_lgb)),
    )


def _optuna_tune(X_use: pd.DataFrame, y_use: pd.Series,
                 oil_col: str, n_trials: int):
    """
    用 Optuna 对单个目标搜索最优超参（3折CV目标函数）。
    返回 (best_params_xgb, best_r2_xgb, best_params_lgb, best_r2_lgb)
    """
    kf3 = KFold(n_splits=3, shuffle=True, random_state=0)

    def _objective_xgb(trial):
        params = dict(
            n_estimators    = trial.suggest_int("n_estimators", 100, 800, step=50),
            max_depth       = trial.suggest_int("max_depth", 3, 10),
            learning_rate   = trial.suggest_float("learning_rate", 0.01, 0.3, log=True),
            subsample       = trial.suggest_float("subsample", 0.6, 1.0),
            colsample_bytree= trial.suggest_float("colsample_bytree", 0.6, 1.0),
            min_child_weight= trial.suggest_int("min_child_weight", 1, 20),
        )
        scores = []
        for tr_i, val_i in kf3.split(X_use):
            Xf_tr, Xf_val = _encode_oil_split(
                X_use.iloc[tr_i], X_use.iloc[val_i], oil_col)
            m = XGBRegressor(**params, random_state=42, n_jobs=-1, verbosity=0)
            m.fit(Xf_tr, y_use.iloc[tr_i], verbose=False)
            scores.append(r2_score(y_use.iloc[val_i], m.predict(Xf_val)))
        return float(np.mean(scores))

    def _objective_lgb(trial):
        params = dict(
            n_estimators    = trial.suggest_int("n_estimators", 100, 800, step=50),
            max_depth       = trial.suggest_int("max_depth", 3, 10),
            learning_rate   = trial.suggest_float("learning_rate", 0.01, 0.3, log=True),
            subsample       = trial.suggest_float("subsample", 0.6, 1.0),
            colsample_bytree= trial.suggest_float("colsample_bytree", 0.6, 1.0),
            min_child_weight= trial.suggest_int("min_child_weight", 1, 20),
        )
        scores = []
        for tr_i, val_i in kf3.split(X_use):
            Xf_tr, Xf_val = _encode_oil_split(
                X_use.iloc[tr_i], X_use.iloc[val_i], oil_col)
            m = LGBMRegressor(**params, random_state=42, n_jobs=-1, verbose=-1)
            m.fit(Xf_tr, y_use.iloc[tr_i])
            scores.append(r2_score(y_use.iloc[val_i], m.predict(Xf_val)))
        return float(np.mean(scores))

    study_xgb = optuna.create_study(direction="maximize",
                                    sampler=optuna.samplers.TPESampler(seed=42))
    study_xgb.optimize(_objective_xgb, n_trials=n_trials, show_progress_bar=False)

    study_lgb = optuna.create_study(direction="maximize",
                                    sampler=optuna.samplers.TPESampler(seed=42))
    study_lgb.optimize(_objective_lgb, n_trials=n_trials, show_progress_bar=False)

    return (
        study_xgb.best_params, study_xgb.best_value,
        study_lgb.best_params, study_lgb.best_value,
    )


# ── 主训练函数 ────────────────────────────────────────────

def _run_training(job_id: str, params: TrainRequest):
    job = train_jobs[job_id]
    try:
        job["status"] = "running"
        root       = deps.get_project_root()
        data_path  = root / "ml_A_all.xlsx"
        models_dir = root / "models"
        logs_dir   = root / "logs"
        models_dir.mkdir(exist_ok=True)
        logs_dir.mkdir(exist_ok=True)

        # ── 读取数据 ────────────────────────────────────────
        df = pd.read_excel(str(data_path), sheet_name="ML_data", engine="openpyxl")
        target_cols  = [c for c in df.columns if c.startswith("C")]
        feature_cols = [c for c in df.columns if not c.startswith("C")]
        X = df[feature_cols].copy()
        Y = df[target_cols].copy()

        # 配方列 NaN → 0
        for col in feature_cols:
            if col.split("_")[0] in COMP_PREFIXES:
                X[col] = X[col].fillna(0.0)

        # Oil 列：填 "未知"，保持字符串（编码在每次 split 内进行）
        X[OIL_COL] = X[OIL_COL].fillna("未知")

        # 保存推理用编码器（fit 在全量数据，供预测接口使用）
        le_inference = LabelEncoder()
        le_inference.fit(X[OIL_COL])
        save_label_encoder(le_inference)

        # 添加派生特征（对焦炭等目标有显著提升）
        X = _add_engineered_features(X)
        feature_cols = X.columns.tolist()

        # ── 默认超参 ─────────────────────────────────────
        base_xgb_params = dict(
            n_estimators  = int(params.n_estimators),
            learning_rate = float(params.learning_rate),
            max_depth     = int(params.max_depth),
            subsample=0.8, colsample_bytree=0.8,
        )
        base_lgb_params = dict(
            n_estimators  = int(params.n_estimators),
            learning_rate = float(params.learning_rate),
            max_depth     = int(params.max_depth),
            subsample=0.8, colsample_bytree=0.8,
        )

        # ── 逐目标训练 ───────────────────────────────────
        r2_results, mae_results, cv_results, best_model_map = {}, {}, {}, {}
        results_log  = []
        best_params_log = {}
        targets_order   = PRIORITY_TARGETS + [c for c in target_cols if c not in PRIORITY_TARGETS]
        targets_in_data = [t for t in targets_order if t in Y.columns]
        n_total = len(targets_in_data)
        summary_rows = []

        for i, target in enumerate(targets_in_data):
            job["current_target"] = target
            job["progress"] = int((i / n_total) * 95)

            y = Y[target]
            valid = y.notna()
            X_use, y_use = X[valid].copy(), y[valid].copy()

            if len(y_use) < 50:
                results_log.append({"target": target, "status": "skipped",
                                    "r2": None, "mae": None})
                continue

            # 近常量目标：跳过，记录均值
            if target in CONSTANT_TARGETS:
                results_log.append({"target": target, "status": "constant",
                                    "r2": 0.0, "mae": float(y_use.std()),
                                    "best_model": "MEAN"})
                r2_results[target]  = 0.0
                mae_results[target] = round(float(y_use.std()), 6)
                best_model_map[target] = "MEAN"
                continue

            # 异常值敏感目标：IQR 3x 过滤
            if target in OUTLIER_SENSITIVE_TARGETS:
                X_use, y_use = _remove_iqr_outliers(X_use, y_use, multiplier=3.0)
                if len(y_use) < 50:
                    results_log.append({"target": target, "status": "skipped_after_filter",
                                        "r2": None, "mae": None})
                    continue

            # ── Optuna 调优（可选）──────────────────────
            if params.use_optuna:
                xgb_p, xgb_cv_r2, lgb_p, lgb_cv_r2 = _optuna_tune(
                    X_use, y_use, OIL_COL, int(params.n_optuna_trials)
                )
                best_xgb_params = xgb_p
                best_lgb_params = lgb_p
                best_params_log[target] = {"XGB": xgb_p, "LGB": lgb_p}
                cv_mean_xgb, cv_std_xgb = xgb_cv_r2, 0.0
                cv_mean_lgb, cv_std_lgb = lgb_cv_r2, 0.0
            else:
                # ── 5折CV（默认超参）──────────────────
                cv_mean_xgb, cv_std_xgb, cv_mean_lgb, cv_std_lgb = _cv_score(
                    X_use, y_use, OIL_COL, base_xgb_params, base_lgb_params
                )
                best_xgb_params = base_xgb_params
                best_lgb_params = base_lgb_params

            # ── 最终 80/20 训练 ──────────────────────
            X_tr_raw, X_te_raw, y_tr, y_te = train_test_split(
                X_use, y_use, test_size=float(params.test_size), random_state=42)
            X_tr, X_te = _encode_oil_split(X_tr_raw, X_te_raw, OIL_COL)

            xgb_model = XGBRegressor(**best_xgb_params,
                                     random_state=42, n_jobs=-1, verbosity=0)
            xgb_model.fit(X_tr, y_tr, eval_set=[(X_te, y_te)], verbose=False)
            y_xgb = xgb_model.predict(X_te)
            r2_xgb  = float(r2_score(y_te, y_xgb))
            mae_xgb = float(mean_absolute_error(y_te, y_xgb))
            rmse_xgb = float(np.sqrt(np.mean((y_te.values - y_xgb) ** 2)))

            lgb_model = LGBMRegressor(**best_lgb_params,
                                      random_state=42, n_jobs=-1, verbose=-1)
            lgb_model.fit(X_tr, y_tr)
            y_lgb = lgb_model.predict(X_te)
            r2_lgb  = float(r2_score(y_te, y_lgb))
            mae_lgb = float(mean_absolute_error(y_te, y_lgb))
            rmse_lgb = float(np.sqrt(np.mean((y_te.values - y_lgb) ** 2)))

            # 基于 CV R² 选最佳模型
            best_type = "XGB" if cv_mean_xgb >= cv_mean_lgb else "LGB"
            best_r2  = r2_xgb  if best_type == "XGB" else r2_lgb
            best_mae = mae_xgb if best_type == "XGB" else mae_lgb

            r2_results[target]      = round(best_r2,  4)
            mae_results[target]     = round(best_mae, 4)
            best_model_map[target]  = best_type
            cv_results[target] = {
                "xgb_mean": round(cv_mean_xgb, 4),
                "xgb_std":  round(cv_std_xgb,  4),
                "lgb_mean": round(cv_mean_lgb, 4),
                "lgb_std":  round(cv_std_lgb,  4),
            }

            # 保存两个模型文件
            xgb_model.save_model(str(models_dir / f"model_xgb_{target}.json"))
            lgb_model.booster_.save_model(str(models_dir / f"model_lgb_{target}.txt"))

            # 保存预测结果 CSV
            pd.DataFrame({
                "实际值": y_te.values, "XGB预测值": y_xgb, "LGB预测值": y_lgb,
            }).to_csv(str(logs_dir / f"result_{target}.csv"),
                      index=False, encoding="utf-8-sig")

            # 保存特征重要性 CSV
            imp_df = pd.DataFrame({
                "特征": X_use.columns.tolist(),
                "XGB重要性": xgb_model.feature_importances_,
            }).sort_values("XGB重要性", ascending=False)
            imp_df.to_csv(str(logs_dir / f"importance_xgb_{target}.csv"),
                          index=False, encoding="utf-8-sig")

            results_log.append({
                "target": target, "status": "done",
                "r2": r2_results[target], "mae": mae_results[target],
                "best_model": best_type,
                "cv_xgb": f"{cv_mean_xgb:.4f}±{cv_std_xgb:.4f}",
                "cv_lgb": f"{cv_mean_lgb:.4f}±{cv_std_lgb:.4f}",
            })
            summary_rows.append({
                "目标变量": target, "样本数": len(y_use),
                "CV_XGB": f"{cv_mean_xgb:.4f}±{cv_std_xgb:.4f}",
                "CV_LGB": f"{cv_mean_lgb:.4f}±{cv_std_lgb:.4f}",
                "XGB_R2": round(r2_xgb, 4), "XGB_MAE": round(mae_xgb, 4), "XGB_RMSE": round(rmse_xgb, 4),
                "LGB_R2": round(r2_lgb, 4), "LGB_MAE": round(mae_lgb, 4), "LGB_RMSE": round(rmse_lgb, 4),
                "最佳模型": best_type,
            })

        # 保存汇总 CSV
        pd.DataFrame(summary_rows).to_csv(
            str(logs_dir / "summary_xgb_vs_lgb.csv"), index=False, encoding="utf-8-sig")

        # 计算近常量目标的均值（供推理端使用）
        constant_means = {}
        for t in CONSTANT_TARGETS:
            if t in Y.columns:
                constant_means[t] = round(float(Y[t].dropna().mean()), 6)

        # 保存元数据（含 CV 指标、最佳模型映射、Optuna 参数）
        meta = {
            "train_time":    datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "n_estimators":  int(params.n_estimators),
            "learning_rate": float(params.learning_rate),
            "max_depth":     int(params.max_depth),
            "test_size":     float(params.test_size),
            "use_optuna":    bool(params.use_optuna),
            "targets":       targets_in_data,
            "r2":            r2_results,
            "mae":           mae_results,
            "cv_r2":          cv_results,
            "best_model":     best_model_map,
            "constant_means": constant_means,
            "feature_order":  feature_cols,
        }
        if params.use_optuna:
            meta["optuna_params"] = best_params_log

        save_meta(meta)
        deps.invalidate_cache()

        job["status"]   = "done"
        job["progress"] = 100
        job["results"]  = results_log

    except Exception as e:
        job["status"] = "error"
        job["error"]  = str(e) + "\n" + traceback.format_exc()


@router.post("/train")
def start_training(req: TrainRequest):
    """启动后台训练任务，返回 job_id"""
    job_id = str(uuid.uuid4())[:8]
    train_jobs[job_id] = {
        "status": "pending", "progress": 0,
        "current_target": None, "results": None, "error": None,
    }
    thread = threading.Thread(target=_run_training, args=(job_id, req), daemon=True)
    thread.start()
    return {"job_id": job_id}


@router.get("/train/{job_id}", response_model=TrainJobStatus)
def get_train_status(job_id: str):
    """查询训练任务进度"""
    if job_id not in train_jobs:
        raise HTTPException(status_code=404, detail="训练任务不存在")
    job = train_jobs[job_id]
    return TrainJobStatus(job_id=job_id, **job)
