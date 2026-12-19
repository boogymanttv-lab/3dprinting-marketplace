'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Bell } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'
import { NotificationActions } from '@/components/nav/NotificationActions'
import { formatRelativeTime } from '@/lib/utils'
import type { NotificationFeed } from '@/lib/notifications'

export function NotificationList({ initial }: { initial: NotificationFeed }) {
  const [feed, setFeed] = useState(initial)
  return <div className="max-w-3xl">
    <DashboardHeader title="Известия" description={feed.count ? `${feed.count} непрочетени` : 'Всичко е прегледано.'} />
    {!feed.manageable && <p className="mb-3 text-sm text-muted">Управлението е временно недостъпно.</p>}
    {feed.manageable && feed.count > 0 && <div className="mb-2"><NotificationActions all onChange={setFeed} /></div>}
    {feed.items.length === 0 ? <EmptyState icon={<Bell size={20} aria-hidden="true" />} title="Няма известия" /> :
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
        {feed.items.map(item => <li key={item.id} id={item.id} className={`min-w-0 p-4 ${item.read ? '' : 'bg-gold-soft/40'}`}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            {item.kind === 'announcement' ? <h2 className="font-semibold">{item.title}</h2> :
              <Link href={item.href} className="font-semibold hover:underline">{item.title}</Link>}
            {!item.read && <span className="rounded bg-gold-soft px-2 py-0.5 text-xs font-semibold text-gold">Непрочетено</span>}
          </div>
          {item.detail && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{item.detail}</p>}
          {item.at && <p className="mt-1 text-xs text-muted">{formatRelativeTime(item.at)}</p>}
          {feed.manageable && <NotificationActions id={item.id} unread={!item.read} onChange={setFeed} />}
        </li>)}
      </ul>}
  </div>
}
