import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { formatRelativeTime } from '@/lib/utils'
import Link from 'next/link'
import { Star } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${value} от 5`}>
      {[1, 2, 3, 4, 5].map(n => <Star key={n} size={size} aria-hidden="true" className={n <= value ? 'fill-gold text-gold' : 'text-line-strong'} />)}
    </span>
  )
}


export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ stars?: string }> }) {
  const { stars } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/dashboard/reviews')

  const { data: shop } = await supabase
    .from('my_shop')
    .select('id, name, rating, review_count')
    .eq('owner_id', user.id)
    .maybeSingle()

  if (!shop) redirect('/open-shop')

  const { data: reviews } = await supabase
    .from('reviews')
    .select('*, reviewer:profiles(full_name, avatar_url)')
    .eq('shop_id', shop.id)
    .order('created_at', { ascending: false })

  const all = reviews ?? []
  const dist: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  all.forEach(r => { dist[r.rating] = (dist[r.rating] ?? 0) + 1 })
  const picked = Number(stars)
  const filter = picked >= 1 && picked <= 5 ? picked : null
  const shown = filter ? all.filter(r => r.rating === filter) : all
  const avg = all.length ? all.reduce((n, r) => n + r.rating, 0) / all.length : 0
  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Отзиви" description={`${shop.name} · отзиви от купувачи след завършени поръчки.`} />

      {all.length === 0 ? (
        <EmptyState icon={<Star size={22} aria-hidden="true" />} title="Още няма отзиви" description="Купувачите могат да оставят отзив, след като поръчката им е завършена." />
      ) : (
        <>
          <div className="mb-6 grid gap-6 rounded-xl border border-line bg-white p-6 sm:grid-cols-[200px_1fr]">
            <div>
              <p className="text-[44px] leading-none font-semibold text-ink tabular-nums">{avg.toFixed(1)}</p>
              <div className="my-2"><Stars value={Math.round(avg)} size={16} /></div>
              <p className="text-sm text-muted">{all.length} {all.length === 1 ? 'отзив' : 'отзива'}</p>
            </div>
            <ul className="space-y-2" aria-label="Разпределение на оценките">
              {[5, 4, 3, 2, 1].map(star => {
                const count = dist[star] ?? 0
                return (
                  <li key={star}>
                    <Link href={filter === star ? '/dashboard/reviews' : `/dashboard/reviews?stars=${star}`} aria-pressed={filter === star}
                      className={`flex items-center gap-3 rounded-md px-2 py-1 text-sm hover:bg-subtle ${filter === star ? 'bg-subtle' : ''}`}>
                      <span className="w-12 text-muted">{star} {star === 1 ? 'звезда' : 'звезди'}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-subtle"><span className="block h-full rounded-full bg-gold" style={{ width: `${(count / all.length) * 100}%` }} /></span>
                      <span className="w-6 text-right text-muted tabular-nums">{count}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>

          {filter && <p className="mb-3 text-sm text-muted">Филтър: {filter} {filter === 1 ? 'звезда' : 'звезди'} · <Link href="/dashboard/reviews" className="font-medium text-ink underline underline-offset-2">покажи всички</Link></p>}
          <ul className="space-y-3">
            {shown.map(review => (
              <li key={review.id} className="rounded-xl border border-line bg-white p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-10 items-center justify-center rounded-full bg-subtle text-sm font-semibold text-muted">{(review.reviewer?.full_name ?? 'К').slice(0, 1).toUpperCase()}</span>
                    <div>
                      <p className="text-sm font-medium text-ink">{review.reviewer?.full_name ?? 'Купувач'}</p>
                      <time dateTime={review.created_at} className="text-xs text-muted">{formatRelativeTime(review.created_at)}</time>
                    </div>
                  </div>
                  <Stars value={review.rating} />
                </div>
                {review.comment && <p className="mt-3 text-sm leading-relaxed text-muted">{review.comment}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
