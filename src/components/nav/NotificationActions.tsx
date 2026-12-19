'use client'

import { useState } from 'react'
import { Check, CheckCheck, X } from 'lucide-react'
import type { NotificationFeed } from '@/lib/notifications'

export const NOTIFICATION_REFRESH = 'printingbg:notification-refresh'

export function NotificationActions({ id, unread, all, onChange }: {
  id?: string
  unread?: boolean
  all?: boolean
  onChange: (feed: NotificationFeed) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function change(action: 'all' | 'read' | 'hide') {
    setBusy(true)
    setError(false)
    try {
      const response = await fetch('/api/account/notifications', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id }),
      })
      if (!response.ok) throw new Error('Notification update failed')
      onChange(await response.json() as NotificationFeed)
      window.dispatchEvent(new Event(NOTIFICATION_REFRESH))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const actionClass = 'inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50'
  return <div className="flex flex-wrap items-center gap-1">
    {all ? <button type="button" className={actionClass} disabled={busy} onClick={() => void change('all')}><CheckCheck size={16} aria-hidden="true" /> Маркирай всички като прочетени</button> : <>
      {unread && <button type="button" className={actionClass} disabled={busy} onClick={() => void change('read')}><Check size={16} aria-hidden="true" /> Маркирай като прочетено</button>}
      <button type="button" className={actionClass} disabled={busy} onClick={() => void change('hide')}><X size={16} aria-hidden="true" /> Изтрий известието</button>
    </>}
    {error && <span role="alert" className="text-xs text-danger">Промяната не е запазена. Опитай отново.</span>}
  </div>
}
