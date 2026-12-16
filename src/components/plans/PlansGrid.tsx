'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { trackStripeCheckout } from '@/lib/analytics-checkout'
import { buttonClass } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import { PLAN_CATALOG, INCLUDED_IN_EVERY_PLAN, COMMISSION, commissionPercent, limitLabel, planPriceLabel, type PlanId } from '@/lib/plans/catalog'
import type { ShopTransition } from '@/lib/plans/transition'

export interface PlansShop {
  id: string
  currentPlanId: string | null   // a catalog plan the shop really has, or null when it only has legacy rights
  legacyPlan: string | null      // id of the legacy plan when currentPlanId is null
  hasSubscription: boolean
  expiresAt: string | null
  transition: ShopTransition | null
}

const LEGACY_NAMES: Record<string, string> = { free: 'Free (наследен лимит 10)', starter: 'Starter', pro: 'Pro (стар план)', business: 'Business (стар план)', unlimited: 'Unlimited' }

export function PlansGrid({ shop = null, purchasable }: { shop?: PlansShop | null; purchasable: string[] }) {
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function buy(planId: PlanId) {
    if (!shop) return
    setError('')
    setBusyPlan(planId)
    try {
      const res = shop.hasSubscription
        ? await fetch('/api/stripe/portal', { method: 'POST' })
        : await fetch('/api/stripe/checkout', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ planId, interval: 'monthly', shopId: shop.id }),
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

  const t = shop?.transition ?? null
  return (
    <>
      {error && <p role="alert" className="mx-auto mb-4 max-w-xl rounded-lg border border-danger/20 bg-danger-soft px-4 py-2.5 text-center text-sm text-danger">{error}</p>}
      {shop && (
        <div className="mx-auto mb-8 max-w-3xl rounded-lg border border-line bg-subtle px-5 py-4 text-sm text-muted" data-testid="current-plan-note">
          <p>
            Текущ план на магазина:{' '}
            <strong className="font-semibold text-ink">
              {shop.currentPlanId ? PLAN_CATALOG.find(p => p.id === shop.currentPlanId)?.name : (LEGACY_NAMES[shop.legacyPlan ?? ''] ?? shop.legacyPlan)}
            </strong>
            {t && ` · сега до ${t.currentCap ?? '∞'} активни обяви, активни: ${t.active}`}
            {shop.expiresAt && shop.currentPlanId && shop.currentPlanId !== 'free' ? ` · важи до ${new Date(shop.expiresAt).toLocaleDateString('bg-BG')}` : ''}.
          </p>
          {t && t.phase !== 'enforced' && t.futureCap !== null && t.currentCap !== t.futureCap && (
            <p className="mt-1.5">
              След официалния преход лимитът ще бъде <strong className="text-ink">{t.futureCap}</strong>.{' '}
              {t.phase === 'not_started' ? 'Преходният период още не е започнал и датата ще бъде обявена предварително.' : t.endsAt ? `Преходният период е до ${new Date(t.endsAt).toLocaleDateString('bg-BG')}.` : ''}
              {t.affected > 0 && ` Засегнати обяви: ${t.affected}.`}
            </p>
          )}
        </div>
      )}

      <ul className="grid grid-cols-1 gap-4 text-left sm:grid-cols-2 xl:grid-cols-4">
        {PLAN_CATALOG.map(plan => {
          const isFree = plan.priceCents === 0
          const current = !!shop && shop.currentPlanId === plan.id
          const canBuy = purchasable.includes(plan.id)
          const href = `/open-shop?plan=${plan.id}`
          return (
            <li key={plan.id} data-plan={plan.id} className={cn('relative flex flex-col rounded-xl border bg-white p-6', plan.highlight ? 'border-ink shadow-raised' : 'border-line')}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-ink">{plan.name}</h3>
                {current && <span className="rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-success">Текущ план</span>}
              </div>
              <p className="mt-4 flex items-baseline gap-1.5">
                <span className="text-[34px] leading-none font-semibold tracking-[-0.02em] text-ink tabular-nums">{planPriceLabel(plan)}</span>
                <span className="text-sm text-muted">{isFree ? 'без месечна такса' : '/ месец'}</span>
              </p>
              <p className="mt-4 border-t border-line pt-4 text-sm font-medium text-ink">{limitLabel(plan.maxListings)}</p>
              <ul className="mt-3 space-y-2">
                <li className="flex items-start gap-2 text-sm text-muted"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />Всички функции на платформата</li>
                <li className="flex items-start gap-2 text-sm text-muted"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />{commissionPercent(COMMISSION.cardBps)} комисиона при картово плащане, {commissionPercent(COMMISSION.cashOnDeliveryBps)} при наложен платеж</li>
              </ul>

              <div className="mt-auto pt-6">
                {shop ? (
                  current ? (
                    <p className="flex h-11 items-center justify-center rounded-lg border border-line bg-subtle text-sm text-muted">Използваш този план</p>
                  ) : isFree ? (
                    <Link href="/dashboard/settings" className={buttonClass('secondary', 'md', 'w-full')}>Управление на плана</Link>
                  ) : canBuy ? (
                    <button type="button" onClick={() => buy(plan.id)} disabled={busyPlan !== null}
                      className={buttonClass(plan.highlight ? 'primary' : 'secondary', 'md', 'w-full')}>
                      {busyPlan === plan.id ? 'Зареждане…' : shop.hasSubscription ? 'Управлявай абонамента' : `Премини на ${plan.name}`}
                    </button>
                  ) : (
                    <p aria-disabled="true" className="flex h-11 items-center justify-center rounded-lg border border-dashed border-line-strong text-sm text-muted">Предстои</p>
                  )
                ) : isFree || canBuy ? (
                  <Link href={href} className={buttonClass(plan.highlight ? 'primary' : 'secondary', 'md', 'w-full')}>{isFree ? 'Започни безплатно' : `Избери ${plan.name}`}</Link>
                ) : (
                  <p aria-disabled="true" className="flex h-11 items-center justify-center rounded-lg border border-dashed border-line-strong text-sm text-muted">Предстои</p>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <section aria-labelledby="in-every-plan" className="mt-8 rounded-xl border border-line p-6">
        <h2 id="in-every-plan" className="text-base font-semibold text-ink">Във всеки план</h2>
        <ul className="mt-3 grid gap-x-6 gap-y-2 text-sm text-muted sm:grid-cols-2 lg:grid-cols-3">
          {INCLUDED_IN_EVERY_PLAN.map(item => (
            <li key={item} className="flex items-start gap-2"><Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />{item}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted">Платеното промотиране и рекламите са отделни услуги и не са включени в абонаментите. Абонаментите не дават значки за репутация.</p>
      </section>
    </>
  )
}
