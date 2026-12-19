'use client'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTransition } from 'react'

export default function RefreshFinancialData() {
  const router = useRouter(), path = usePathname(), params = useSearchParams(), [pending, startTransition] = useTransition()
  return <button type="button" disabled={pending} onClick={() => startTransition(() => {
    const q = new URLSearchParams(params.toString()); q.set('reconcile','1')
    if (params.get('reconcile') === '1') router.refresh(); else router.push(path + '?' + q.toString())
  })}
    className="rounded-xl bg-gold px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
    {pending ? 'Обновяване…' : 'Обнови данните'}
  </button>
}
