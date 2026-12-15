'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check } from 'lucide-react'
import type { Plan, BillingInterval } from '@/types'
import { trackStripeCheckout } from '@/lib/analytics-checkout'
import { buttonClass } from '@/components/ui/Button'
import { cn, formatPrice } from '@/lib/utils'

export interface PlansShop {
  id: string
  planId: string
  hasSubscription: boolean   // има активен Stripe абонамент
  expiresAt: string | null
}

export function PlansGrid({ plans, shop = null, checkoutPlans }: { plans: Plan[]; shop?: PlansShop | null; checkoutPlans?: string[] }) {
  const [interval, setInterval] = useState<BillingInterval>('monthly')
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [error, setError] = useState('')

  // Магазинът вече съществува → надграждане през Stripe Checkout (без активен абонамент)
  // или през Stripe портала (ако вече има абонамент — иначе ще се плаща два пъти).
  async function changePlan(planId: string) {
    if (!shop) return
    setError('')
    setBusyPlan(planId)
    try {
      const res = shop.hasSubscription
        ? await fetch('/api/stripe/portal', { method: 'POST' })
        : await fetch('/api/stripe/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ planId, interval: checkoutPlans ? 'monthly' : interval, shopId: shop.id }),
          })
      const data = await res.json()
      if (res.ok && data.url) {
        if (!shop.hasSubscription) trackStripeCheckout(data.sessionId, { checkout_type: 'subscription', items: [{ item_id: 'seller_subscription' }] })
        window.location.assign(data.url)
        return
      }
      setError(data.error || 'Грешка при връзка със Stripe.')
    } catch {
      setError('Грешка при връзка със Stripe.')
    }
    setBusyPlan(null)
  }

  const yearlySaving = (plan: Plan) => plan.price_yearly && plan.price_monthly > 0
    ? Math.round((1 - plan.price_yearly / (plan.price_monthly * 12)) * 100) : 0
  const bestSaving = Math.max(0, ...plans.map(yearlySaving))

  return (
    <>
      {!checkoutPlans && plans.some(plan => plan.price_yearly) && (
        <div className="mb-8 flex justify-center">
          <div role="group" aria-label="Период на плащане" className="inline-flex gap-1 rounded-lg border border-line bg-subtle p-1">
            {(['monthly', 'yearly'] as BillingInterval[]).map(opt => (
              <button key={opt} type="button" onClick={() => setInterval(opt)} aria-pressed={interval === opt}
                className={cn('h-9 rounded-md px-4 text-sm font-medium transition-colors', interval === opt ? 'bg-white text-ink shadow-raised' : 'text-muted hover:text-ink')}>
                {opt === 'monthly' ? 'Месечно' : 'Годишно'}
                {opt === 'yearly' && bestSaving > 0 && <span className="ml-1.5 text-xs text-success">до −{bestSaving}%</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p role="alert" className="mx-auto mb-4 max-w-xl rounded-lg border border-danger/20 bg-danger-soft px-4 py-2.5 text-center text-sm text-danger">{error}</p>}
      {shop && (
        <p className="mb-6 text-center text-sm text-muted">
          Магазинът ти е на план <strong className="font-semibold text-ink">{plans.find(p => p.id === shop.planId)?.name ?? shop.planId}</strong>
          {shop.expiresAt && shop.planId !== 'free' && !shop.hasSubscription
            ? ` · важи до ${new Date(shop.expiresAt).toLocaleDateString('bg-BG')}` : ''}
          .
        </p>
      )}

      <ul className="grid grid-cols-1 gap-4 text-left md:grid-cols-3">
        {plans.map(plan => {
          const highlight = plan.id === 'pro'
          const isFree = plan.price_monthly === 0
          const href = `/open-shop?plan=${plan.id}&interval=${interval}`
          const yearly = !checkoutPlans && interval === 'yearly' && !isFree && plan.price_yearly
          const displayPrice = yearly ? plan.price_yearly! : plan.price_monthly
          const current = shop && plan.id === shop.planId
          // The listing limit is shown above; skip features that only repeat it.
          const features = ((plan.features as string[] | null) ?? []).filter(f => !/(активни|неограничени) обяви/i.test(f))

          return (
            <li key={plan.id} className={cn('relative flex flex-col rounded-xl border bg-white p-6', highlight ? 'border-ink shadow-raised' : 'border-line')}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-ink">{plan.name}</h3>
                {current && <span className="rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-success">Текущ план</span>}
              </div>
              <p className="mt-4 flex items-baseline gap-1.5">
                <span className="text-[36px] leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">{isFree ? '0 €' : formatPrice(displayPrice)}</span>
                <span className="text-sm text-muted">{isFree ? 'без месечна такса' : yearly ? '/ година' : '/ месец'}</span>
              </p>
              {yearly && <p className="mt-1 text-xs text-success">≈ {formatPrice(plan.price_yearly! / 12)} на месец</p>}
              <p className="mt-4 border-t border-line pt-4 text-sm font-medium text-ink">
                {plan.max_listings === null ? 'Неограничен брой активни обяви' : `До ${plan.max_listings} активни обяви`}
              </p>
              {features.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {features.map((feature, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-muted">
                      <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />
                      {feature}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-auto pt-6">
                {shop ? (
                  current ? (
                    <p className="flex h-11 items-center justify-center rounded-lg border border-line bg-subtle text-sm text-muted">Използваш този план</p>
                  ) : isFree ? (
                    <Link href="/dashboard/settings" className={buttonClass('secondary', 'md', 'w-full')}>Управление на плана</Link>
                  ) : (
                    <button type="button"
                      onClick={() => changePlan(plan.id)}
                      disabled={busyPlan !== null || (!!checkoutPlans && !shop.hasSubscription && !checkoutPlans.includes(plan.id))}
                      className={buttonClass(highlight ? 'primary' : 'secondary', 'md', 'w-full')}>
                      {busyPlan === plan.id ? 'Зареждане…' : shop.hasSubscription ? 'Управлявай абонамента' : `Премини на ${plan.name}`}
                    </button>
                  )
                ) : (
                  <Link href={href} className={buttonClass(highlight ? 'primary' : 'secondary', 'md', 'w-full')}>
                    {isFree ? 'Започни безплатно' : `Избери ${plan.name}`}
                  </Link>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
