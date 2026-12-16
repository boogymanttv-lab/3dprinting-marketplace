import Link from 'next/link'
import { Bell } from 'lucide-react'
import { renderPlanNotification, type PlanNotificationKind } from '@/lib/plans/notifications'

export type PlanNotificationRow = { id: string; kind: PlanNotificationKind; payload: Record<string, unknown>; created_at: string }

// In-platform copy of the plan notifications (the same wording as the e-mail). Read-only list of the latest ones.
export function PlanNotifications({ rows }: { rows: PlanNotificationRow[] }) {
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="plan-notifications" className="mb-6 rounded-xl border border-line bg-white p-5">
      <h2 id="plan-notifications" className="flex items-center gap-2 text-sm font-semibold text-ink"><Bell size={15} aria-hidden="true" /> Известия за абонамента</h2>
      <ul className="mt-3 divide-y divide-line">
        {rows.map(row => {
          const m = renderPlanNotification(row.kind, row.payload ?? {})
          return (
            <li key={row.id} className="py-2.5">
              <Link href={m.href} className="block">
                <span className="text-sm font-medium text-ink">{m.title}</span>
                <span className="ml-2 text-xs text-muted">{new Date(row.created_at).toLocaleDateString('bg-BG')}</span>
                <span className="mt-0.5 block text-sm text-muted">{m.body}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
