/**
 * Public trust badges. None of them depends on a subscription plan:
 *  - new:      the shop was really created in the last NEW_SHOP_DAYS days.
 *  - verified: Stripe Connect finished identity checks for the shop (charges enabled) OR the administration set verified_at.
 *  - top:      only when the administration set top_at after checking the criteria in TOP_CRITERIA.
 *  - sponsored: only on ad placements (see the ads module), never on a shop profile.
 */
export const NEW_SHOP_DAYS = 60

export type ShopBadgeKey = 'top' | 'verified' | 'new'

export interface BadgeSource {
  created_at?: string | null
  verified_at?: string | null
  top_at?: string | null
  stripe_connect_charges_enabled?: boolean | null
}

export const BADGE_INFO: Record<ShopBadgeKey | 'sponsored', { label: string; description: string }> = {
  new: { label: 'Нов производител', description: `Магазинът е създаден през последните ${NEW_SHOP_DAYS} дни и още няма натрупана история.` },
  verified: { label: 'Проверен производител', description: 'Самоличността е потвърдена през Stripe или от администрацията на платформата. Не е гаранция за качество.' },
  top: { label: 'Топ производител', description: 'Присъжда се ръчно от администрацията след проверка на критериите за история, отзиви и отговорност. Не се купува и не зависи от план.' },
  sponsored: { label: 'Спонсорирано', description: 'Платено позициониране. Не е оценка на качеството.' },
}

/** Criteria the administration checks before setting top_at (documented in the report and in the help page). */
export const TOP_CRITERIA = [
  'Минимум 90 дни от създаването на магазина',
  'Минимум 10 завършени поръчки',
  'Минимум 5 отзива със средна оценка 4,5 или повече',
  'Няма отворени сигнали или маркирани обяви',
  'Отговаря на съобщения и приема поръчки в разумен срок',
]

export function shopBadges(shop: BadgeSource, now = Date.now()): ShopBadgeKey[] {
  const out: ShopBadgeKey[] = []
  if (shop.top_at) out.push('top')
  if (shop.verified_at || shop.stripe_connect_charges_enabled) out.push('verified')
  if (shop.created_at && !shop.top_at) {
    const age = now - new Date(shop.created_at).getTime()
    if (age >= 0 && age <= NEW_SHOP_DAYS * 86_400_000) out.push('new')
  }
  return out
}
