'use client'

import { Download, Star, AlertTriangle, TrendingUp } from 'lucide-react'
import type { PredictResponse } from '@/lib/types'

interface Props {
  results: PredictResponse
  allTargets: string[]
}

function downloadCSV(rows: { target: string; value: number; r2: number; note: string }[], filename: string) {
  const header = '目标变量,预测产率(%),模型R²,备注'
  const body = rows.map(r => `${r.target},${r.value},${r.r2.toFixed(3)},${r.note}`).join('\n')
  const blob = new Blob(['\uFEFF' + header + '\n' + body], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
}

export default function PredictResults({ results, allTargets }: Props) {
  const { predictions, r2: r2Dict, priority_targets, unreliable_targets } = results

  const displayOrder = [
    ...priority_targets,
    ...Object.keys(predictions).filter(t => !priority_targets.includes(t)),
  ]

  const rows = displayOrder
    .filter(t => t in predictions)
    .map(t => ({
      target: t,
      value: predictions[t],
      r2: r2Dict[t] ?? 0,
      note: unreliable_targets.includes(t) ? '低可信' : priority_targets.includes(t) ? '核心指标' : '',
    }))

  return (
    <div className="space-y-8">
      {/* Core metrics */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <TrendingUp size={18} strokeWidth={1.5} className="text-accent" />
          <h3 className="text-lg font-semibold">核心产率指标</h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {priority_targets
            .filter(t => t in predictions)
            .map(t => {
              const val = predictions[t]
              const rv2 = r2Dict[t] ?? 0
              const bad = unreliable_targets.includes(t)
              return (
                <div
                  key={t}
                  className={`rounded-xl p-4 shadow-sm border ${
                    bad
                      ? 'border-border bg-muted'
                      : 'border-transparent bg-gradient-to-br from-[#0052FF] to-[#4D7CFF] text-white shadow-accent'
                  }`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <span className={`text-sm font-medium leading-tight flex-1 mr-1 ${bad ? 'text-muted-foreground' : 'text-white/80'}`}>
                      {t}
                    </span>
                    {bad
                      ? <AlertTriangle size={14} strokeWidth={1.5} className="flex-shrink-0 text-muted-foreground" />
                      : <Star size={14} strokeWidth={1.5} className="flex-shrink-0 text-white/70" />
                    }
                  </div>
                  <div className={`font-display text-3xl font-normal leading-none ${bad ? 'text-foreground' : 'text-white'}`}>
                    {val.toFixed(2)}
                    <span className={`text-base ml-1 ${bad ? 'text-muted-foreground' : 'text-white/60'}`}>%</span>
                  </div>
                  <div className={`text-sm mt-2 font-mono ${bad ? 'text-muted-foreground' : 'text-white/50'}`}>
                    R² = {rv2.toFixed(3)}
                  </div>
                </div>
              )
            })}
        </div>
      </div>

      {/* Full table */}
      <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h3 className="text-lg font-semibold">完整预测数据</h3>
          <button
            onClick={() => downloadCSV(rows, 'prediction_result.csv')}
            className="flex items-center gap-2 px-4 py-2 rounded-xl border border-border text-base text-muted-foreground hover:text-accent hover:border-accent/30 hover:bg-accent/5 transition-all duration-150"
          >
            <Download size={16} strokeWidth={1.5} />
            下载 CSV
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
              {rows.map((row, i) => (
                <tr
                  key={row.target}
                  className={`border-t border-border transition-colors hover:bg-accent/5 ${i % 2 === 0 ? 'bg-white' : 'bg-muted/20'}`}
                >
                  <td className="px-5 py-3 font-medium">{row.target}</td>
                  <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums">{row.value.toFixed(4)}</td>
                  <td className={`px-5 py-3 text-right font-mono text-sm tabular-nums ${row.r2 < 0 ? 'text-muted-foreground' : 'text-foreground'}`}>
                    {row.r2.toFixed(3)}
                  </td>
                  <td className="px-5 py-3">
                    {row.note === '低可信' && (
                      <span className="inline-flex items-center gap-1 text-sm text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full">
                        <AlertTriangle size={12} strokeWidth={1.5} />低可信
                      </span>
                    )}
                    {row.note === '核心指标' && (
                      <span className="inline-flex items-center gap-1 text-sm text-accent bg-accent/10 px-2 py-0.5 rounded-full">
                        <Star size={12} strokeWidth={1.5} />核心指标
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {unreliable_targets.some(t => t in predictions) && (
        <div className="rounded-xl border border-orange-200 bg-orange-50 px-5 py-4 flex items-start gap-3">
          <AlertTriangle size={18} strokeWidth={1.5} className="flex-shrink-0 mt-0.5 text-orange-500" />
          <p className="text-base text-orange-700 leading-relaxed">
            低可信目标的模型 R² {'<'} 0，预测结果仅供参考，不建议用于决策。
          </p>
        </div>
      )}
    </div>
  )
}
