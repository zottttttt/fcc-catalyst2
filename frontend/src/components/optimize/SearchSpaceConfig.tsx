'use client'

import { Settings2 } from 'lucide-react'
import type { Metadata } from '@/lib/types'

const COMP_GROUPS = ['M', 'FM', 'Z', 'FZ']
const COMP_LABELS: Record<string, string> = {
  M: '基质 M', FM: '功能基质 FM', Z: '分子筛 Z', FZ: '功能分子筛 FZ',
}

interface Props {
  metadata: Metadata
  activeGroups: string[]
  optimizeL: boolean
  optimizeT: boolean
  fixedFeatures: Record<string, number | string>
  onToggleGroup: (g: string) => void
  onToggleL: (v: boolean) => void
  onToggleT: (v: boolean) => void
  onFixedChange: (col: string, val: number | string) => void
}

export default function SearchSpaceConfig({
  metadata,
  activeGroups,
  optimizeL,
  optimizeT,
  fixedFeatures,
  onToggleGroup,
  onToggleL,
  onToggleT,
  onFixedChange,
}: Props) {
  return (
    <div className="space-y-6">
      {/* Composition groups */}
      <div>
        <p className="text-sm font-medium text-muted-foreground mb-3">
          配方特征组（选中 = 参与优化）
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {COMP_GROUPS.map(g => (
            <label
              key={g}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 cursor-pointer border-2 transition-all duration-200 ${
                activeGroups.includes(g)
                  ? 'border-accent bg-accent/5 text-accent'
                  : 'border-border bg-white text-foreground hover:border-accent/30'
              }`}
            >
              <input
                type="checkbox"
                checked={activeGroups.includes(g)}
                onChange={() => onToggleGroup(g)}
                className="hidden"
              />
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                activeGroups.includes(g) ? 'border-accent bg-accent' : 'border-border'
              }`}>
                {activeGroups.includes(g) && (
                  <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="none">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </div>
              <span className="text-base font-medium">{COMP_LABELS[g]}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Other groups */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {[
          { key: 'L', label: '同时优化理化性质 L', value: optimizeL, toggle: onToggleL },
          { key: 'T', label: '同时优化操作条件 T', value: optimizeT, toggle: onToggleT },
        ].map(({ key, label, value, toggle }) => (
          <label
            key={key}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 cursor-pointer border-2 transition-all duration-200 ${
              value ? 'border-accent bg-accent/5 text-accent' : 'border-border bg-white text-foreground hover:border-accent/30'
            }`}
          >
            <input
              type="checkbox"
              checked={value}
              onChange={e => toggle(e.target.checked)}
              className="hidden"
            />
            <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
              value ? 'border-accent bg-accent' : 'border-border'
            }`}>
              {value && (
                <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="none">
                  <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </div>
            <span className="text-base font-medium">{label}</span>
          </label>
        ))}
      </div>

      {/* Fixed values for T (if not optimizing) */}
      {!optimizeT && (metadata.groups['T'] ?? []).length > 0 && (
        <div className="rounded-xl border border-border bg-muted/20 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Settings2 size={16} strokeWidth={1.5} className="text-accent" />
            <span className="text-base font-semibold">固定操作条件</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(metadata.groups['T'] ?? []).map(col => {
              const bounds = metadata.bounds[col]
              return (
                <div key={col} className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium text-muted-foreground truncate" title={col}>
                    {col.split('_').slice(1).join('_') || col}
                  </label>
                  <input
                    type="number"
                    value={(fixedFeatures[col] as number) ?? (bounds ? bounds[2] : 0)}
                    onChange={e => onFixedChange(col, parseFloat(e.target.value) || 0)}
                    min={bounds ? bounds[0] : undefined}
                    max={bounds ? bounds[1] : undefined}
                    step={1}
                    className="rounded-lg border border-border px-3 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent transition-all"
                  />
                  {bounds && (
                    <span className="text-sm text-muted-foreground font-mono">
                      {bounds[0].toFixed(1)} – {bounds[1].toFixed(1)}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Fixed oil */}
      <div className="rounded-xl border border-border bg-card p-5">
        <label className="block text-base font-semibold text-foreground mb-3">
          固定原料油类型
        </label>
        <select
          value={(fixedFeatures['原料油'] as string) ?? metadata.oil_classes[0]}
          onChange={e => onFixedChange('原料油', e.target.value)}
          className="w-full rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer transition-all"
        >
          {metadata.oil_classes.map(cls => (
            <option key={cls} value={cls}>{cls}</option>
          ))}
        </select>
      </div>
    </div>
  )
}
