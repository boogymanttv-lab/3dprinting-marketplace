'use client'

import { Archive, ArchiveRestore } from 'lucide-react'

interface Props {
  listingId: string
  isActive: boolean
}

export function ArchiveButton({ listingId, isActive }: Props) {
  return (
    <form
      action={`/api/listings/${listingId}/toggle-active`}
      method="POST"
      onSubmit={e => {
        const msg = isActive
          ? 'Архивирай обявата? Тя ще се скрие от сайта, но можеш да я активираш по всяко време.'
          : 'Активирай обявата отново?'
        if (!confirm(msg)) e.preventDefault()
      }}
    >
      <button
        type="submit"
        title={isActive ? 'Архивирай (скрий от сайта)' : 'Активирай отново'}
        aria-label={isActive ? 'Архивирай обявата' : 'Активирай обявата'}
        className={isActive
          ? 'inline-flex size-9 items-center justify-center rounded-lg border border-line bg-white text-muted transition-colors hover:border-line-strong hover:text-ink'
          : 'inline-flex size-9 items-center justify-center rounded-lg border border-success/25 bg-success-soft text-success transition-colors hover:border-success/50'}
      >
        {isActive ? <Archive size={15} aria-hidden="true" /> : <ArchiveRestore size={15} aria-hidden="true" />}
      </button>
    </form>
  )
}
