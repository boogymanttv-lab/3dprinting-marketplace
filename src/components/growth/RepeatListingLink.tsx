'use client'
import Link from 'next/link'
import { trackAnalytics } from '@/lib/analytics'
export function RepeatListingLink({ id, title }: { id: string; title: string }) {
  return <Link href={`/listings/${id}`} className="text-sm underline" onClick={() => trackAnalytics('repeat_order_started', undefined)}>
    Виж актуалната обява и поръчай отново · {title}
  </Link>
}
