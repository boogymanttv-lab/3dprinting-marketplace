'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Bell, MessageCircle, ShoppingBag, ShieldAlert, ClipboardList, CreditCard } from 'lucide-react'
import { Tooltip } from '@/components/ui/Tooltip'
import { NotificationActions } from './NotificationActions'
import { cn } from '@/lib/utils'
import { formatRelativeTime } from '@/lib/utils'
import type { NotificationFeed, NotificationKind } from '@/lib/notifications'

const ICONS: Record<NotificationKind, typeof Bell> = {
  message: MessageCircle, payment: CreditCard, order: ShoppingBag, moderation: ShieldAlert, offer: ClipboardList, plan: CreditCard, announcement: Bell,
}

export function CountBadge({ count, label }: { count: number; label: string }) {
  if (count <= 0) return null
  return (
    <span aria-hidden="true" title={label}
      className="absolute top-1 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-semibold text-white">
      {count > 99 ? '99+' : count}
    </span>
  )
}

export function NotificationBell({ feed, pathname, onChange }: { feed: NotificationFeed | null; pathname: string; onChange: (feed: NotificationFeed) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const [lastPath, setLastPath] = useState(pathname)
  if (lastPath !== pathname) { setLastPath(pathname); setOpen(false) }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      ref.current?.querySelector<HTMLButtonElement>('button')?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const count = feed?.count ?? 0
  const recent = (feed?.items ?? []).slice(0, 5)

  return (
    <div className="relative" ref={ref}>
      <Tooltip label="Известия"><button type="button" onClick={() => setOpen(o => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={count > 0 ? `Известия, ${count} непрочетени` : 'Известия'}
        className={cn('relative inline-flex size-10 items-center justify-center rounded-lg text-ink transition-colors hover:bg-subtle', open && 'bg-subtle')}>
        <Bell size={19} strokeWidth={1.75} aria-hidden="true" />
        <CountBadge count={count} label="Непрочетени известия" />
      </button></Tooltip>
      {open && (
        <div role="region" aria-label="Последни известия"
          className="fixed inset-x-3 top-16 z-50 mt-2 sm:absolute sm:inset-x-auto sm:top-auto sm:w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-white shadow-overlay sm:right-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-ink">Известия</p>
            {count > 0 && <p className="text-xs text-muted">{count} нови</p>}
          </div>
          {feed?.manageable && count > 0 && <div className="border-b border-line px-2"><NotificationActions all onChange={onChange} /></div>}
          {recent.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted">Нямаш нови известия.</p>
          ) : (
            <ul className="max-h-[22rem] divide-y divide-line overflow-y-auto">
              {recent.map(item => {
                const Icon = ICONS[item.kind]
                return (
                  <li key={item.id} className={item.read ? undefined : "bg-gold-soft/40"}>
                    <Link prefetch={false} href={item.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 transition-colors hover:bg-subtle">
                      <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-sand text-ink"><Icon size={15} aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink">{!item.read && <span className="sr-only">Непрочетено. </span>}{item.title}</span>
                        {item.detail && <span className="block truncate text-[13px] text-muted">{item.detail}</span>}
                        {item.at && <span className="mt-0.5 block text-xs text-muted">{formatRelativeTime(item.at)}</span>}
                      </span>
                    </Link>
                    {feed?.manageable && <div className="px-2"><NotificationActions id={item.id} unread={!item.read} onChange={onChange} /></div>}
                  </li>
                )
              })}
            </ul>
          )}
          <Link prefetch={false} href="/account/notifications" onClick={() => setOpen(false)}
            className="block border-t border-line px-4 py-3 text-center text-sm font-medium text-ink transition-colors hover:bg-subtle">
            Всички известия
          </Link>
        </div>
      )}
    </div>
  )
}
