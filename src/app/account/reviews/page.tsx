import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Star } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { formatRelativeTime } from '@/lib/utils'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/States'

export const dynamic = 'force-dynamic'

export default async function MyReviewsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/reviews')

  const [{ data: reviews, error }, { count: completed }] = await Promise.all([
    supabase.from('reviews').select('id, rating, comment, created_at, listing:listings(id, title), shop:shops(name, slug)')
      .eq('reviewer_id', user.id).order('created_at', { ascending: false }),
    supabase.from('orders').select('id', { count: 'exact', head: true }).eq('buyer_id', user.id).eq('status', 'completed'),
  ])
  if (error) throw new Error('Unable to load your reviews', { cause: error })
  const pending = Math.max(0, (completed ?? 0) - (reviews?.length ?? 0))

  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Отзиви" description="Оценките, които си оставил след изпълнени поръчки." />
      {pending > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl border border-line bg-sand p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-ink">
            {pending === 1 ? 'Имаш 1 завършена поръчка без отзив.' : `Имаш ${pending} завършени поръчки без отзив.`}
          </p>
          <ButtonLink href="/dashboard/my-orders" variant="secondary" size="sm">Към поръчките</ButtonLink>
        </div>
      )}
      {(reviews?.length ?? 0) === 0 ? (
        <EmptyState icon={<Star size={20} aria-hidden="true" />} title="Още нямаш отзиви"
          description="След като поръчка бъде завършена, можеш да оцениш магазина от „Моите поръчки“." />
      ) : (
        <ul className="space-y-3">
          {reviews!.map(review => {
            const listing = (Array.isArray(review.listing) ? review.listing[0] : review.listing) as { id: string; title: string } | null
            const shop = (Array.isArray(review.shop) ? review.shop[0] : review.shop) as { name: string; slug: string } | null
            return (
              <li key={review.id} className="rounded-xl border border-line bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-0.5" aria-label={`Оценка ${review.rating} от 5`}>
                    {[1, 2, 3, 4, 5].map(value => (
                      <Star key={value} size={15} aria-hidden="true" className={value <= review.rating ? 'fill-gold text-gold' : 'text-line-strong'} />
                    ))}
                  </span>
                  <span className="text-xs text-muted">{formatRelativeTime(review.created_at)}</span>
                </div>
                {review.comment && <p className="mt-3 text-[15px] text-ink">{review.comment}</p>}
                <p className="mt-3 text-[13px] text-muted">
                  {listing && <Link href={`/listings/${listing.id}`} className="hover:text-ink">{listing.title}</Link>}
                  {shop && <> · <Link href={`/stores/${shop.slug}`} className="hover:text-ink">{shop.name}</Link></>}
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
