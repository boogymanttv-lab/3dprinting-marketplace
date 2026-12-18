import { cardPaymentStatus, CARD_STATUS_LABEL } from '@/lib/billing/availability'
import { createAdminClient } from '@/lib/supabase/admin'
import { liveShopAllows } from '@/lib/billing/policy'
import { createClient } from '@/lib/supabase/server'
import { PlansGrid } from '@/components/plans/PlansGrid'
import { shopTransition } from '@/lib/plans/transition'
import { COMMISSION, PAID_PLAN_IDS, commissionPercent, isCatalogPlanId, isPaidPlanId } from '@/lib/plans/catalog'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Планове за магазин',
  description: 'Отвори онлайн магазин за 3D принтирани продукти в 3DPrintingBG. Избери план — Free, Build, Build Pro или Business.',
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

  // Ако потребителят вече има магазин, планът е смяна/надграждане, не отваряне на нов магазин
  const { data: { user } } = await supabase.auth.getUser()
  const { data: myShop } = user
    ? await supabase.from('my_shop').select('id, plan_id, stripe_customer_id, stripe_subscription_id, plan_expires_at').eq('owner_id', user.id).maybeSingle()
    : { data: null }

  const live = process.env.STRIPE_MODE === 'live'
  const cardStatus = cardPaymentStatus(process.env)
  const pilot = !!myShop && liveShopAllows(process.env, 'SUBSCRIPTIONS', myShop.id)
  const admin = myShop ? createAdminClient() : null
  // 005H: the paid right is the same in Sandbox and Live: billing_live_* written only from a paid Stripe invoice.
  const paidShop = admin && myShop && user ? (await admin.from('shops')
    .select('billing_live_plan_id,billing_live_plan_until,stripe_live_subscription_id')
    .eq('id', myShop.id).eq('owner_id', user.id).maybeSingle()).data : null
  const activeOffer = !!paidShop?.stripe_live_subscription_id && !!paidShop.billing_live_plan_until && new Date(paidShop.billing_live_plan_until) > new Date()
  // Which paid plans can really be bought now. Live: only approved offers for the pilot shop; otherwise "Предстои".
  const offers = live && admin && pilot ? (await admin.from('billing_live_offers').select('id').eq('approved', true)).data ?? [] : []
  const purchasable = new Set<string>(live ? offers.map(offer => offer.id).filter(id => id !== 'free') : PAID_PLAN_IDS)

  // The shop's own situation: today's real plan and limit, the final limit, and the grace period (from the database).
  const transition = admin && myShop ? await shopTransition(admin, myShop.id) : null
  const currentPlanId = activeOffer ? paidShop!.billing_live_plan_id : myShop && isCatalogPlanId(myShop.plan_id) && myShop.plan_id === 'free' ? 'free'
    : myShop && isCatalogPlanId(myShop.plan_id) && isPaidPlanId(myShop.plan_id) && myShop.stripe_subscription_id ? myShop.plan_id : null
  const legacyPlan = myShop && !currentPlanId ? myShop.plan_id : null

  return (
    <div className="bg-white">
      <div className="public-intro border-b border-line bg-subtle">
        <div className="mx-auto max-w-6xl px-4 py-8 text-center md:py-10">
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
          <h1 className="text-[30px] font-bold tracking-[-0.035em] text-ink md:text-[38px]">{myShop ? 'Планът на магазина ти' : 'Избери план за магазина си'}</h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] text-muted">
            Цените са в евро, само месечни. Комисионата и всички функции са еднакви за четирите плана — разликата е броят на активните обяви.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
        {cancelled && (
          <div role="status" className="mx-auto mb-8 max-w-2xl rounded-lg border border-danger/20 bg-danger-soft px-5 py-3.5 text-center text-sm text-danger">
            Плащането не е завършено. Избери план по-долу, за да опиташ отново.
          </div>
        )}

        <PlansGrid
          purchasable={[...purchasable]}
          shop={myShop ? {
            id: myShop.id,
            currentPlanId,
            legacyPlan,
            hasSubscription: activeOffer,
            expiresAt: activeOffer ? paidShop!.billing_live_plan_until : myShop.plan_expires_at,
            transition,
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
            <div><dt className="font-medium text-ink">Такси: платформа и Stripe</dt><dd className="mt-1 text-sm leading-relaxed text-muted">Комисионата на платформата е {commissionPercent(COMMISSION.cardBps)} при картови плащания и 0% при наложен платеж. Stripe удържа отделно собствени такси за обработка според своите условия; те не са част от комисионата на платформата.</dd></div>
          </dl>
          <p className="mt-6 text-xs text-muted">Това не е гаранция срещу измами или връщане на средства. Спорове и възстановявания следват условията на Stripe и правилата на платформата.</p>
        </section>

        <section aria-labelledby="billing-facts" className="mt-12 grid gap-4 md:grid-cols-3">
          <h2 id="billing-facts" className="sr-only">Как се таксува</h2>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Такса при картово плащане</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {`При поръчка, платена с карта през платформата, се удържа комисиона ${commissionPercent(COMMISSION.cardBps)} от сумата — еднаква за всички планове. Картовите плащания още не са включени.`}
            </p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Наложен платеж и лично предаване</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Платформата не удържа комисиона при поръчки, платени с наложен платеж или на място.</p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <h3 className="font-medium text-ink">Смяна и прекратяване</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">Прекратяването влиза в сила в края на платения период. Скритите заради лимит обяви не се изтриват и се връщат лесно при подходящ план.</p>
          </div>
        </section>

        <p className="mt-8 text-center text-xs text-muted">Плащанията се обработват от Stripe. Съществуващите магазини запазват текущите си права, докато не започне официалният преход.</p>
      </div>
    </div>
  )
}
