// ── Metadata ─────────────────────────────────────────────
export interface Metadata {
  trained: boolean
  feature_cols: string[]
  groups: Record<string, string[]>   // { M: [...], FM: [...], Z: [...], FZ: [...], L: [...], T: [...] }
  bounds: Record<string, [number, number, number]>  // [min, max, median]
  oil_classes: string[]
  priority_targets: string[]
  unreliable_targets: string[]
}

// ── Predict ───────────────────────────────────────────────
export interface PredictRequest {
  features: Record<string, number | string>
}

export interface PredictResponse {
  predictions: Record<string, number>
  r2: Record<string, number>
  priority_targets: string[]
  unreliable_targets: string[]
}

// ── Optimize ──────────────────────────────────────────────
export interface ObjectiveItem {
  target: string
  direction: 'maximize' | 'minimize'
  weight: number
}

export interface OptimizeRequest {
  objectives: ObjectiveItem[]
  active_groups: string[]
  optimize_L: boolean
  optimize_T: boolean
  n_trials: number
  seed: number
  fixed_features: Record<string, number | string>
}

export interface OptimizeJobStatus {
  job_id: string
  status: 'pending' | 'running' | 'done' | 'error'
  progress: number
  best_value: number | null
  trials_log: [number, number][] | null
  result: OptimizeResult | null
  error: string | null
}

export interface OptimizeResult {
  best_value: number
  best_params: Record<string, number | string>
  best_preds: Record<string, number>
  n_trials: number
  priority_targets: string[]
}

// ── Train ─────────────────────────────────────────────────
export interface TrainRequest {
  n_estimators: number
  learning_rate: number
  max_depth: number
  test_size: number
  use_lgb: boolean
  use_optuna: boolean
  n_optuna_trials: number
}

export interface TrainJobStatus {
  job_id: string
  status: 'pending' | 'running' | 'done' | 'error'
  progress: number
  current_target: string | null
  results: TrainTargetResult[] | null
  error: string | null
}

export interface TrainTargetResult {
  target: string
  status: 'done' | 'skipped' | 'constant' | 'skipped_after_filter'
  r2: number | null
  mae: number | null
  best_model?: string
  cv_xgb?: string
  cv_lgb?: string
}

// ── Model Status ──────────────────────────────────────────
export interface ModelStatus {
  trained: boolean
  train_time?: string
  n_targets?: number
  targets?: string[]
  r2?: Record<string, number>
}
