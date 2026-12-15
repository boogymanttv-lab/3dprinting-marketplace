import { createAdminClient } from '@/lib/supabase/admin'
import { livePilotAllows } from '@/lib/billing/policy'
import { createClient } from '@/lib/supabase/server'
import { PlansGrid } from '@/components/plans/PlansGrid'
import type { Plan } from '@/types'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Планове за магазин',
  description: 'Отвори онлайн магазин за 3D принтирани продукти в 3DPrintingBG. Избери план — Free, Pro или Business.',
  alternates: { canonical: '/plans' },
}

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ cancelled?: string }>
}) {
  const params = await searchParams
  const cancelled = params.cancelled === '1'

  const supabase = await createClient()
  const { data: plans } = await supabase
    .from('plans')
    .select('*')
    .in('id', ['free', 'pro', 'business'])
    .order('sort_order')

  // Ако потребителят вече има магазин, планът е смяна/надграждане, не отваряне на нов магазин
  const { data: { user } } = await supabase.auth.getUser()
  const { data: myShop } = user
    ? await supabase.from('shops').select('id, plan_id, stripe_customer_id, stripe_subscription_id, plan_expires_at').eq('owner_id', user.id).maybeSingle()
    : { data: null }

  const live = process.env.STRIPE_MODE === 'live'
  const pilot = !!myShop && !myShop.stripe_customer_id && livePilotAllows(process.env, 'SUBSCRIPTIONS', myShop.id)
  const admin = live && myShop ? createAdminClient() : null
  const liveShop = admin && myShop && user ? (await admin.from('shops')
    .select('billing_live_plan_id,billing_live_plan_until,stripe_live_subscription_id')
    .eq('id', myShop.id).eq('owner_id', user.id).maybeSingle()).data : null
  const activeOffer = !!liveShop?.stripe_live_subscription_id
  const offers = admin && (pilot || activeOffer) && !myShop?.stripe_subscription_id
    ? (await admin.from('billing_live_offers').select('id,amount,max_listings').eq('approved', true)).data ?? []
    : []
  const visiblePlans = (plans ?? []).map(plan => {
    const offer = offers.find(item => item.id === plan.id)
    if (!offer) return plan
    return { ...plan, price_monthly: offer.amount / 100, price_yearly: null,
      max_listings: offer.max_listings, features: [], description: offer.max_listings === null
        ? 'Неограничени активни обяви' : `До ${offer.max_listings} активни обяви` }
  })
  const checkoutPlans = (pilot || activeOffer)
    ? offers.filter(offer => offer.id !== 'free').map(offer => offer.id)
    : undefined

  return (
    <div className="max-w-5xl mx-auto px-4 py-12">
      {cancelled && (
        <div
          className="max-w-2xl mx-auto mb-8 rounded-xl px-5 py-3.5 text-sm text-center font-semibold"
          style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.2)' }}
        >
          Плащането не е завършено. Избери план по-долу, за да опиташ отново.
        </div>
      )}

      {/* Progress steps — само при отваряне на нов магазин */}
      <div className={myShop ? 'hidden' : 'flex items-center justify-center gap-0 mb-10'}>
        {[
          { n: 1, label: 'Избери план' },
          { n: 2, label: 'Основна информация' },
          { n: 3, label: 'Фирмени данни' },
        ].map((step, i) => (
          <div key={step.n} className="flex items-center">
            <div className="flex flex-col items-center">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold"
                style={{
                  background: step.n === 1 ? 'var(--accent)' : 'var(--bg3)',
                  color: step.n === 1 ? '#fff' : 'var(--muted)',
                  border: `2px solid ${step.n === 1 ? 'var(--accent)' : 'var(--border)'}`,
                }}
              >
                {step.n}
              </div>
              <span className="text-xs mt-1.5 whitespace-nowrap" style={{ color: step.n === 1 ? 'var(--text)' : 'var(--muted)' }}>
                {step.label}
              </span>
            </div>
            {i < 2 && (
              <div className="w-16 sm:w-24 h-0.5 mx-2 mb-4" style={{ background: 'var(--border)' }} />
            )}
          </div>
        ))}
      </div>

      <div className="text-center mb-10">
        <h1 className="text-3xl font-black mb-2">Избери своя план</h1>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Започни безплатно, надгради когато растеш. Прекратяването влиза в сила в края на платения период.
        </p>
      </div>

      <PlansGrid
        plans={visiblePlans as Plan[]}
        checkoutPlans={checkoutPlans}
        shop={myShop ? {
          id: myShop.id,
          planId: activeOffer ? liveShop!.billing_live_plan_id : myShop.plan_id,
          hasSubscription: activeOffer || !!myShop.stripe_subscription_id,
          expiresAt: activeOffer ? liveShop!.billing_live_plan_until : myShop.plan_expires_at,
        } : null}
      />

      <p className="text-xs text-center mt-8" style={{ color: 'var(--muted)' }}>
        Плащането се обработва сигурно през Stripe. Можеш да смениш или отмениш плана си по всяко време.
      </p>
    </div>
  )
}
