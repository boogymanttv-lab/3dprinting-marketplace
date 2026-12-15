import { Star } from 'lucide-react'
import type { Review } from '@/types'
import { formatRelativeTime, getInitials } from '@/lib/utils'

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${value} от 5`}>
      {[1, 2, 3, 4, 5].map(n => (
        <Star key={n} size={size} aria-hidden="true" className={n <= value ? 'fill-gold text-gold' : 'text-line-strong'} />
      ))}
    </span>
  )
}

/** Reviews for one listing. Renders nothing when there are none: the page shows no invented rating. */
export function ReviewsList({ reviews }: { reviews: Review[] }) {
  if (reviews.length === 0) return null
  const avg = reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length

  return (
    <section aria-labelledby="listing-reviews">
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-line pb-4">
        <h2 id="listing-reviews" className="text-lg font-semibold text-ink">Отзиви за продукта</h2>
        <p className="flex items-center gap-2 text-sm text-muted">
          <span className="text-xl font-semibold text-ink tabular-nums">{avg.toFixed(1)}</span>
          <Stars value={Math.round(avg)} />
          <span>· {reviews.length}</span>
        </p>
      </div>
      <ul className="divide-y divide-line">
        {reviews.map(review => (
          <li key={review.id} className="py-4 first:pt-0">
            <div className="flex items-center gap-3">
              <span className="inline-flex size-9 items-center justify-center rounded-full bg-subtle text-xs font-semibold text-muted">
                {review.reviewer?.full_name ? getInitials(review.reviewer.full_name) : '?'}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">{review.reviewer?.full_name ?? 'Купувач'}</p>
                <Stars value={review.rating} size={12} />
              </div>
              <time dateTime={review.created_at} className="text-xs text-muted">{formatRelativeTime(review.created_at)}</time>
            </div>
            {review.comment && <p className="mt-2 pl-12 text-sm leading-relaxed text-muted">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
