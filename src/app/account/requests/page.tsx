import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowRight, ClipboardList } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { formatPrice, formatRelativeTime } from '@/lib/utils'
import { REQUEST_STATUS_COLORS, REQUEST_STATUS_LABELS, type RequestStatus } from '@/types'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

export default async function MyRequestsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/requests')

  const { data: requests, error } = await supabase.from('requests')
    .select('id, title, status, budget_min, budget_max, currency, created_at, deadline, offers:request_offers!request_offers_request_id_fkey(id, status)')
    .eq('buyer_id', user.id)
    .order('created_at', { ascending: false })
  if (error) throw new Error('Unable to load your requests', { cause: error })

  return (
    <div className="max-w-4xl">
      <DashboardHeader
        title="Моите заявки"
        description="Заявките ти за изработка и офертите, които си получил по тях."
        actions={<ButtonLink href="/requests/new" variant="accent" trailing={<ArrowRight size={16} aria-hidden="true" />}>Нова заявка</ButtonLink>}
      />
      {(requests?.length ?? 0) === 0 ? (
        <EmptyState icon={<ClipboardList size={20} aria-hidden="true" />} title="Нямаш публикувани заявки"
          description="Опиши какво ти трябва и производителите ще ти изпратят оферти с цена и срок."
          action={<ButtonLink href="/custom" variant="secondary">Как работи изработката</ButtonLink>} />
      ) : (
        <ul className="space-y-3">
          {requests!.map(request => {
            const status = request.status as RequestStatus
            const currency = request.currency ?? 'EUR'
            const offers = (request.offers ?? []) as Array<{ id: string; status: string }>
            const pending = offers.filter(o => o.status === 'pending').length
            const budget = request.budget_max ? `до ${formatPrice(request.budget_max, currency)}` : request.budget_min ? `от ${formatPrice(request.budget_min, currency)}` : 'По договаряне'
            return (
              <li key={request.id}>
                <Link href={`/requests/${request.id}`} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-raised sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink">{request.title}</span>
                    <span className="mt-1 block text-[13px] text-muted">{budget} · публикувана {formatRelativeTime(request.created_at)}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-sm text-ink"><strong className="font-semibold">{offers.length}</strong> {offers.length === 1 ? 'оферта' : 'оферти'}{pending > 0 && status === 'open' ? <span className="ml-1 text-gold">· {pending} чака{pending === 1 ? '' : 'т'} избор</span> : null}</span>
                    <span className="rounded-md px-2 py-0.5 text-xs font-medium" style={{ background: REQUEST_STATUS_COLORS[status]?.bg, color: REQUEST_STATUS_COLORS[status]?.text }}>
                      {REQUEST_STATUS_LABELS[status] ?? request.status}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
