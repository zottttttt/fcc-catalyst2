'use client'

import { useEffect, useState } from 'react'
import { FlaskConical, AlertCircle, Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import type { Metadata, PredictResponse } from '@/lib/types'
import FeatureForm from '@/components/predict/FeatureForm'
import PredictResults from '@/components/predict/PredictResults'

export default function PredictPage() {
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [predicting, setPredicting] = useState(false)
  const [results, setResults] = useState<PredictResponse | null>(null)
  const [predError, setPredError] = useState<string | null>(null)

  useEffect(() => {
    api.getMetadata()
      .then(data => {
        if (!data.trained) {
          setMetaError('模型尚未训练，请前往 /admin/train 页面完成训练。')
        } else {
          setMetadata(data)
        }
      })
      .catch(err => setMetaError(`无法连接到 API：${err.message}`))
  }, [])

  const handleSubmit = async (features: Record<string, number | string>) => {
    setPredicting(true)
    setPredError(null)
    setResults(null)
    try {
      const res = await api.predict({ features })
      setResults(res)
      setTimeout(() => {
        document.getElementById('predict-results')?.scrollIntoView({ behavior: 'smooth' })
      }, 100)
    } catch (err: unknown) {
      setPredError((err as Error).message)
    } finally {
      setPredicting(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-12 py-20">
      {/* Page header */}
      <div className="mb-16">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/5 px-4 py-1.5 mb-8">
          <FlaskConical size={14} strokeWidth={1.5} className="text-accent" />
          <span className="font-mono text-sm uppercase tracking-[0.12em] text-accent">
            产率预测
          </span>
        </div>

        <h1 className="font-display text-6xl lg:text-7xl tracking-tight leading-[1.05] mb-7">
          催化剂<br />
          <span className="gradient-text">产率预测</span>
        </h1>
        <p className="text-xl text-muted-foreground max-w-2xl leading-relaxed">
          输入催化剂配方组成和操作条件，系统将调用机器学习模型预测 22 个产率目标的输出值。
        </p>
      </div>

      {/* Loading */}
      {!metadata && !metaError && (
        <div className="flex items-center gap-4 py-20 text-muted-foreground">
          <Loader2 size={22} strokeWidth={1.5} className="animate-spin text-accent" />
          <span className="text-lg">正在加载模型元数据…</span>
        </div>
      )}

      {/* Error */}
      {metaError && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 flex items-start gap-4">
          <AlertCircle size={22} strokeWidth={1.5} className="flex-shrink-0 mt-0.5 text-red-500" />
          <div>
            <p className="font-semibold text-lg mb-1 text-red-700">无法加载模型</p>
            <p className="text-base text-red-600">{metaError}</p>
          </div>
        </div>
      )}

      {/* Main content */}
      {metadata && (
        <div className="space-y-20">
          {/* Form section */}
          <section>
            <div className="flex items-center gap-3 mb-6">
              <div className="h-px flex-1 bg-border" />
              <span className="font-mono text-sm uppercase tracking-[0.12em] text-muted-foreground">输入配方参数</span>
              <div className="h-px flex-1 bg-border" />
            </div>
            <FeatureForm
              metadata={metadata}
              onSubmit={handleSubmit}
              loading={predicting}
            />
          </section>

          {/* Prediction error */}
          {predError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6 flex items-start gap-4">
              <AlertCircle size={22} strokeWidth={1.5} className="flex-shrink-0 text-red-500" />
              <p className="text-base text-red-600">{predError}</p>
            </div>
          )}

          {/* Results */}
          {results && (
            <section id="predict-results">
              <div className="flex items-center gap-3 mb-8">
                <div className="h-px flex-1 bg-border" />
                <span className="font-mono text-sm uppercase tracking-[0.12em] text-muted-foreground">预测结果</span>
                <div className="h-px flex-1 bg-border" />
              </div>
              <PredictResults
                results={results}
                allTargets={metadata.feature_cols}
              />
            </section>
          )}
        </div>
      )}
    </div>
  )
}
