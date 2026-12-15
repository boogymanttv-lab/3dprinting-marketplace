'use client'

import { Trash2 } from 'lucide-react'
import { LISTING_CONFIRMATION } from '@/lib/listing-removal'

export function DeleteButton({ listingId }: { listingId: string }) {
  return (
    <form
      action={`/api/listings/${listingId}/delete`}
      method="POST"
      onSubmit={e => {
        if (!confirm(LISTING_CONFIRMATION)) {
          e.preventDefault()
        }
      }}
    >
      <button
        type="submit"
        className="inline-flex size-9 items-center justify-center rounded-lg border border-line bg-white text-danger transition-colors hover:border-danger/40 hover:bg-danger-soft"
        title="Изтрий"
        aria-label="Изтрий обявата"
      >
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </form>
  )
}
