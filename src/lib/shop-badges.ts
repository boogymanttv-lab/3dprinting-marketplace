/**
 * Public trust badges. None of them depends on a subscription plan:
 *  - new:      the shop was really created in the last NEW_SHOP_DAYS days.
 *  - verified: ONLY when the administration confirmed the shop (verified_at) after checking VERIFIED_CRITERIA.
 *              An active Stripe Connect account alone never grants it (it only enables card payments).
 *  - top:      only when the administration set top_at after checking the criteria in TOP_CRITERIA.
 *  - sponsored: only on ad placements (see the ads module), never on a shop profile.
 */
export const NEW_SHOP_DAYS = 60

export type ShopBadgeKey = 'top' | 'verified' | 'new'

export interface BadgeSource {
  created_at?: string | null
  verified_at?: string | null
  top_at?: string | null
  /** Kept for callers that still select it; it never influences a badge. */
  stripe_connect_charges_enabled?: boolean | null
}

export const BADGE_INFO: Record<ShopBadgeKey | 'sponsored', { label: string; description: string }> = {
  new: { label: 'Нов производител', description: `Магазинът е създаден през последните ${NEW_SHOP_DAYS} дни и още няма натрупана история.` },
  verified: { label: 'Проверен производител', description: 'Администрацията е проверила данните на производителя по публични критерии. Не е гаранция за качество и не се купува.' },
  top: { label: 'Топ производител', description: 'Присъжда се ръчно от администрацията след проверка на критериите за история, отзиви и отговорност. Не се купува и не зависи от план.' },
  sponsored: { label: 'Спонсорирано', description: 'Платено позициониране. Не е оценка на качеството.' },
}

/** Criteria the administration checks before setting verified_at (documented in the report and in the help page). */
export const VERIFIED_CRITERIA = [
  'Попълнен профил: име, град, описание и контакт',
  'Потвърдена самоличност или фирма (напр. активна Stripe Connect сметка или предоставени фирмени данни)',
  'Поне една реално изработена и показана работа (снимки на изделия)',
  'Няма отворени сигнали, маркирани обяви или нарушения на условията',
  'Ръчна проверка от администратор; Stripe Connect сам по себе си не е достатъчен',
]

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
  if (shop.verified_at) out.push('verified')
  if (shop.created_at && !shop.top_at) {
    const age = now - new Date(shop.created_at).getTime()
    if (age >= 0 && age <= NEW_SHOP_DAYS * 86_400_000) out.push('new')
  }
  return out
}
