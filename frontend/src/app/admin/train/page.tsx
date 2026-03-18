'use client'

import { useState, useRef } from 'react'
import { Settings, Play, Loader2, CheckCircle2, AlertCircle, Lock } from 'lucide-react'
import { api } from '@/lib/api'
import type { TrainJobStatus, TrainRequest } from '@/lib/types'

const DEFAULT_PARAMS: TrainRequest = {
  n_estimators: 300,
  learning_rate: 0.05,
  max_depth: 6,
  test_size: 0.2,
  use_lgb: true,
  use_optuna: false,
  n_optuna_trials: 30,
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label className="text-base font-medium text-foreground">{label}</label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function AdminTrainPage() {
  const [params, setParams] = useState<TrainRequest>(DEFAULT_PARAMS)
  const [running, setRunning] = useState(false)
  const [jobStatus, setJobStatus] = useState<TrainJobStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const set = (key: keyof TrainRequest, val: unknown) =>
    setParams(prev => ({ ...prev, [key]: val }))

  const handleTrain = async () => {
    setRunning(true)
    setError(null)
    setJobStatus(null)
    try {
      const { job_id } = await api.startTrain(params)
      pollRef.current = setInterval(async () => {
        try {
          const status = await api.pollTrain(job_id)
          setJobStatus(status)
          if (status.status === 'done' || status.status === 'error') {
            clearInterval(pollRef.current!)
            setRunning(false)
          }
        } catch (e) {
          clearInterval(pollRef.current!)
          setError((e as Error).message)
          setRunning(false)
        }
      }, 3000)
    } catch (err: unknown) {
      setError((err as Error).message)
      setRunning(false)
    }
  }

  const done = jobStatus?.status === 'done'
  const failed = jobStatus?.status === 'error'

  return (
    <div className="max-w-4xl mx-auto px-6 lg:px-12 py-16">
      {/* Header */}
      <div className="mb-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted px-4 py-1.5 mb-6">
          <Lock size={14} strokeWidth={1.5} className="text-muted-foreground" />
          <span className="font-mono text-sm uppercase tracking-[0.12em] text-muted-foreground">
            管理员页面
          </span>
        </div>
        <h1 className="font-display text-5xl font-normal tracking-tight leading-tight mb-4">
          模型训练
        </h1>
        <p className="text-lg text-muted-foreground leading-relaxed">
          训练 XGBoost + LightGBM 模型。确保{' '}
          <code className="font-mono text-sm bg-muted px-2 py-0.5 rounded-lg">ml_A_all.xlsx</code>{' '}
          文件已放置在项目根目录。
        </p>
      </div>

      {/* Parameters */}
      <div className="bg-card rounded-2xl border border-border p-6 shadow-sm mb-6">
        <div className="flex items-center gap-3 mb-6">
          <Settings size={18} strokeWidth={1.5} className="text-accent" />
          <h2 className="text-lg font-semibold">训练参数</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
          <Field label="迭代次数 (n_estimators)" hint="推荐 200–500">
            <input
              type="number"
              value={params.n_estimators}
              onChange={e => set('n_estimators', parseInt(e.target.value) || 300)}
              min={50} max={2000} step={50}
              className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </Field>
          <Field label="学习率 (learning_rate)" hint="推荐 0.01–0.1">
            <input
              type="number"
              value={params.learning_rate}
              onChange={e => set('learning_rate', parseFloat(e.target.value) || 0.05)}
              min={0.001} max={0.5} step={0.005}
              className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </Field>
          <Field label="最大深度 (max_depth)" hint="推荐 4–8">
            <input
              type="number"
              value={params.max_depth}
              onChange={e => set('max_depth', parseInt(e.target.value) || 6)}
              min={2} max={15}
              className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </Field>
          <Field label="测试集比例 (test_size)" hint="推荐 0.15–0.25">
            <input
              type="number"
              value={params.test_size}
              onChange={e => set('test_size', parseFloat(e.target.value) || 0.2)}
              min={0.05} max={0.4} step={0.05}
              className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </Field>
        </div>

        {/* Toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { key: 'use_lgb' as const, label: '同时训练 LightGBM（自动选最优）' },
            { key: 'use_optuna' as const, label: 'Optuna 超参调优（效果更好但较慢）' },
          ].map(({ key, label }) => (
            <label
              key={key}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 cursor-pointer border-2 transition-all duration-200 ${
                params[key]
                  ? 'border-accent bg-accent/5 text-accent'
                  : 'border-border bg-white text-foreground hover:border-accent/30'
              }`}
            >
              <input
                type="checkbox"
                checked={params[key] as boolean}
                onChange={e => set(key, e.target.checked)}
                className="hidden"
              />
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                params[key] ? 'border-accent bg-accent' : 'border-border'
              }`}>
                {params[key] && (
                  <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="none">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </div>
              <span className="text-base font-medium">{label}</span>
            </label>
          ))}
        </div>

        {params.use_optuna && (
          <div className="mt-4">
            <Field label="Optuna 搜索次数" hint="每个目标搜索次数，推荐 20–50">
              <input
                type="number"
                value={params.n_optuna_trials}
                onChange={e => set('n_optuna_trials', parseInt(e.target.value) || 30)}
                min={10} max={100}
                className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent w-48"
              />
            </Field>
          </div>
        )}
      </div>

      {/* Run button */}
      <button
        onClick={handleTrain}
        disabled={running}
        className="btn-gradient flex items-center gap-3 px-8 py-4 rounded-xl text-base font-semibold mb-6 disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
      >
        {running
          ? <><Loader2 size={18} strokeWidth={1.5} className="animate-spin" />训练中…</>
          : <><Play size={18} strokeWidth={1.5} />开始训练</>
        }
      </button>

      {/* Progress */}
      {(running || jobStatus) && (
        <div className="bg-card rounded-2xl border border-border p-6 shadow-sm space-y-4 mb-6">
          <div className="flex items-center justify-between text-base">
            <span className="font-semibold flex items-center gap-2">
              {done && <CheckCircle2 size={16} strokeWidth={1.5} className="text-green-500" />}
              {failed && <AlertCircle size={16} strokeWidth={1.5} className="text-red-500" />}
              {done ? '训练完成' : failed ? '训练失败' : running ? '训练中…' : ''}
            </span>
            <span className="font-mono text-muted-foreground">{jobStatus?.progress ?? 0}%</span>
          </div>
          <div className="h-2.5 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] rounded-full transition-all duration-500"
              style={{ width: `${jobStatus?.progress ?? 0}%` }}
            />
          </div>
          {jobStatus?.current_target && !done && (
            <p className="text-base text-muted-foreground">
              正在训练：<span className="font-semibold text-foreground">{jobStatus.current_target}</span>
            </p>
          )}
        </div>
      )}

      {/* Error */}
      {(error || jobStatus?.error) && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3 mb-6">
          <AlertCircle size={18} strokeWidth={1.5} className="flex-shrink-0 mt-0.5 text-red-500" />
          <pre className="text-sm text-red-600 whitespace-pre-wrap overflow-auto max-h-40">
            {error ?? jobStatus?.error}
          </pre>
        </div>
      )}

      {/* Results table */}
      {done && jobStatus?.results && (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-border">
            <h3 className="text-lg font-semibold">训练结果</h3>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-base">
              <thead>
                <tr className="bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white">
                  {['目标变量', '状态', 'R²', 'MAE', '最佳模型', 'CV XGB', 'CV LGB'].map(h => (
                    <th key={h} className="text-left px-4 py-3 font-medium whitespace-nowrap text-sm">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {jobStatus.results.map((row, i) => (
                  <tr key={row.target} className={`border-t border-border ${i % 2 === 0 ? 'bg-white' : 'bg-muted/30'} hover:bg-accent/5 transition-colors`}>
                    <td className="px-4 py-3 font-medium">{row.target}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-1 text-sm rounded-full font-medium ${
                        row.status === 'done'
                          ? 'bg-green-100 text-green-700'
                          : 'bg-muted text-muted-foreground'
                      }`}>
                        {row.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-sm tabular-nums">
                      {row.r2 != null ? row.r2.toFixed(4) : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-sm tabular-nums">
                      {row.mae != null ? row.mae.toFixed(4) : '—'}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium">{row.best_model ?? '—'}</td>
                    <td className="px-4 py-3 font-mono text-sm text-muted-foreground">{row.cv_xgb ?? '—'}</td>
                    <td className="px-4 py-3 font-mono text-sm text-muted-foreground">{row.cv_lgb ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
