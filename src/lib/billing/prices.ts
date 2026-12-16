import { check, stripeEnv } from './policy'
import { catalogPlan, PAID_PLAN_IDS, type PlanId } from '../plans/catalog'

// The Stripe price of each paid plan comes from the environment (PRINTINGBG_SANDBOX_BUILD_PRICE / PRINTINGBG_LIVE_BUILD_PRICE, ...).
// All configured ids must be different, so a price id always names exactly one plan.
export type PaidPlanId = Exclude<PlanId, 'free'>

export function planPrices(env: NodeJS.ProcessEnv): Record<PaidPlanId, string | undefined> {
  const prices = Object.fromEntries(PAID_PLAN_IDS.map(id => [id, stripeEnv(env, id.toUpperCase() + '_PRICE')])) as Record<PaidPlanId, string | undefined>
  const set = Object.values(prices).filter((v): v is string => Boolean(v))
  check(set.every(v => /^price_[a-zA-Z0-9]+$/.test(v)) && new Set(set).size === set.length, 503)
  return prices
}

export function priceForPlan(env: NodeJS.ProcessEnv, plan: string): string {
  const price = planPrices(env)[plan as PaidPlanId]
  check(price, 503, 'Цената на плана не е конфигурирана.')
  return price
}

export function planForPrice(env: NodeJS.ProcessEnv, price: string | null | undefined): PaidPlanId | null {
  if (!price) return null
  const found = Object.entries(planPrices(env)).find(([, id]) => id === price)
  return found ? found[0] as PaidPlanId : null
}

export const PLAN_RANK: Record<string, number> = { free: 0, build: 1, pro: 2, business: 3 }

export function catalogAmount(plan: string) {
  const p = catalogPlan(plan)
  check(p && p.priceCents > 0, 503)
  return p.priceCents
}
