'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp, FlaskConical, Layers, Zap, Settings2, Thermometer, Droplets, Loader2 } from 'lucide-react'
import type { Metadata } from '@/lib/types'

interface Props {
  metadata: Metadata
  onSubmit: (features: Record<string, number | string>) => void
  loading: boolean
}

const GROUP_CONFIG: Record<string, { label: string; desc: string; icon: React.ElementType; color: string }> = {
  M:  { label: '基质 M',        desc: '基质原料，未添加留 0',       icon: Layers,       color: 'text-blue-500' },
  FM: { label: '功能基质 FM',   desc: '功能基质组分，未添加留 0',    icon: Zap,          color: 'text-purple-500' },
  Z:  { label: '分子筛 Z',      desc: '分子筛组分，未添加留 0',      icon: FlaskConical, color: 'text-green-500' },
  FZ: { label: '功能分子筛 FZ', desc: '功能分子筛组分，未添加留 0',  icon: FlaskConical, color: 'text-teal-500' },
  L:  { label: '理化性质 L',    desc: '催化剂理化性质测量值',         icon: Droplets,     color: 'text-orange-500' },
  T:  { label: '操作条件 T',    desc: 'FCC 装置操作条件',            icon: Thermometer,  color: 'text-red-500' },
}

const GROUP_ORDER = ['M', 'FM', 'Z', 'FZ', 'L', 'T']

function buildInitialValues(metadata: Metadata): Record<string, number | string> {
  const vals: Record<string, number | string> = {}
  for (const col of metadata.feature_cols) {
    const bounds = metadata.bounds[col]
    const prefix = col.split('_')[0]
    const isComp = ['M', 'FM', 'Z', 'FZ'].some(p => prefix.startsWith(p))
    vals[col] = isComp ? 0 : (bounds ? bounds[2] : 0)
  }
  if (metadata.oil_classes.length > 0) {
    vals['原料油'] = metadata.oil_classes[0]
  }
  return vals
}

function FeatureInput({
  col, bounds, value, onChange, isComp,
}: {
  col: string; bounds?: [number, number, number]; value: number; onChange: (v: number) => void; isComp: boolean
}) {
  const min = bounds ? bounds[0] : 0
  const max = bounds ? bounds[1] : 100
  const label = col.includes('_') ? col.split('_').slice(1).join('_') : col

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium text-muted-foreground truncate" title={col}>
        {label}
      </label>
      <input
        type="number"
        value={value}
        onChange={e => onChange(parseFloat(e.target.value) || 0)}
        min={min}
        max={max}
        step={isComp ? 0.1 : 0.01}
        placeholder={bounds ? `${min.toFixed(1)}–${max.toFixed(1)}` : '0'}
        className="w-full rounded-lg border border-border px-3 py-2.5 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent transition-all"
      />
    </div>
  )
}

function GroupSection({
  groupKey, cols, metadata, values, onChange,
}: {
  groupKey: string; cols: string[]; metadata: Metadata; values: Record<string, number | string>; onChange: (col: string, val: number) => void
}) {
  const [open, setOpen] = useState(groupKey === 'T' || groupKey === 'L')
  const cfg = GROUP_CONFIG[groupKey] ?? { label: groupKey, desc: '', icon: Settings2, color: 'text-gray-500' }
  const Icon = cfg.icon
  const isComp = ['M', 'FM', 'Z', 'FZ'].includes(groupKey)

  if (!cols.length) return null

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-5 py-4 bg-white hover:bg-muted transition-colors duration-150 group"
      >
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0`}>
            <Icon size={18} strokeWidth={1.5} className={cfg.color} />
          </div>
          <div className="text-left">
            <div className="text-base font-semibold text-foreground">{cfg.label}</div>
            <div className="text-sm text-muted-foreground">{cfg.desc}</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-muted-foreground font-mono">{cols.length} 个特征</span>
          {open
            ? <ChevronUp size={16} strokeWidth={1.5} className="text-muted-foreground" />
            : <ChevronDown size={16} strokeWidth={1.5} className="text-muted-foreground" />
          }
        </div>
      </button>

      {open && (
        <div className="p-5 border-t border-border bg-muted/20">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {cols.map(col => (
              <FeatureInput
                key={col}
                col={col}
                bounds={metadata.bounds[col]}
                value={(values[col] as number) ?? 0}
                onChange={v => onChange(col, v)}
                isComp={isComp}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function FeatureForm({ metadata, onSubmit, loading }: Props) {
  const [values, setValues] = useState<Record<string, number | string>>(
    () => buildInitialValues(metadata)
  )

  const handleChange = (col: string, val: number) => {
    setValues(prev => ({ ...prev, [col]: val }))
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSubmit(values)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {GROUP_ORDER.map(gk => (
        <GroupSection
          key={gk}
          groupKey={gk}
          cols={metadata.groups[gk] ?? []}
          metadata={metadata}
          values={values}
          onChange={handleChange}
        />
      ))}

      {/* Oil type */}
      {metadata.oil_classes.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <label className="block text-base font-semibold text-foreground mb-3">原料油类型</label>
          <select
            value={(values['原料油'] as string) ?? metadata.oil_classes[0]}
            onChange={e => setValues(prev => ({ ...prev, ['原料油']: e.target.value }))}
            className="w-full rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer transition-all"
          >
            {metadata.oil_classes.map(cls => (
              <option key={cls} value={cls}>{cls}</option>
            ))}
          </select>
        </div>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={loading}
        className="btn-gradient w-full py-4 rounded-xl text-base font-semibold flex items-center justify-center gap-3 disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
      >
        {loading ? (
          <>
            <Loader2 size={18} strokeWidth={1.5} className="animate-spin" />
            预测中…
          </>
        ) : (
          <>
            <FlaskConical size={18} strokeWidth={1.5} />
            开始预测
          </>
        )}
      </button>
    </form>
  )
}

