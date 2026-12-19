'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { ShieldCheck, X } from 'lucide-react'

export function SafetyBanner() {
  const pathname = usePathname()
  const [visible, setVisible] = useState(true)

  if (!visible || pathname === '/' || /^\/(admin|dashboard|account|messages|favorites)(\/|$)/.test(pathname)) return null

  return (
    <div className="border-b border-line bg-sand">
      <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-3 px-4 py-2 text-[13px] text-ink sm:px-6 lg:px-8">
        <p className="flex min-w-0 items-center gap-2">
          <ShieldCheck size={15} className="shrink-0 text-gold" aria-hidden="true" />
          <span className="truncate sm:whitespace-normal">
            Никога не споделяй данните на банковата си карта при продажба на артикул.
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Link prefetch={false} href="/safety" className="font-medium whitespace-nowrap text-ink underline underline-offset-2 hover:text-gold">
            Научи повече
          </Link>
          <button
            type="button"
            onClick={() => setVisible(false)}
            aria-label="Скрий съобщението за безопасност"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-white hover:text-ink"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}
