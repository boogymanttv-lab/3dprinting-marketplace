'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { buttonClass } from '@/components/ui/Button'

// Activates the listings hidden by the plan limit, as many as the plan has room for. The server decides how many; nothing is guessed here.
export function ReactivateHiddenButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  async function run() {
    setBusy(true); setNote('')
    const res = await fetch('/api/dashboard/plan-transition/reactivate', { method: 'POST' }).catch(() => null)
    const body = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok) { setNote(body.reactivated > 0 ? `Активирани: ${body.reactivated}.` : 'Няма свободно място в плана.'); router.refresh() } else setNote('Не успяхме да активираме обявите.')
  }
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={run} disabled={busy} className={buttonClass('primary', 'sm')}>{busy ? 'Активиране…' : 'Активирай до лимита'}</button>
      {note && <span role="status" className="text-xs text-muted">{note}</span>}
    </span>
  )
}
