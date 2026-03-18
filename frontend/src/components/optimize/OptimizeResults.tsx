'use client'

import { Download, Star, Target, Trophy } from 'lucide-react'
import type { OptimizeResult } from '@/lib/types'

interface Props {
  result: OptimizeResult
  r2Dict: Record<string, number>
  unreliableTargets: string[]
  objectives: string[]
}

function downloadCSV(rows: Record<string, string | number>[], filename: string) {
  if (!rows.length) return
  const keys = Object.keys(rows[0])
  const header = keys.join(',')
  const body = rows.map(r => keys.map(k => r[k]).join(',')).join('\n')
  const blob = new Blob(['\uFEFF' + header + '\n' + body], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

export default function OptimizeResults({ result, r2Dict, unreliableTargets, objectives }: Props) {
  const { best_params, best_preds, best_value, n_trials, priority_targets } = result

  const formulation = Object.entries(best_params)
    .filter(([, v]) => {
      if (typeof v === 'string') return true
      return typeof v === 'number' && !isNaN(v) && v !== 0
    })
    .map(([k, v]) => ({ 特征: k, 最优值: typeof v === 'number' ? v.toFixed(4) : String(v) }))

  const displayOrder = [
    ...priority_targets,
    ...Object.keys(best_preds).filter(t => !priority_targets.includes(t)),
  ]

  const predRows = displayOrder
    .filter(t => t in best_preds)
    .map(t => ({
      目标变量: t,
      '预测产率(%)': best_preds[t].toFixed(4),
      '模型R²': (r2Dict[t] ?? 0).toFixed(3),
      备注: objectives.includes(t) ? '优化目标' : '',
    }))

  return (
    <div className="space-y-8">
      {/* Summary banner */}
      <div className="bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white rounded-2xl p-6 flex items-center gap-5 shadow-accent">
        <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
          <Trophy size={24} strokeWidth={1.5} className="text-white" />
        </div>
        <div>
          <div className="text-base text-white/70 mb-1">
            优化完成 — {n_trials} 次试验
          </div>
          <div className="font-display text-3xl font-normal">
            最优目标值：{best_value.toFixed(6)}
          </div>
        </div>
      </div>

      {/* Core predictions for objectives */}
      {objectives.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Target size={18} strokeWidth={1.5} className="text-accent" />
            <h4 className="text-lg font-semibold">优化目标预测值</h4>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {objectives.filter(t => t in best_preds).map(t => (
              <div
                key={t}
                className={`rounded-xl p-4 shadow-sm border ${
                  unreliableTargets.includes(t)
                    ? 'border-border bg-muted'
                    : 'border-transparent bg-gradient-to-br from-[#0052FF] to-[#4D7CFF] text-white shadow-accent'
                }`}
              >
                <div className={`text-sm font-medium leading-tight mb-2 ${unreliableTargets.includes(t) ? 'text-muted-foreground' : 'text-white/80'}`}>
                  {t}
                </div>
                <div className={`font-display text-3xl font-normal leading-none ${unreliableTargets.includes(t) ? 'text-foreground' : 'text-white'}`}>
                  {best_preds[t].toFixed(2)}
                  <span className={`text-base ml-1 ${unreliableTargets.includes(t) ? 'text-muted-foreground' : 'text-white/60'}`}>%</span>
                </div>
                <div className={`text-sm mt-2 font-mono ${unreliableTargets.includes(t) ? 'text-muted-foreground' : 'text-white/50'}`}>
                  R² = {(r2Dict[t] ?? 0).toFixed(3)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Best formulation */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Star size={18} strokeWidth={1.5} className="text-accent" />
            <h4 className="text-lg font-semibold">最优催化剂配方</h4>
          </div>
          <button
            onClick={() => downloadCSV(formulation, 'optimal_formulation.csv')}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-base text-muted-foreground hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all duration-150"
          >
            <Download size={16} strokeWidth={1.5} />下载配方
          </button>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-base">
            <thead>
              <tr className="bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white">
                <th className="text-left px-5 py-3 font-medium text-sm">特征</th>
                <th className="text-right px-5 py-3 font-medium text-sm">最优值</th>
              </tr>
            </thead>
            <tbody>
              {formulation.map((row, i) => (
                <tr key={row['特征']} className={`border-t border-border transition-colors hover:bg-accent/5 ${i % 2 === 0 ? 'bg-white' : 'bg-muted/20'}`}>
                  <td className="px-5 py-3 font-medium">{row['特征']}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{row['最优值']}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Full predictions */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h4 className="text-lg font-semibold">最优配方预测产率</h4>
          <button
            onClick={() => downloadCSV(predRows, 'optimal_predictions.csv')}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-base text-muted-foreground hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all duration-150"
          >
            <Download size={16} strokeWidth={1.5} />下载产率
          </button>
        </div>
        <div className="overflow-auto">
          <table className="w-full text-base">
            <thead>
              <tr className="bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white">
                <th className="text-left px-5 py-3 font-medium text-sm">目标变量</th>
                <th className="text-right px-5 py-3 font-medium text-sm">预测产率 (%)</th>
                <th className="text-right px-5 py-3 font-medium text-sm">模型 R²</th>
                <th className="text-left px-5 py-3 font-medium text-sm">备注</th>
              </tr>
            </thead>
            <tbody>
              {predRows.map((row, i) => (
                <tr key={row['目标变量']} className={`border-t border-border transition-colors hover:bg-accent/5 ${i % 2 === 0 ? 'bg-white' : 'bg-muted/20'}`}>
                  <td className="px-5 py-3 font-medium">{row['目标变量']}</td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums">{row['预测产率(%)']}</td>
                  <td className={`px-5 py-3 text-right font-mono text-sm tabular-nums ${
                    parseFloat(row['模型R²']) < 0 ? 'text-muted-foreground' : 'text-foreground'
                  }`}>{row['模型R²']}</td>
                  <td className="px-5 py-3">
                    {row['备注'] === '优化目标' && (
                      <span className="inline-flex items-center gap-1 text-sm text-accent bg-accent/10 px-2 py-0.5 rounded-full">
                        <Target size={12} strokeWidth={1.5} />优化目标
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
