// The real states of a listing, read only from its own columns. Nothing is inferred:
// - `moderation_status='flagged'`: a moderator returned it (the flag also hides it) → "За редакция";
//   seller edits clear the flag, and since 005C archiving/removal clears it too.
// - otherwise `is_active=false`: written by "Архивирай", by removal-with-history and by plan limits
//   → "Архивирана" (hidden from the site, history kept).

import type { BadgeVariant } from '@/components/ui/Badge'

export type ListingStatusKey = 'active' | 'needs_edit' | 'archived'

export type ListingStatusInput = {
  is_active: boolean
  moderation_status?: string | null
  quantity?: number | null
}

export type ListingStatusBadge = { label: string; variant: BadgeVariant; title: string }

export function listingStatusKey(listing: ListingStatusInput): ListingStatusKey {
  if (listing.moderation_status === 'flagged') return 'needs_edit'
  return listing.is_active ? 'active' : 'archived'
}

export const LISTING_STATUS_LABELS: Record<ListingStatusKey, string> = {
  active: 'Активна',
  needs_edit: 'За редакция',
  archived: 'Архивирана',
}

export function listingStatusBadges(listing: ListingStatusInput): ListingStatusBadge[] {
  const key = listingStatusKey(listing)
  const badges: ListingStatusBadge[] = []
  if (key === 'active') badges.push({ label: 'Активна', variant: 'success', title: 'Показва се в сайта' })
  if (key === 'needs_edit') badges.push({ label: 'За редакция', variant: 'warning', title: 'Модератор е поискал промяна; обявата е скрита до редакцията' })
  if (key === 'archived') badges.push({ label: 'Архивирана', variant: 'muted', title: 'Скрита от сайта; поръчките и историята се пазят' })
  if (listing.is_active && listing.quantity === 0) {
    badges.push({ label: 'Без наличност', variant: 'warning', title: 'Количеството е 0 — не може да се поръча' })
  }
  return badges
}
