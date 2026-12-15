import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatDate, formatPrice } from '@/lib/utils'
import { REQUEST_STATUS_COLORS, REQUEST_STATUS_LABELS, type RequestStatus } from '@/types'
import { cn } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const TABS: { key: 'all' | RequestStatus; label: string }[] = [
  { key: 'all', label: 'Всички' },
  { key: 'open', label: REQUEST_STATUS_LABELS.open },
  { key: 'assigned', label: REQUEST_STATUS_LABELS.assigned },
  { key: 'expired', label: REQUEST_STATUS_LABELS.expired },
  { key: 'cancelled', label: REQUEST_STATUS_LABELS.cancelled },
]

// Read-only overview of buyers' requests. Changes still happen only through the buyer and maker flows.
export default async function AdminRequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const { user, role } = await getCurrentUserAndRole()
  if (!user) redirect('/login?redirectTo=/admin/requests')
  if (!hasMinRole(role, 'operator')) redirect('/admin')

  const filter = TABS.find(tab => tab.key === status)?.key ?? 'all'
  const admin = createAdminClient()
  let query = admin.from('requests')
    .select('id, title, status, offers:request_offers!request_offers_request_id_fkey(id), budget_min, budget_max, currency, city, created_at, category:categories(name)')
    .order('created_at', { ascending: false })
    .limit(200)
  if (filter !== 'all') query = query.eq('status', filter)
  const [{ data: requests, error }, { data: all }] = await Promise.all([query, admin.from('requests').select('status')])
  if (error) throw new Error('Unable to load requests', { cause: error })

  const counts: Record<string, number> = { all: all?.length ?? 0 }
  all?.forEach(row => { counts[row.status] = (counts[row.status] ?? 0) + 1 })

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold text-ink">Заявки</h1>
        <p className="text-sm text-muted">Заявки за изработка от купувачи и броят оферти по тях. Само за преглед.</p>
      </div>

      <div className="mb-6 flex flex-wrap gap-1.5">
        {TABS.map(tab => (
          <Link key={tab.key} href={tab.key === 'all' ? '/admin/requests' : `/admin/requests?status=${tab.key}`}
            aria-current={filter === tab.key ? 'page' : undefined}
            className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors',
              filter === tab.key ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white text-ink hover:border-ink')}>
            {tab.label}<span className={cn('text-xs', filter === tab.key ? 'text-white/70' : 'text-muted')}>{counts[tab.key] ?? 0}</span>
          </Link>
        ))}
      </div>

      {(requests?.length ?? 0) === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-subtle p-10 text-center text-sm text-muted">Няма заявки с този статус.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line bg-subtle text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Заявка</th>
                <th scope="col" className="px-4 py-3 font-medium">Статус</th>
                <th scope="col" className="px-4 py-3 font-medium">Оферти</th>
                <th scope="col" className="px-4 py-3 font-medium">Бюджет</th>
                <th scope="col" className="px-4 py-3 font-medium">Град</th>
                <th scope="col" className="px-4 py-3 font-medium">Публикувана</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {requests!.map(request => {
                const category = request.category as { name?: string } | { name?: string }[] | null
                const categoryName = Array.isArray(category) ? category[0]?.name : category?.name
                const colors = REQUEST_STATUS_COLORS[request.status as RequestStatus]
                const currency = request.currency ?? 'EUR'
                const budget = request.budget_min && request.budget_max
                  ? `${formatPrice(request.budget_min, currency)} – ${formatPrice(request.budget_max, currency)}`
                  : request.budget_max ? `до ${formatPrice(request.budget_max, currency)}` : request.budget_min ? `от ${formatPrice(request.budget_min, currency)}` : '—'
                return (
                  <tr key={request.id}>
                    <td className="px-4 py-3">
                      <Link href={`/requests/${request.id}`} className="font-medium text-ink hover:text-gold">{request.title}</Link>
                      {categoryName && <span className="block text-xs text-muted">{categoryName}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-md px-2 py-0.5 text-xs font-medium" style={{ background: colors?.bg, color: colors?.text }}>
                        {REQUEST_STATUS_LABELS[request.status as RequestStatus] ?? request.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink">{(request.offers as unknown as unknown[] | null)?.length ?? 0}</td>
                    <td className="px-4 py-3 text-ink">{budget}</td>
                    <td className="px-4 py-3 text-muted">{request.city ?? '—'}</td>
                    <td className="px-4 py-3 text-muted">{formatDate(request.created_at)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
