import { cardPaymentStatus, CARD_STATUS_LABEL } from '@/lib/billing/availability'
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
  const cardStatus = cardPaymentStatus(process.env)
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

  // Commission comes from the plans' own fee_bps (basis points); shown only when every plan states it.
  const feeRates = [...new Set(visiblePlans.map(plan => (plan as Plan & { fee_bps?: number | null }).fee_bps).filter((v): v is number => typeof v === 'number'))]
  const commission = feeRates.length === 1 ? `${(feeRates[0] / 100).toLocaleString('bg-BG')}%` : null

  return (
    <div className="bg-white">
      <div className="border-b border-line bg-subtle">
        <div className="mx-auto max-w-5xl px-4 py-12 text-center md:py-16">
          {!myShop && (
            <ol className="mb-8 flex items-center justify-center gap-2 text-xs text-muted" aria-label="Стъпки за отваряне на магазин">
              {['Избери план', 'Основна информация', 'Фирмени данни'].map((label, i) => (
                <li key={label} className="flex items-center gap-2">
                  <span aria-current={i === 0 ? 'step' : undefined} className={i === 0 ? 'inline-flex size-6 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white' : 'inline-flex size-6 items-center justify-center rounded-full border border-line-strong bg-white text-[11px] text-muted'}>{i + 1}</span>
                  <span className={i === 0 ? 'hidden font-medium text-ink sm:inline' : 'hidden sm:inline'}>{label}</span>
                  {i < 2 && <span aria-hidden="true" className="h-px w-6 bg-line-strong sm:w-10" />}
                </li>
              ))}
            </ol>
          )}
          <p className="eyebrow mb-4">Планове за магазини</p>
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-ink md:text-[40px]">{myShop ? 'Планът на магазина ти' : 'Избери план за магазина си'}</h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] text-muted">
            Цените са в евро. Разликата между плановете е броят на активните обяви.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 py-10 md:py-14">
        {cancelled && (
          <div role="status" className="mx-auto mb-8 max-w-2xl rounded-lg border border-danger/20 bg-danger-soft px-5 py-3.5 text-center text-sm text-danger">
            Плащането не е завършено. Избери план по-долу, за да опиташ отново.
          </div>
        )}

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

        <section aria-labelledby="why-online" className="mt-12 rounded-xl border border-line bg-subtle p-6 md:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="why-online" className="text-xl font-semibold text-ink">Защо онлайн плащане през платформата</h2>
            {cardStatus !== 'available' && <span className="rounded-md border border-line bg-white px-2 py-0.5 text-xs font-medium text-muted">{CARD_STATUS_LABEL[cardStatus]}</span>}
          </div>
          <p className="mt-2 max-w-2xl text-sm text-muted">Наложеният платеж остава достъпен. Предварителното плащане с карта е допълнителна възможност за магазините, които го включат.</p>
          <dl className="mt-6 grid gap-5 sm:grid-cols-2">
            <div><dt className="font-medium text-ink">Обработка през Stripe</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Данните на картата се въвеждат при Stripe. Платформата и магазинът не ги виждат и не ги съхраняват.</dd></div>
            <div><dt className="font-medium text-ink">Потвърдени плащания</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Поръчката се маркира като платена едва след потвърждение от Stripe, не по твърдение на купувача.</dd></div>
            <div><dt className="font-medium text-ink">По-малко фиктивни поръчки</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Предварително платената поръчка показва сериозно намерение и намалява риска от поръчки без реален купувач. Не го премахва напълно.</dd></div>
            <div><dt className="font-medium text-ink">Проследима история</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Всяко плащане е свързано с поръчка, дата и сума, видими за двете страни.</dd></div>
            <div><dt className="font-medium text-ink">По-малко непотърсени пратки</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Когато поръчката е платена предварително, рискът пратката да остане непотърсена е по-малък, отколкото при наложен платеж.</dd></div>
            <div><dt className="font-medium text-ink">Такси: платформа и Stripe</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Комисионата на платформата е {commission ?? '10%'} при картови плащания и 0% при наложен платеж. Stripe удържа отделно собствени такси за обработка според своите условия; те не са част от комисионата на платформата.</dd></div>
          </dl>
          <p className="mt-6 text-xs text-muted">Това не е гаранция срещу измами или връщане на средства. Спорове и възстановявания следват условията на Stripe и правилата на платформата.</p>
        </section>

        <section aria-labelledby="billing-facts" className="mt-12 grid gap-4 md:grid-cols-3">
          <h2 id="billing-facts" className="sr-only">Как се таксува</h2>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Такса при картово плащане</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {commission
                ? `При поръчка, платена с карта през платформата, се удържа комисиона ${commission} от сумата.`
                : 'При поръчка, платена с карта през платформата, се удържа комисиона според плана.'}
            </p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Наложен платеж и лично предаване</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Платформата не удържа комисиона при поръчки, платени с наложен платеж или на място.</p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Смяна и прекратяване</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Можеш да смениш или прекратиш плана. Прекратяването влиза в сила в края на платения период.</p>
          </div>
        </section>

        <p className="mt-8 text-center text-xs text-muted">Плащанията се обработват от Stripe. Съществуващите магазини запазват текущия си план и условия.</p>
      </div>
    </div>
  )
}
