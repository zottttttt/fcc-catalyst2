'use client'

import { useEffect, useState, useRef } from 'react'
import { RotateCcw, AlertCircle, Loader2, Play, CheckCircle2 } from 'lucide-react'
import { api } from '@/lib/api'
import type { Metadata, ObjectiveItem, OptimizeJobStatus } from '@/lib/types'
import ObjectiveConfig from '@/components/optimize/ObjectiveConfig'
import SearchSpaceConfig from '@/components/optimize/SearchSpaceConfig'
import OptimizeResults from '@/components/optimize/OptimizeResults'

type ObjState = ObjectiveItem & { enabled: boolean }

function StepLabel({ n, label, done }: { n: number; label: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-4 mb-6">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-semibold text-base flex-shrink-0 shadow-sm ${
        done
          ? 'bg-gradient-to-br from-[#0052FF] to-[#4D7CFF] text-white'
          : 'bg-muted text-muted-foreground border border-border'
      }`}>
        {done ? <CheckCircle2 size={16} strokeWidth={2} /> : n}
      </div>
      <h2 className="text-lg font-semibold text-foreground">{label}</h2>
    </div>
  )
}

export default function OptimizePage() {
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [objectives, setObjectives] = useState<Map<string, ObjState>>(new Map())
  const [activeGroups, setActiveGroups] = useState<string[]>(['M', 'FM', 'Z', 'FZ'])
  const [optimizeL, setOptimizeL] = useState(false)
  const [optimizeT, setOptimizeT] = useState(false)
  const [fixedFeatures, setFixedFeatures] = useState<Record<string, number | string>>({})
  const [nTrials, setNTrials] = useState(200)
  const [seed, setSeed] = useState(42)
  const [running, setRunning] = useState(false)
  const [jobStatus, setJobStatus] = useState<OptimizeJobStatus | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    api.getMetadata()
      .then(data => {
        if (!data.trained) {
          setMetaError('模型尚未训练，请前往 /admin/train 页面完成训练。')
          return
        }
        setMetadata(data)
        api.getStatus().then(status => {
          const targets = status.targets ?? []
          const displayOrder = [
            ...data.priority_targets.filter(t => targets.includes(t)),
            ...targets.filter(t => !data.priority_targets.includes(t)),
          ]
          const map = new Map<string, ObjState>()
          displayOrder.forEach(t => {
            map.set(t, {
              target: t,
              direction: 'maximize',
              weight: data.unreliable_targets.includes(t) ? 0 : 1,
              enabled: data.priority_targets.includes(t) && !data.unreliable_targets.includes(t),
            })
          })
          setObjectives(map)
        })
        const fixed: Record<string, number | string> = {}
        for (const col of data.groups['T'] ?? []) {
          fixed[col] = data.bounds[col]?.[2] ?? 500
        }
        fixed['原料油'] = data.oil_classes[0] ?? ''
        setFixedFeatures(fixed)
      })
      .catch(err => setMetaError(`无法连接到 API：${err.message}`))
  }, [])

  useEffect(() => {
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [])

  const handleObjChange = (target: string, field: string, value: unknown) => {
    setObjectives(prev => {
      const next = new Map(prev)
      const cur = next.get(target)!
      next.set(target, { ...cur, [field]: value })
      return next
    })
  }

  const toggleGroup = (g: string) => {
    setActiveGroups(prev =>
      prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g]
    )
  }

  const enabledObjectives = [...objectives.values()].filter(o => o.enabled && o.weight > 0)

  const handleRun = async () => {
    if (!metadata || enabledObjectives.length === 0 || activeGroups.length === 0) return
    setRunning(true)
    setRunError(null)
    setJobStatus(null)
    try {
      const { job_id } = await api.startOptimize({
        objectives: enabledObjectives.map(o => ({
          target: o.target,
          direction: o.direction,
          weight: o.weight,
        })),
        active_groups: activeGroups,
        optimize_L: optimizeL,
        optimize_T: optimizeT,
        n_trials: nTrials,
        seed,
        fixed_features: fixedFeatures,
      })
      pollRef.current = setInterval(async () => {
        try {
          const status = await api.pollOptimize(job_id)
          setJobStatus(status)
          if (status.status === 'done' || status.status === 'error') {
            clearInterval(pollRef.current!)
            setRunning(false)
            if (status.status === 'done') {
              setTimeout(() => {
                document.getElementById('opt-results')?.scrollIntoView({ behavior: 'smooth' })
              }, 100)
            }
          }
        } catch (e) {
          clearInterval(pollRef.current!)
          setRunError((e as Error).message)
          setRunning(false)
        }
      }, 2000)
    } catch (err: unknown) {
      setRunError((err as Error).message)
      setRunning(false)
    }
  }

  if (!metadata && !metaError) {
    return (
      <div className="max-w-6xl mx-auto px-6 lg:px-12 py-20 flex items-center gap-4 text-muted-foreground">
        <Loader2 size={22} strokeWidth={1.5} className="animate-spin text-accent" />
        <span className="text-lg">正在加载模型元数据…</span>
      </div>
    )
  }

  if (metaError) {
    return (
      <div className="max-w-6xl mx-auto px-6 lg:px-12 py-20">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 flex items-start gap-4">
          <AlertCircle size={22} strokeWidth={1.5} className="flex-shrink-0 mt-0.5 text-red-500" />
          <div>
            <p className="font-semibold text-lg mb-1 text-red-700">无法加载模型</p>
            <p className="text-base text-red-600">{metaError}</p>
          </div>
        </div>
      </div>
    )
  }

  const targetRows = [...objectives.values()].map(o => ({
    target: o.target,
    r2: 0,
    isPriority: metadata!.priority_targets.includes(o.target),
    isUnreliable: metadata!.unreliable_targets.includes(o.target),
  }))

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-12 py-20">
      {/* Page header */}
      <div className="mb-16">
        <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/5 px-4 py-1.5 mb-8">
          <RotateCcw size={14} strokeWidth={1.5} className="text-accent" />
          <span className="font-mono text-sm uppercase tracking-[0.12em] text-accent">
            反向设计
          </span>
        </div>
        <h1 className="font-display text-6xl lg:text-7xl tracking-tight leading-[1.05] mb-7">
          反向<br />
          <span className="gradient-text">催化剂设计</span>
        </h1>
        <p className="text-xl text-muted-foreground max-w-2xl leading-relaxed">
          设定产率目标与优化方向，系统通过贝叶斯优化自动搜索最优催化剂配方。
        </p>
      </div>

      <div className="space-y-14">
        {/* Step 1 */}
        <section className="bg-card rounded-2xl border border-border p-6 shadow-sm">
          <StepLabel n={1} label="设置优化目标" />
          {objectives.size > 0 && (
            <ObjectiveConfig
              targets={targetRows}
              objectives={objectives}
              onChange={handleObjChange}
            />
          )}
          {enabledObjectives.length > 0 && (
            <p className="mt-3 text-base text-muted-foreground">
              已选择 <span className="font-semibold text-accent">{enabledObjectives.length}</span> 个目标：
              {enabledObjectives.map(o => `${o.target}(${o.direction === 'maximize' ? '↑' : '↓'})`).join('、')}
            </p>
          )}
        </section>

        {/* Step 2 */}
        <section className="bg-card rounded-2xl border border-border p-6 shadow-sm">
          <StepLabel n={2} label="搜索空间配置" />
          <SearchSpaceConfig
            metadata={metadata!}
            activeGroups={activeGroups}
            optimizeL={optimizeL}
            optimizeT={optimizeT}
            fixedFeatures={fixedFeatures}
            onToggleGroup={toggleGroup}
            onToggleL={setOptimizeL}
            onToggleT={setOptimizeT}
            onFixedChange={(col, val) => setFixedFeatures(prev => ({ ...prev, [col]: val }))}
          />
        </section>

        {/* Step 3 */}
        <section className="bg-card rounded-2xl border border-border p-6 shadow-sm">
          <StepLabel n={3} label="运行参数" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="flex flex-col gap-2">
              <label className="text-base font-medium text-foreground">
                优化试验次数（50 – 2000）
              </label>
              <input
                type="number"
                value={nTrials}
                onChange={e => setNTrials(Math.max(50, Math.min(2000, parseInt(e.target.value) || 200)))}
                min={50} max={2000} step={50}
                className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <p className="text-sm text-muted-foreground">推荐 200–500 次，越多越精准但耗时更长</p>
            </div>
            <div className="flex flex-col gap-2">
              <label className="text-base font-medium text-foreground">随机种子</label>
              <input
                type="number"
                value={seed}
                onChange={e => setSeed(parseInt(e.target.value) || 42)}
                min={0} max={9999}
                className="rounded-xl border border-border px-4 py-3 text-base bg-white focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <p className="text-sm text-muted-foreground">保持默认值 42 即可。相同种子保证每次运行结果一致，方便对比实验。</p>
            </div>
          </div>
        </section>

        {/* Step 4: Run */}
        <section className="bg-card rounded-2xl border border-border p-6 shadow-sm">
          <StepLabel n={4} label="运行优化" done={jobStatus?.status === 'done'} />

          {enabledObjectives.length === 0 && (
            <p className="text-base text-muted-foreground mb-4 bg-muted rounded-xl px-4 py-3">
              请先在步骤 1 中启用至少一个优化目标
            </p>
          )}
          {activeGroups.length === 0 && (
            <p className="text-base text-muted-foreground mb-4 bg-muted rounded-xl px-4 py-3">
              请先在步骤 2 中选择至少一个参与优化的配方组
            </p>
          )}

          <button
            onClick={handleRun}
            disabled={running || enabledObjectives.length === 0 || activeGroups.length === 0}
            className="btn-gradient flex items-center gap-3 px-8 py-4 rounded-xl text-base font-semibold disabled:opacity-40 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none"
          >
            {running
              ? <><Loader2 size={18} strokeWidth={1.5} className="animate-spin" />优化中…</>
              : <><Play size={18} strokeWidth={1.5} />开始贝叶斯优化</>
            }
          </button>

          {/* Progress */}
          {(running || jobStatus) && (
            <div className="mt-6 space-y-3">
              <div className="flex items-center justify-between text-base">
                <span className="font-medium text-foreground">
                  {jobStatus?.status === 'done' ? '优化完成 ✓' :
                   jobStatus?.status === 'error' ? '优化失败' :
                   jobStatus?.status === 'running' ? '正在优化…' : '准备中…'}
                </span>
                <span className="font-mono text-muted-foreground">{jobStatus?.progress ?? 0}%</span>
              </div>
              <div className="h-2.5 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#0052FF] to-[#4D7CFF] rounded-full transition-all duration-500"
                  style={{ width: `${jobStatus?.progress ?? 0}%` }}
                />
              </div>
              {jobStatus?.best_value != null && (
                <p className="text-base text-muted-foreground">
                  当前最优目标值：<span className="font-semibold text-accent">{jobStatus.best_value.toFixed(6)}</span>
                </p>
              )}
            </div>
          )}

          {/* Error */}
          {(runError || jobStatus?.error) && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
              <AlertCircle size={18} strokeWidth={1.5} className="flex-shrink-0 mt-0.5 text-red-500" />
              <p className="text-base text-red-600">{runError ?? jobStatus?.error}</p>
            </div>
          )}
        </section>

        {/* Results */}
        {jobStatus?.status === 'done' && jobStatus.result && (
          <section id="opt-results">
            <OptimizeResults
              result={jobStatus.result}
              r2Dict={{}}
              unreliableTargets={metadata!.unreliable_targets}
              objectives={enabledObjectives.map(o => o.target)}
            />
          </section>
        )}
      </div>
    </div>
  )
}
