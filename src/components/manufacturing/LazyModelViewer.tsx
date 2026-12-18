'use client'
import dynamic from 'next/dynamic'
export type { ModelSize, ViewerSource } from './ModelViewer'
export const ModelViewer = dynamic(() => import('./ModelViewer').then(m => m.ModelViewer), {
  ssr: false,
  loading: () => <p className="rounded-xl border border-line bg-subtle p-4 text-sm text-muted">Зареждане на 3D прегледа…</p>,
})
