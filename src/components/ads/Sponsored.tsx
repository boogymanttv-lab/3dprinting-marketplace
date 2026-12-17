'use client'

import { useEffect, useRef } from 'react'
import { analyticsEnabled, getAnalyticsConsent } from '@/lib/analytics'
import { adMeasurementAllowed } from '@/lib/ads'

function send(id: string, kind: 'impression' | 'click') {
  const body = JSON.stringify({ id, kind })
  try { if (navigator.sendBeacon?.('/api/ads/event', new Blob([body], { type: 'application/json' }))) return } catch { /* fall through */ }
  fetch('/api/ads/event', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {})
}

/**
 * A promoted listing or shop: the normal card, clearly labelled "Реклама", with consent-aware counting (one impression when at least half of it is visible,
 * one click per navigation). The server additionally keeps one impression and one click per visitor and day.
 */
export function SponsoredFrame({ campaignId, children, preview = false }: { campaignId: string; children: React.ReactNode; preview?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (preview || !ref.current) return
    const node = ref.current
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return
      observer.disconnect()
      if (adMeasurementAllowed(analyticsEnabled, getAnalyticsConsent())) send(campaignId, 'impression')
    }, { threshold: 0.5 })
    observer.observe(node)
    return () => observer.disconnect()
  }, [campaignId, preview])
  return (
    <div ref={ref} onClickCapture={() => { if (!preview && adMeasurementAllowed(analyticsEnabled, getAnalyticsConsent())) send(campaignId, 'click') }}>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">Реклама</p>
      {children}
    </div>
  )
}
