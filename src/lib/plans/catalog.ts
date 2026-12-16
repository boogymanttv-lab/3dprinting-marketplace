// The ONE definition of the subscription plans (Mission 005G). Prices, limits, names, the commission and the Stripe product names are
// read from here by /plans, the dashboard, the listing form, checkout, the webhook checks, e-mails and admin. The database holds the
// same numbers in billing_live_offers (the limit triggers read them); tests/plan-catalog.test.mjs and test/005g-catalog-consistency
// prove the two never differ.
//
// Internal ids are kept stable because Stripe prices, checkouts and shop rows already use them:
//   'pro' is shown as "Build Pro" (the Stripe product and price ids are unchanged, only the name is renamed);
//   'build' is new. The legacy plans (starter, unlimited, the old pro/business limits) are NOT here: they remain only as inherited rights.

export type PlanId = 'free' | 'build' | 'pro' | 'business'

export type CatalogPlan = {
  id: PlanId
  name: string
  priceCents: number            // monthly, EUR
  maxListings: number | null    // null = unlimited
  // Names the Stripe product may carry. The first is the final one; the second of Build Pro is the name it has before it is renamed in Live.
  stripeProductNames: readonly string[]
  highlight?: boolean
}

export const PLAN_CATALOG: readonly CatalogPlan[] = [
  { id: 'free', name: 'Free', priceCents: 0, maxListings: 3, stripeProductNames: [] },
  { id: 'build', name: 'Build', priceCents: 499, maxListings: 10, stripeProductNames: ['3DPrintingBG Build'] },
  { id: 'pro', name: 'Build Pro', priceCents: 990, maxListings: 25, stripeProductNames: ['3DPrintingBG Build Pro', '3DPrintingBG Pro'], highlight: true },
  { id: 'business', name: 'Business', priceCents: 2490, maxListings: null, stripeProductNames: ['3DPrintingBG Business'] },
] as const

export const PAID_PLAN_IDS = PLAN_CATALOG.filter(plan => plan.priceCents > 0).map(plan => plan.id)

// The same for every plan. The plans differ ONLY in the number of active listings.
export const COMMISSION = { cardBps: 1000, cashOnDeliveryBps: 0 } as const

export const INCLUDED_IN_EVERY_PLAN = [
  'Публичен профил на магазина',
  'Съобщения и чат с купувачи',
  'Индивидуални заявки и оферти',
  'Управление на поръчки',
  'Отзиви',
  'Статистика',
  'Известия',
] as const

export const TRANSITION_GRACE_DAYS_DEFAULT = 30

export function catalogPlan(id: string | null | undefined): CatalogPlan | undefined {
  return PLAN_CATALOG.find(plan => plan.id === id)
}

export function isCatalogPlanId(id: unknown): id is PlanId {
  return typeof id === 'string' && PLAN_CATALOG.some(plan => plan.id === id)
}

export function isPaidPlanId(id: unknown): id is PlanId {
  return typeof id === 'string' && (PAID_PLAN_IDS as readonly string[]).includes(id)
}

export function limitLabel(maxListings: number | null): string {
  return maxListings === null ? 'Неограничен брой активни обяви' : `До ${maxListings} активни обяви`
}

export function planPriceLabel(plan: Pick<CatalogPlan, 'priceCents'>): string {
  if (plan.priceCents === 0) return '0 €'
  return `${(plan.priceCents / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
}

export const commissionPercent = (bps: number) => `${(bps / 100).toLocaleString('bg-BG')}%`
