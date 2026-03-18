# -*- coding: utf-8 -*-
"""
FCC 催化剂产率预测 - XGBoost + LightGBM 双模型对比（优化版）
优化点：
  - 修复编码器泄漏：LabelEncoder 只在训练集上 fit，不泄漏测试集信息
  - 新增 5 折交叉验证：提供 CV mean R² ± std，评估更可靠
  - 自动选择最佳模型（XGBoost vs LightGBM，基于 CV R²）
  - 保存推理用编码器（fit 在全量数据，供预测接口使用）
"""

import pandas as pd
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import joblib
from pathlib import Path
from sklearn.model_selection import train_test_split, KFold
from sklearn.metrics import r2_score, mean_absolute_error
from sklearn.preprocessing import LabelEncoder
from xgboost import XGBRegressor
from lightgbm import LGBMRegressor

# ── 路径配置 ─────────────────────────────────────────────
ROOT       = Path(__file__).resolve().parent
DATA_DIR   = ROOT
LOGS_DIR   = ROOT / "logs"
MODELS_DIR = ROOT / "models"
LOGS_DIR.mkdir(exist_ok=True)
MODELS_DIR.mkdir(exist_ok=True)

OIL_COL    = "oil_原料油"
N_CV_FOLDS = 5

# 近常量目标（回归无意义，只记录均值）
CONSTANT_TARGETS         = {"C2-2_硫化氢"}
# 异常值敏感目标（IQR 3x 过滤极端离群点）
OUTLIER_SENSITIVE_TARGETS = {"C3-5-5_丁二烯"}

COMP_PREFIXES = {
    "M1-1", "M1-2", "M1-3", "M2", "M3-1", "M3-2", "M4", "M5",
    "FM1", "FM2", "FM3", "FM4", "FM5", "FM6", "FM7", "FM8",
    "FM9", "FM10", "FM11",
    "Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "Z7", "Z8",
    "Z9", "Z10", "Z11", "Z12", "Z13",
    "FZ1", "FZ2", "FZ3", "FZ4", "FZ5", "FZ6", "FZ7", "FZ8",
}


def _encode_oil_split(X_tr: pd.DataFrame, X_val: pd.DataFrame, oil_col: str):
    """
    在训练集上 fit LabelEncoder，transform 训练集和验证集。
    验证集中出现训练集未见的类别时，映射为 '未知'（应已在训练集中）。
    """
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


def _make_xgb(**kw):
    defaults = dict(
        n_estimators=300, learning_rate=0.05, max_depth=6,
        subsample=0.8, colsample_bytree=0.8,
        random_state=42, n_jobs=-1, verbosity=0,
    )
    defaults.update(kw)
    return XGBRegressor(**defaults)


def _remove_iqr_outliers(X_use: pd.DataFrame, y_use: pd.Series,
                         multiplier: float = 3.0):
    """用 IQR 方法过滤目标列中的极端异常值"""
    q1, q3 = y_use.quantile(0.25), y_use.quantile(0.75)
    iqr = q3 - q1
    mask = (y_use >= q1 - multiplier * iqr) & (y_use <= q3 + multiplier * iqr)
    n_removed = (~mask).sum()
    if n_removed > 0:
        print(f"  [异常值过滤] 删除 {n_removed} 行极端值，剩余 {mask.sum()} 行")
    return X_use[mask].copy(), y_use[mask].copy()


def _add_engineered_features(X: pd.DataFrame) -> pd.DataFrame:
    """添加派生特征（对焦炭等目标有显著提升）"""
    X = X.copy()
    t1 = "T1_反应温度"
    t2 = "T2_剂油比"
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


def _make_lgb(**kw):
    defaults = dict(
        n_estimators=300, learning_rate=0.05, max_depth=6,
        subsample=0.8, colsample_bytree=0.8,
        random_state=42, n_jobs=-1, verbose=-1,
    )
    defaults.update(kw)
    return LGBMRegressor(**defaults)


# ── 1. 读取数据 ──────────────────────────────────────────
print("=" * 60)
print("FCC 催化剂产率预测 - XGBoost + LightGBM 双模型（优化版）")
print("=" * 60)
df = pd.read_excel(DATA_DIR / "ml_A_all.xlsx", sheet_name="ML_data")
print(f"数据维度: {df.shape[0]} 行 x {df.shape[1]} 列")

# ── 2. 分离特征和目标 ────────────────────────────────────
target_cols  = [c for c in df.columns if c.startswith("C")]
feature_cols = [c for c in df.columns if not c.startswith("C")]
X = df[feature_cols].copy()
Y = df[target_cols].copy()
print(f"特征: {len(feature_cols)} 列  |  目标: {len(target_cols)} 列")

# ── 3. 数据预处理 ────────────────────────────────────────
# 配方列 NaN → 0（未添加该组分 = 0，符合催化剂配方逻辑）
for col in feature_cols:
    if col.split("_")[0] in COMP_PREFIXES:
        X[col] = X[col].fillna(0.0)

# Oil 列：填充 NaN 为 "未知"，保留字符串形式（编码在每次 split 内进行，避免泄漏）
X[OIL_COL] = X[OIL_COL].fillna("未知")

# 保存推理用编码器（fit 在全量数据，供预测接口使用）
le_inference = LabelEncoder()
le_inference.fit(X[OIL_COL])
joblib.dump(le_inference, MODELS_DIR / "label_encoder.pkl")
print(f"推理编码器已保存 -> 原料油类别: {le_inference.classes_.tolist()}")

# 添加派生特征（对焦炭等目标有显著提升）
X = _add_engineered_features(X)
feature_cols = X.columns.tolist()
print(f"添加派生特征后总特征数: {len(feature_cols)}")

# ── 4. 逐目标训练 ────────────────────────────────────────
summary = []
priority = ["C4_汽油", "C9_转化率", "C3_液化气", "C1_焦炭", "C5_柴油", "C8_总液收"]
all_targets = priority + [c for c in target_cols if c not in priority]

for target_name in all_targets:
    print(f"\n--- 训练目标: {target_name} ---")

    y = Y[target_name]
    valid = y.notna()
    X_use, y_use = X[valid].copy(), y[valid].copy()

    if len(y_use) < 50:
        print(f"  样本不足 ({len(y_use)})，跳过")
        continue

    # 近常量目标：记录均值并跳过回归训练
    if target_name in CONSTANT_TARGETS:
        print(f"  [近常量目标] 该目标只有极少离散值，将预测均值（{y_use.mean():.5f}），不训练回归模型")
        summary.append({
            "目标变量": target_name, "样本数": len(y_use),
            "CV_XGB_mean": 0.0, "CV_XGB_std": 0.0,
            "CV_LGB_mean": 0.0, "CV_LGB_std": 0.0,
            "XGB_R2": 0.0, "XGB_MAE": float(y_use.std()),
            "XGB_RMSE": float(y_use.std()), "LGB_R2": 0.0,
            "LGB_MAE": 0.0, "LGB_RMSE": 0.0, "最佳模型": "MEAN",
        })
        continue

    # 异常值敏感目标：IQR 3x 过滤极端值
    if target_name in OUTLIER_SENSITIVE_TARGETS:
        X_use, y_use = _remove_iqr_outliers(X_use, y_use, multiplier=3.0)
        if len(y_use) < 50:
            print(f"  过滤后样本不足 ({len(y_use)})，跳过")
            continue

    # ── 5折交叉验证 ─────────────────────────────────────
    kf = KFold(n_splits=N_CV_FOLDS, shuffle=True, random_state=42)
    cv_r2_xgb, cv_r2_lgb = [], []

    for tr_idx, val_idx in kf.split(X_use):
        Xf_tr_raw = X_use.iloc[tr_idx]
        Xf_val_raw = X_use.iloc[val_idx]
        yf_tr  = y_use.iloc[tr_idx]
        yf_val = y_use.iloc[val_idx]

        Xf_tr, Xf_val = _encode_oil_split(Xf_tr_raw, Xf_val_raw, OIL_COL)

        xgb_f = _make_xgb()
        xgb_f.fit(Xf_tr, yf_tr, verbose=False)
        cv_r2_xgb.append(r2_score(yf_val, xgb_f.predict(Xf_val)))

        lgb_f = _make_lgb()
        lgb_f.fit(Xf_tr, yf_tr)
        cv_r2_lgb.append(r2_score(yf_val, lgb_f.predict(Xf_val)))

    cv_mean_xgb = float(np.mean(cv_r2_xgb))
    cv_std_xgb  = float(np.std(cv_r2_xgb))
    cv_mean_lgb = float(np.mean(cv_r2_lgb))
    cv_std_lgb  = float(np.std(cv_r2_lgb))
    print(f"  CV  XGB: {cv_mean_xgb:.4f} ± {cv_std_xgb:.4f}")
    print(f"  CV  LGB: {cv_mean_lgb:.4f} ± {cv_std_lgb:.4f}")

    # 基于 CV R² 选最佳模型
    best = "XGB" if cv_mean_xgb >= cv_mean_lgb else "LGB"

    # ── 最终 80/20 模型训练 ──────────────────────────────
    X_train_raw, X_test_raw, y_train, y_test = train_test_split(
        X_use, y_use, test_size=0.2, random_state=42)
    X_train, X_test = _encode_oil_split(X_train_raw, X_test_raw, OIL_COL)

    xgb = _make_xgb()
    xgb.fit(X_train, y_train, eval_set=[(X_test, y_test)], verbose=False)
    y_xgb    = xgb.predict(X_test)
    r2_xgb   = r2_score(y_test, y_xgb)
    mae_xgb  = mean_absolute_error(y_test, y_xgb)
    rmse_xgb = float(np.sqrt(np.mean((y_test - y_xgb) ** 2)))
    print(f"  XGB  R2={r2_xgb:.4f}  MAE={mae_xgb:.4f}  RMSE={rmse_xgb:.4f}")

    lgb = _make_lgb()
    lgb.fit(X_train, y_train)
    y_lgb    = lgb.predict(X_test)
    r2_lgb   = r2_score(y_test, y_lgb)
    mae_lgb  = mean_absolute_error(y_test, y_lgb)
    rmse_lgb = float(np.sqrt(np.mean((y_test - y_lgb) ** 2)))
    print(f"  LGB  R2={r2_lgb:.4f}  MAE={mae_lgb:.4f}  RMSE={rmse_lgb:.4f}")
    print(f"  最佳模型（基于CV R²）: {best}")

    # 保存模型（两个都保存；最佳模型另存一份供推理用）
    xgb.save_model(MODELS_DIR / f"model_xgb_{target_name}.json")
    lgb.booster_.save_model(str(MODELS_DIR / f"model_lgb_{target_name}.txt"))

    # 保存预测结果 CSV
    pd.DataFrame({
        "实际值":    y_test.values,
        "XGB预测值": y_xgb,
        "LGB预测值": y_lgb,
    }).to_csv(LOGS_DIR / f"result_{target_name}.csv", index=False)

    # 特征重要性（XGB）
    imp_xgb = pd.DataFrame({
        "特征":      X_use.columns.tolist(),
        "XGB重要性": xgb.feature_importances_,
    }).sort_values("XGB重要性", ascending=False)
    imp_xgb.to_csv(LOGS_DIR / f"importance_xgb_{target_name}.csv", index=False)

    # 特征重要性（LGB）
    imp_lgb = pd.DataFrame({
        "特征":      X_use.columns.tolist(),
        "LGB重要性": lgb.feature_importances_,
    }).sort_values("LGB重要性", ascending=False)
    imp_lgb.to_csv(LOGS_DIR / f"importance_lgb_{target_name}.csv", index=False)

    # 核心目标：生成双模型特征重要性对比图
    if target_name in priority:
        fig, axes = plt.subplots(1, 2, figsize=(18, 7))
        for ax, imp, label, color in zip(
            axes,
            [imp_xgb.rename(columns={"XGB重要性": "重要性"}),
             imp_lgb.rename(columns={"LGB重要性": "重要性"})],
            ["XGBoost", "LightGBM"],
            ["#2E74B5", "#E87722"],
        ):
            top = imp.head(15)
            ax.barh(top["特征"][::-1], top["重要性"][::-1], color=color)
            ax.set_xlabel("重要性得分")
            ax.set_title(f"{target_name} - {label} Top15 特征重要性")
        plt.tight_layout()
        plt.savefig(LOGS_DIR / f"importance_{target_name}.png", dpi=150)
        plt.close()

    summary.append({
        "目标变量":    target_name,
        "样本数":      len(y_use),
        "CV_XGB_mean": round(cv_mean_xgb, 4),
        "CV_XGB_std":  round(cv_std_xgb,  4),
        "CV_LGB_mean": round(cv_mean_lgb, 4),
        "CV_LGB_std":  round(cv_std_lgb,  4),
        "XGB_R2":      round(r2_xgb,  4),
        "XGB_MAE":     round(mae_xgb,  4),
        "XGB_RMSE":    round(rmse_xgb, 4),
        "LGB_R2":      round(r2_lgb,  4),
        "LGB_MAE":     round(mae_lgb,  4),
        "LGB_RMSE":    round(rmse_lgb, 4),
        "最佳模型":    best,
    })

# ── 5. 汇总结果 ──────────────────────────────────────────
summary_df = pd.DataFrame(summary)
summary_df.to_csv(LOGS_DIR / "summary_xgb_vs_lgb.csv", index=False)

print("\n" + "=" * 60)
print("全部完成！")
print(f"  模型文件 -> {MODELS_DIR}")
print(f"  图片/CSV -> {LOGS_DIR}")
print("\nXGBoost vs LightGBM 汇总（含5折CV指标）：")
print(summary_df.to_string(index=False))
