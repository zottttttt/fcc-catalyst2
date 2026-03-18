# -*- coding: utf-8 -*-
"""
模型读写层：保存/加载 XGBoost / LightGBM 模型、LabelEncoder、训练元数据
"""

import json
import joblib
from pathlib import Path
from xgboost import XGBRegressor


def _get_paths():
    from config import MODELS_DIR
    models_dir = Path(MODELS_DIR)
    return (
        models_dir,
        models_dir / "training_meta.json",
        models_dir / "label_encoder.pkl",
    )


def models_trained() -> bool:
    """检查是否已完成训练（meta 文件存在即视为已训练）"""
    _, meta_file, _ = _get_paths()
    return meta_file.exists()


def load_meta() -> dict:
    """加载训练元数据"""
    _, meta_file, _ = _get_paths()
    if meta_file.exists():
        return json.loads(meta_file.read_text(encoding="utf-8"))
    return {}


def save_meta(meta: dict):
    """保存训练元数据"""
    models_dir, meta_file, _ = _get_paths()
    models_dir.mkdir(exist_ok=True)
    meta_file.write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def load_model(target_name: str):
    """
    加载单个目标的模型。
    优先根据 training_meta.json 中 best_model 字段决定加载 XGB 或 LGB。
    """
    models_dir, _, _ = _get_paths()
    meta = load_meta()
    best_model_types = meta.get("best_model", {})
    model_type = best_model_types.get(target_name, "XGB")

    if model_type == "LGB":
        lgb_path = models_dir / f"model_lgb_{target_name}.txt"
        if lgb_path.exists():
            try:
                import lightgbm as lgb
                return lgb.Booster(model_file=str(lgb_path))
            except Exception:
                pass  # Fall back to XGB

    path = models_dir / f"model_xgb_{target_name}.json"
    m = XGBRegressor()
    m.load_model(str(path))
    return m


def load_all_models() -> dict:
    """
    批量加载所有目标模型，返回 {target: model}。
    根据 training_meta.json 的 best_model 字段自动选择 XGB 或 LGB。
    """
    models_dir, _, _ = _get_paths()
    meta = load_meta()
    best_model_types = meta.get("best_model", {})

    result = {}
    for path in models_dir.glob("model_xgb_*.json"):
        target = path.stem.replace("model_xgb_", "", 1)
        model_type = best_model_types.get(target, "XGB")

        if model_type == "LGB":
            lgb_path = models_dir / f"model_lgb_{target}.txt"
            if lgb_path.exists():
                try:
                    import lightgbm as lgb
                    result[target] = lgb.Booster(model_file=str(lgb_path))
                    continue
                except Exception:
                    pass  # Fall back to XGB

        m = XGBRegressor()
        m.load_model(str(path))
        result[target] = m

    return result


def save_label_encoder(le):
    """保存 LabelEncoder（推理用，应 fit 在全量数据上）"""
    models_dir, _, le_file = _get_paths()
    models_dir.mkdir(exist_ok=True)
    joblib.dump(le, le_file)


def load_label_encoder():
    """加载 LabelEncoder"""
    _, _, le_file = _get_paths()
    return joblib.load(le_file)
