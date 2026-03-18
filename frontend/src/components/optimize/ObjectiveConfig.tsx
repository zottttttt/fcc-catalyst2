'use client'

import { Star, AlertTriangle } from 'lucide-react'
import type { ObjectiveItem } from '@/lib/types'

interface TargetRow {
  target: string
  r2: number
  isPriority: boolean
  isUnreliable: boolean
}

interface Props {
  targets: TargetRow[]
  objectives: Map<string, ObjectiveItem & { enabled: boolean }>
  onChange: (target: string, field: string, value: unknown) => void
}

const WEIGHT_PRESETS = [
  { label: '不参与', value: 0, enabled: false },
  { label: '低', value: 0.5, enabled: true },
  { label: '中', value: 1.0, enabled: true },
  { label: '高', value: 2.0, enabled: true },
]

export default function ObjectiveConfig({ targets, objectives, onChange }: Props) {
  return (
    <div className="rounded-xl border border-border overflow-hidden shadow-sm">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] text-white grid grid-cols-[1fr_220px_1fr]">
        <div className="px-5 py-3 text-sm font-medium">目标变量</div>
        <div className="px-5 py-3 text-sm font-medium">你希望它</div>
        <div className="px-5 py-3 text-sm font-medium">优先级</div>
      </div>

      {/* Rows */}
      {targets.map(({ target, r2, isPriority, isUnreliable }) => {
        const obj = objectives.get(target)
        const enabled = obj?.enabled ?? false
        const currentWeight = obj?.weight ?? 1

        const handleWeight = (preset: typeof WEIGHT_PRESETS[0]) => {
          onChange(target, 'enabled', preset.enabled)
          onChange(target, 'weight', preset.value)
        }

        const activePreset = enabled
          ? WEIGHT_PRESETS.find(p => p.enabled && p.value === currentWeight) ?? null
          : WEIGHT_PRESETS[0]

        return (
          <div
            key={target}
            className={`grid grid-cols-[1fr_220px_1fr] border-t border-border
              transition-colors duration-100 ${enabled ? 'bg-white' : 'bg-muted/30'}`}
          >
            {/* Target name */}
            <div className="px-5 py-3 flex items-center gap-2">
              {isUnreliable
                ? <AlertTriangle size={14} strokeWidth={1.5} className="text-orange-400 flex-shrink-0" />
                : isPriority
                ? <Star size={14} strokeWidth={1.5} className="text-accent flex-shrink-0" />
                : <span className="w-3.5" />
              }
              <div>
                <div className={`text-base font-medium ${!enabled ? 'text-muted-foreground' : 'text-foreground'}`}>{target}</div>
                <div className="text-sm text-muted-foreground font-mono">R² = {r2.toFixed(3)}</div>
              </div>
            </div>

            {/* Direction */}
            <div className="px-5 py-3 flex items-center">
              <div className={`flex rounded-lg border border-border overflow-hidden ${!enabled ? 'opacity-40' : ''}`}>
                <button
                  type="button"
                  onClick={() => onChange(target, 'direction', 'maximize')}
                  className={`px-4 py-1.5 text-sm transition-colors duration-100 ${
                    obj?.direction === 'maximize'
                      ? 'bg-[#0052FF] text-white font-semibold'
                      : 'bg-white text-slate-400 font-normal hover:bg-muted'
                  }`}
                >
                  ↑ 越高越好
                </button>
                <button
                  type="button"
                  onClick={() => onChange(target, 'direction', 'minimize')}
                  className={`px-4 py-1.5 text-sm border-l border-border transition-colors duration-100 ${
                    obj?.direction === 'minimize'
                      ? 'bg-[#0052FF] text-white font-semibold'
                      : 'bg-white text-slate-400 font-normal hover:bg-muted'
                  }`}
                >
                  ↓ 越低越好
                </button>
              </div>
            </div>

            {/* Weight presets */}
            <div className="px-5 py-3 flex items-center">
              <div className="flex rounded-lg border border-border overflow-hidden">
                {WEIGHT_PRESETS.map((preset, i) => {
                  const isActive = activePreset?.label === preset.label
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleWeight(preset)}
                      className={`px-4 py-1.5 text-sm transition-colors duration-100 ${
                        i > 0 ? 'border-l border-border' : ''
                      } ${
                        isActive
                          ? preset.enabled
                            ? 'bg-[#0052FF] text-white font-semibold'
                            : 'bg-muted text-muted-foreground font-semibold'
                          : 'bg-white text-slate-400 font-normal hover:bg-muted'
                      }`}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
