'use client'

import { Check, Phone, Share2 } from 'lucide-react'
import { useState } from 'react'
import { trackAnalytics } from '@/lib/analytics'

export function ShareButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      trackAnalytics('public_link_shared', undefined)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink transition-colors hover:border-ink"
      onClick={handleCopy}
    >
      {copied ? <Check size={14} aria-hidden="true" className="text-success" /> : <Share2 size={14} aria-hidden="true" />}
      <span aria-live="polite">{copied ? 'Връзката е копирана' : 'Копирай връзката'}</span>
    </button>
  )
}

export function PhoneReveal({ phone }: { phone: string }) {
  const [revealed, setRevealed] = useState(false)

  return revealed ? (
    <a href={`tel:${phone}`} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-white text-sm font-semibold text-ink hover:border-ink">
      <Phone size={15} aria-hidden="true" /> {phone}
    </a>
  ) : (
    <button
      type="button"
      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-ink text-sm font-semibold text-white transition-colors hover:bg-ink-soft"
      onClick={() => setRevealed(true)}
    >
      <Phone size={15} aria-hidden="true" /> Покажи телефона
    </button>
  )
}
