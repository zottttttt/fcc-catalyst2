import type {
  Metadata,
  PredictRequest,
  PredictResponse,
  OptimizeRequest,
  OptimizeJobStatus,
  TrainRequest,
  TrainJobStatus,
  ModelStatus,
} from './types'

const BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') ??
  'http://localhost:8000'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    throw new Error(`API ${path} → ${res.status}: ${text}`)
  }
  return res.json() as Promise<T>
}

export const api = {
  getStatus: () =>
    request<ModelStatus>('/api/status'),

  getMetadata: () =>
    request<Metadata>('/api/metadata'),

  predict: (body: PredictRequest) =>
    request<PredictResponse>('/api/predict', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  startOptimize: (body: OptimizeRequest) =>
    request<{ job_id: string }>('/api/optimize', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  pollOptimize: (jobId: string) =>
    request<OptimizeJobStatus>(`/api/optimize/${jobId}`),

  startTrain: (body: TrainRequest) =>
    request<{ job_id: string }>('/api/train', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  pollTrain: (jobId: string) =>
    request<TrainJobStatus>(`/api/train/${jobId}`),
}
