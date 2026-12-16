// The real states of a listing, read only from its own columns. Nothing is inferred:
// - `archived_at` set (005F): the seller archived it ("Архивирай", or "Изтрий" on a listing with order history) → "Архивирана".
//   This wins over the moderation flag for the TAB, but the flag itself is never touched: the moderator's note and the
//   database guard against re-publishing a flagged listing stay as they were.
// - otherwise `moderation_status='flagged'`: a moderator returned it (the flag also hides it) → "За редакция" until a moderator approves it.
// - otherwise `hidden_reason='plan_limit'` (005G): the system hid it because the plan limit was applied → "Скрита поради лимит".
//   It is never archived or moderated by that, and it comes back with one click when the plan has room again.
// - otherwise `is_active=false` (older archives) → "Архивирана".
// Out of stock (quantity 0) is a separate badge: availability and moderation are independent of the state.
// Only is_active=true listings use a plan slot, so an archived listing never occupies the limit.

import type { BadgeVariant } from '@/components/ui/Badge'

export type ListingStatusKey = 'active' | 'needs_edit' | 'limit_hidden' | 'archived'

export type ListingStatusInput = {
  is_active: boolean
  archived_at?: string | null
  hidden_reason?: string | null
  moderation_status?: string | null
  quantity?: number | null
}

export type ListingStatusBadge = { label: string; variant: BadgeVariant; title: string }

export function listingStatusKey(listing: ListingStatusInput): ListingStatusKey {
  if (listing.archived_at) return 'archived'
  if (listing.moderation_status === 'flagged') return 'needs_edit'
  if (!listing.is_active && listing.hidden_reason === 'plan_limit') return 'limit_hidden'
  return listing.is_active ? 'active' : 'archived'
}

export const LISTING_STATUS_LABELS: Record<ListingStatusKey, string> = {
  active: 'Активна',
  needs_edit: 'За редакция',
  limit_hidden: 'Скрити поради лимит',
  archived: 'Архивирана',
}

export function listingStatusBadges(listing: ListingStatusInput): ListingStatusBadge[] {
  const key = listingStatusKey(listing)
  const badges: ListingStatusBadge[] = []
  if (key === 'active') badges.push({ label: 'Активна', variant: 'success', title: 'Показва се в сайта' })
  if (key === 'needs_edit') badges.push({ label: 'За редакция', variant: 'warning', title: 'Модератор е поискал промяна; обявата е скрита до редакцията' })
  if (key === 'limit_hidden') badges.push({ label: 'Скрита поради лимит', variant: 'warning', title: 'Планът не позволява повече активни обяви; обявата не е изтрита и се връща, когато има място' })
  if (key === 'archived') badges.push({ label: 'Архивирана', variant: 'muted', title: 'Скрита от сайта; поръчките и историята се пазят' })
  if (key === 'archived' && listing.moderation_status === 'flagged') {
    badges.push({ label: 'Върната от модератор', variant: 'warning', title: 'Модераторската бележка е запазена; обявата не може да се публикува, докато модератор не я одобри' })
  }
  if (listing.is_active && listing.quantity === 0) {
    badges.push({ label: 'Без наличност', variant: 'warning', title: 'Количеството е 0 — не може да се поръча' })
  }
  return badges
}
