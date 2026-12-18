'use client'

import { useState, useEffect, useCallback } from 'react'
import Image from 'next/image'
import { trackAnalytics } from '@/lib/analytics'
import { Share2, X, ChevronLeft, ChevronRight } from 'lucide-react'

// ── Image gallery with thumbnail switching + fullscreen lightbox ────
export function ImageGallery({ images, title }: { images: string[]; title: string }) {
  const [active, setActive] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  const goPrev = useCallback(() => setActive(i => (i - 1 + images.length) % images.length), [images.length])
  const goNext = useCallback(() => setActive(i => (i + 1) % images.length), [images.length])

  // Keyboard nav while lightbox is open
  useEffect(() => {
    if (!lightboxOpen) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setLightboxOpen(false)
      if (e.key === 'ArrowLeft') goPrev()
      if (e.key === 'ArrowRight') goNext()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [lightboxOpen, goPrev, goNext])

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <div
        className="relative aspect-[4/3] bg-subtle flex items-center justify-center"
        style={{ cursor: images[active] ? 'zoom-in' : 'default' }}
        onClick={() => images[active] && setLightboxOpen(true)}
      >
        {images[active] ? (
          <Image src={images[active]} alt={title} fill sizes="(min-width: 1024px) 480px, 100vw" className="object-cover" />
        ) : null}
      </div>
      {images.length > 1 && (
        <div className="flex gap-2 p-3 overflow-x-auto">
          {images.map((img, i) => (
            <button
              key={i}
              onClick={() => setActive(i)}
              className="w-16 h-16 rounded-lg overflow-hidden border-2 flex-shrink-0 relative"
              style={{ borderColor: i === active ? '#0A0A0A' : 'transparent', background: 'none', padding: 0, cursor: 'pointer' }}
            >
              <Image src={img} alt={`${title} — снимка ${i + 1}`} fill sizes="64px" className="object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Fullscreen lightbox */}
      {lightboxOpen && images[active] && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.92)' }}
          onClick={() => setLightboxOpen(false)}
        >
          <button
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full flex items-center justify-center z-10"
            style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', cursor: 'pointer' }}
            aria-label="Затвори"
          >
            <X size={20} />
          </button>

          {images.length > 1 && (
            <>
              <button
                onClick={e => { e.stopPropagation(); goPrev() }}
                className="absolute left-2 sm:left-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center z-10"
                style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', cursor: 'pointer' }}
                aria-label="Предишна снимка"
              >
                <ChevronLeft size={22} />
              </button>
              <button
                onClick={e => { e.stopPropagation(); goNext() }}
                className="absolute right-2 sm:right-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center z-10"
                style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', cursor: 'pointer' }}
                aria-label="Следваща снимка"
              >
                <ChevronRight size={22} />
              </button>
            </>
          )}

          <div
            className="relative w-[92vw] h-[80vh] max-w-5xl z-0"
            onClick={e => e.stopPropagation()}
          >
            <Image src={images[active]} alt={title} fill sizes="90vw" className="object-contain" />
          </div>

          {images.length > 1 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-xs font-semibold px-3 py-1.5 rounded-full z-10"
              style={{ background: 'rgba(255,255,255,0.1)', color: '#fff' }}>
              {active + 1} / {images.length}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Share / copy link button ────────────────────────────────────────
export function ShareButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)

  return (
    <button
      type="button"
      onClick={async () => { await navigator.clipboard.writeText(url); trackAnalytics('public_link_shared', undefined); setCopied(true); setTimeout(() => setCopied(false), 2000) }}
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink"
    >
      <Share2 size={14} aria-hidden="true" /> <span aria-live="polite">{copied ? 'Линкът е копиран' : 'Копирай линка'}</span>
    </button>
  )
}

// ── Phone reveal button ─────────────────────────────────────────────
export function PhoneReveal({ phone }: { phone: string }) {
  const [revealed, setRevealed] = useState(false)

  return revealed ? (
    <a href={`tel:${phone.replace(/\s+/g, '')}`} className="inline-flex h-11 flex-1 items-center justify-center rounded-lg border border-line-strong bg-white px-4 text-sm font-medium text-ink tabular-nums hover:border-ink">
      {phone}
    </a>
  ) : (
    <button type="button" onClick={() => setRevealed(true)} className="inline-flex h-11 flex-1 items-center justify-center rounded-lg border border-line-strong bg-white px-4 text-sm font-medium text-ink hover:border-ink">
      Покажи телефон
    </button>
  )
}
