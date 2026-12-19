'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { ProductImage } from '@/components/listings/ProductImage'
import { trackAnalytics } from '@/lib/analytics'
import { Share2, X, ChevronLeft, ChevronRight } from 'lucide-react'

// ── Image gallery with thumbnail switching + fullscreen lightbox ────
export function ImageGallery({ images, title }: { images: string[]; title: string }) {
  const [active, setActive] = useState(0)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const goPrev = useCallback(() => setActive(i => (i - 1 + images.length) % images.length), [images.length])
  const goNext = useCallback(() => setActive(i => (i + 1) % images.length), [images.length])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (lightboxOpen && !element.open) element.showModal()
    if (!lightboxOpen && element.open) element.close()
  }, [lightboxOpen])

  return (
    <div className="listing-gallery">
      {images[active] ? (
        <button type="button" onClick={() => setLightboxOpen(true)} aria-label="Увеличи снимката"
          className="relative flex aspect-[5/4] w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-subtle">
          <ProductImage src={images[active]} alt={title} sizes="(min-width: 1024px) 60vw, 100vw" className="object-contain" />
          <span className="absolute right-3 bottom-3 rounded-md bg-white/90 px-2.5 py-1.5 text-xs font-medium text-ink">Увеличи</span>
        </button>
      ) : <div className="flex aspect-[5/4] items-center justify-center rounded-lg border border-line bg-subtle text-sm text-muted">Няма добавени снимки</div>}
      {images.length > 1 && <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Снимки на обявата">
        {images.map((img, i) => <button key={i} type="button" onClick={() => setActive(i)} aria-pressed={i === active}
          aria-label={`Снимка ${i + 1} от ${images.length}`}
          className={`relative size-16 shrink-0 overflow-hidden rounded-md border-2 ${i === active ? 'border-gold' : 'border-line'}`}>
          <ProductImage src={img} alt="" sizes="64px" thumbnail={64} className="object-cover" />
        </button>)}
      </div>}
      <dialog ref={dialog} onClose={() => setLightboxOpen(false)} onClick={e => { if (e.target === e.currentTarget) setLightboxOpen(false) }}
        onKeyDown={e => { if (e.key === 'ArrowLeft' && images.length > 1) goPrev(); if (e.key === 'ArrowRight' && images.length > 1) goNext() }}
        aria-label="Преглед на снимката" className="gallery-dialog m-auto w-[min(94vw,1100px)] max-w-none rounded-lg border border-line bg-white p-3 backdrop:bg-black/80">
        {lightboxOpen && images[active] && <div className="relative h-[70vh]">
          <ProductImage src={images[active]} alt={title} sizes="90vw" className="object-contain" />
        </div>}
        <div className="mt-2 flex items-center justify-between gap-2">
          <button type="button" className="gallery-control" disabled={images.length < 2} onClick={goPrev} aria-label="Предишна снимка"><ChevronLeft size={18} /></button>
          <span className="text-sm text-muted">{active + 1} / {images.length}</span>
          <button type="button" className="gallery-control" disabled={images.length < 2} onClick={goNext} aria-label="Следваща снимка"><ChevronRight size={18} /></button>
          <button type="button" className="gallery-control" onClick={() => setLightboxOpen(false)} aria-label="Затвори"><X size={18} /></button>
        </div>
      </dialog>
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
