import Link from 'next/link'
import { ArrowRight, Clock, MapPin } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Container, Section, SectionHeader } from '@/components/ui/Layout'
import { formatPrice, formatRelativeTime } from '@/lib/utils'

export interface OpenRequest {
  id: string
  title: string
  city: string | null
  budget_min: number | null
  budget_max: number | null
  currency: string | null
  created_at: string
  category: { name: string } | null
}

function budget(request: OpenRequest) {
  const { budget_min: min, budget_max: max } = request
  const currency = request.currency ?? 'EUR'
  if (min && max) return `${formatPrice(min, currency)} – ${formatPrice(max, currency)}`
  if (max) return `до ${formatPrice(max, currency)}`
  if (min) return `от ${formatPrice(min, currency)}`
  return 'По договаряне'
}

/** Live demand from /requests. Rendered only when at least one request is open. */
export function OpenRequests({ requests, tone = 'white' }: { requests: OpenRequest[]; tone?: 'white' | 'subtle' }) {
  if (requests.length === 0) return null

  return (
    <Section tone={tone} aria-labelledby="requests-title" className={tone === 'subtle' ? 'border-y border-line' : undefined}>
      <Container>
        <SectionHeader
          id="requests-title"
          eyebrow="Отворени заявки"
          title="Клиенти, които чакат оферта"
          description="Последните публикувани заявки за изработка. Производителите отговарят с цена и срок."
          action={
            <ButtonLink prefetch={false} href="/requests" variant="secondary" trailing={<ArrowRight size={16} aria-hidden="true" />}>
              Всички заявки
            </ButtonLink>
          }
        />

        <ul className="grid gap-4 md:grid-cols-3">
          {requests.map(request => (
            <li key={request.id}>
              <Link prefetch={false} href={`/requests/${request.id}`}
                className="group flex h-full flex-col rounded-xl border border-line bg-white p-5 transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-raised sm:p-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="rounded-md bg-gold-soft px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide text-gold uppercase">
                    {request.category?.name ?? 'Заявка'}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted">
                    <Clock size={12} aria-hidden="true" /> {formatRelativeTime(request.created_at)}
                  </span>
                </div>
                <h3 className="line-clamp-2 text-base font-semibold text-ink group-hover:underline group-hover:underline-offset-4">
                  {request.title}
                </h3>
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4 text-sm">
                  <span className="font-semibold text-ink">{budget(request)}</span>
                  {request.city && (
                    <span className="flex items-center gap-1 text-muted"><MapPin size={13} aria-hidden="true" /> {request.city}</span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  )
}
