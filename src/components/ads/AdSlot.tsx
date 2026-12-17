'use client'

import { getImageProps } from 'next/image'
import { useEffect, useRef } from 'react'
import { analyticsEnabled, getAnalyticsConsent } from '@/lib/analytics'
import { adMeasurementAllowed, type PublicAd } from '@/lib/ads'

/** Measurement respects the consent mechanism: with analytics configured it needs an explicit "granted"; without it nothing identifying is stored anyway. */
function measurementAllowed() {
  return adMeasurementAllowed(analyticsEnabled, getAnalyticsConsent())
}

function send(id: string, kind: 'impression' | 'click') {
  const body = JSON.stringify({ id, kind })
  try {
    if (navigator.sendBeacon?.('/api/ads/event', new Blob([body], { type: 'application/json' }))) return
  } catch { /* fall through */ }
  fetch('/api/ads/event', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true }).catch(() => {})
}

// 1x1 transparent GIF: the <img> fallback used while no <source> matches, so narrow screens download nothing.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/**
 * Ad image that is only fetched where the ad is shown (>= 1560px, the side slots) but is discoverable by the
 * preload scanner there (eager), so it neither loads on phones nor arrives late after hydration.
 * `unoptimized`: the image is served straight from our own storage (<= 1 MB, validated on upload), not through the
 * third-party image proxy the rest of the site uses, so an ad view never reaches a third party.
 */
function AdImage({ src, alt, always }: { src: string; alt: string; always: boolean }) {
  const { props } = getImageProps({ src, alt, fill: true, sizes: '300px', loading: 'eager', unoptimized: true })
  const { src: direct, ...img } = props
  return (
    <picture>
      <source media={always ? 'all' : '(min-width: 1560px)'} srcSet={direct} />
      <img {...img} alt={alt} src={always ? direct : BLANK} className="object-cover" />
    </picture>
  )
}

/** A single clearly labelled ad: fixed 1:2 box (no layout shift), no script, link marked sponsored. */
export function AdSlot({ ad, preview = false, wide = false }: { ad: PublicAd; preview?: boolean; wide?: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    if (preview || !ref.current) return
    const key = `ad:imp:${ad.id}:${new Date().toISOString().slice(0, 10)}`
    const node = ref.current
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return
      observer.disconnect()
      try {
        if (sessionStorage.getItem(key) || !measurementAllowed()) return
        sessionStorage.setItem(key, '1')
      } catch { if (!measurementAllowed()) return }
      send(ad.id, 'impression')
    }, { threshold: 0.5 })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ad.id, preview])

  return (
    <aside aria-label="Реклама" className="w-full">
      <a ref={ref} href={ad.target_url} target="_blank" rel="sponsored nofollow noopener noreferrer"
        onClick={() => { if (!preview && measurementAllowed()) send(ad.id, 'click') }}
        className="group block rounded-xl focus-visible:outline-offset-4">
        <span className={`relative block w-full overflow-hidden rounded-xl border border-line bg-subtle ${wide ? 'aspect-[4/1]' : 'aspect-[1/2]'}`}>
          <AdImage src={ad.image_url} alt={ad.image_alt || ad.title} always={preview || wide} />
          <span className="absolute top-2 left-2 rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-muted">Реклама</span>
        </span>
        <span className="mt-2 block truncate text-xs font-medium text-ink group-hover:underline">{ad.title}</span>
        <span className="block truncate text-[11px] text-muted">Спонсорирано · {ad.advertiser}</span>
      </a>
    </aside>
  )
}
