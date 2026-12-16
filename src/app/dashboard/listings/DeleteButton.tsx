'use client'

import { Trash2 } from 'lucide-react'
import { LISTING_CONFIRMATION } from '@/lib/listing-removal'

// Destructive and labelled in red, unlike the neutral "Архивирай". An already archived listing explains that deleting
// removes it for good when nothing refers to it.
export function DeleteButton({ listingId, archived = false }: { listingId: string; archived?: boolean }) {
  return (
    <form
      action={`/api/listings/${listingId}/delete`}
      method="POST"
      onSubmit={e => {
        const message = archived
          ? 'Окончателно изтриване на архивираната обява? Ако има свързани поръчки или разговори, тя остава архивирана, за да се запази историята.'
          : LISTING_CONFIRMATION
        if (!confirm(message)) e.preventDefault()
      }}
    >
      <button
        type="submit"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger/30 bg-white px-2.5 text-xs font-medium text-danger transition-colors hover:border-danger/50 hover:bg-danger-soft"
        title="Изтрий (окончателно, ако няма свързани поръчки)"
        aria-label="Изтрий обявата"
      >
        <Trash2 size={15} aria-hidden="true" />
        <span>Изтрий</span>
      </button>
    </form>
  )
}
