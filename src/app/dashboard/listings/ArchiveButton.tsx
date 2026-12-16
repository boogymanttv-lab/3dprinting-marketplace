'use client'

import { Archive, ArchiveRestore } from 'lucide-react'

interface Props {
  listingId: string
  isActive: boolean
  // True when a moderator returned the listing: restoring then only returns it to "За редакция" (it stays hidden).
  flagged?: boolean
}

// Reversible: the listing is hidden, keeps all its data and can come back. Deliberately neutral (not red) and labelled,
// so it cannot be mistaken for the destructive "Изтрий" next to it.
export function ArchiveButton({ listingId, isActive, flagged = false }: Props) {
  const label = isActive ? 'Архивирай' : flagged ? 'Върни за редакция' : 'Активирай'
  return (
    <form
      action={`/api/listings/${listingId}/toggle-active`}
      method="POST"
      onSubmit={e => {
        const msg = isActive
          ? 'Архивирай обявата? Тя ще се скрие от сайта и няма да заема място от лимита на плана. Нищо не се изтрива и можеш да я активираш по всяко време.'
          : flagged
            ? 'Обявата е била върната от модератор. Ще я преместим в „За редакция“; тя остава скрита, докато модератор не я одобри.'
            : 'Активирай обявата отново?'
        if (!confirm(msg)) e.preventDefault()
      }}
    >
      <button
        type="submit"
        title={isActive ? 'Архивирай (скрий от сайта, без да се изтрива)' : flagged ? 'Върни в „За редакция“' : 'Активирай отново'}
        aria-label={`${label} обявата`}
        className={isActive || flagged
          ? 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-subtle'
          : 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-success/25 bg-success-soft px-2.5 text-xs font-medium text-success transition-colors hover:border-success/50'}
      >
        {isActive ? <Archive size={15} aria-hidden="true" /> : <ArchiveRestore size={15} aria-hidden="true" />}
        <span>{label}</span>
      </button>
    </form>
  )
}
