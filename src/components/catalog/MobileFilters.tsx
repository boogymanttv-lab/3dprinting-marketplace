'use client'

import { useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { Dialog } from '@/components/ui/Dialog'

/** Opens the (server-rendered) filter form in a side sheet on phones and tablets. */
export function MobileFilters({ activeCount, children }: { activeCount: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog"
        className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-white px-3.5 text-sm font-medium text-ink transition-colors hover:border-ink lg:hidden">
        <SlidersHorizontal size={16} aria-hidden="true" />
        Филтри
        {activeCount > 0 && (
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-ink px-1.5 text-[11px] font-semibold text-white">
            {activeCount}
            <span className="sr-only"> активни</span>
          </span>
        )}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Филтри" variant="sheet">
        <div onSubmit={() => setOpen(false)} onClick={event => {
          if ((event.target as HTMLElement).closest('a')) setOpen(false)
        }}>
          {children}
        </div>
      </Dialog>
    </>
  )
}
