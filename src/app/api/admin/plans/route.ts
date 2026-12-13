import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe } from '@/lib/stripe'
import { applyPlanLimitAndNotify } from '@/lib/plan-limits'

async function requireSuperAdmin() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (role !== 'super_admin') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { user }
}

function money(v: unknown): number | null {
  const n = Math.round(parseFloat(String(v ?? '').replace(',', '.')) * 100) / 100
  return Number.isFinite(n) && n >= 0 ? n : null
}

// Stripe цените са непроменими — при нова цена създаваме нов Price в същия продукт.
// Съществуващите абонати остават на старата цена, новите плащат новата.
async function newStripePrice(opts: {
  oldPriceId: string | null
  planId: string
  planName: string
  amount: number
  interval: 'month' | 'year'
}): Promise<string> {
  let product: string | null = null
  if (opts.oldPriceId) {
    const old = await stripe.prices.retrieve(opts.oldPriceId)
    product = typeof old.product === 'string' ? old.product : old.product.id
  }
  if (!product) {
    const p = await stripe.products.create({ name: `3DPrintingBG ${opts.planName}`, metadata: { plan_id: opts.planId } })
    product = p.id
  }
  const price = await stripe.prices.create({
    product,
    currency: 'eur',
    unit_amount: Math.round(opts.amount * 100),
    recurring: { interval: opts.interval },
    metadata: { plan_id: opts.planId },
  })
  if (opts.oldPriceId) {
    // старата цена остава активна за текущите абонати, но не се предлага повече
    await stripe.prices.update(opts.oldPriceId, { active: false }).catch(() => {})
  }
  return price.id
}

export async function PATCH(request: Request) {
  const auth = await requireSuperAdmin()
  if (auth.error) return auth.error

  const b = await request.json().catch(() => null)
  if (!b?.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  const admin = createAdminClient()
  const { data: plan } = await admin.from('plans').select('*').eq('id', b.id).maybeSingle()
  if (!plan) return NextResponse.json({ error: 'Планът не е намерен.' }, { status: 404 })

  const name = String(b.name ?? '').trim().slice(0, 40)
  if (!name) return NextResponse.json({ error: 'Името е задължително.' }, { status: 400 })

  const priceMonthly = money(b.price_monthly)
  const priceYearly = money(b.price_yearly)
  if (priceMonthly === null || priceYearly === null) {
    return NextResponse.json({ error: 'Невалидна цена.' }, { status: 400 })
  }
  if (plan.id === 'free' && (priceMonthly > 0 || priceYearly > 0)) {
    return NextResponse.json({ error: 'Безплатният план трябва да е с цена 0.' }, { status: 400 })
  }

  const rawMax = String(b.max_listings ?? '').trim()
  const maxListings = rawMax === '' ? null : parseInt(rawMax, 10)
  if (maxListings !== null && (!Number.isFinite(maxListings) || maxListings < 0)) {
    return NextResponse.json({ error: 'Невалиден брой обяви.' }, { status: 400 })
  }

  const features = String(b.features ?? '')
    .split('\n').map(f => f.trim()).filter(Boolean).slice(0, 15)

  const patch: Record<string, unknown> = {
    name,
    description: String(b.description ?? '').trim().slice(0, 200) || null,
    features,
    max_listings: maxListings,
    price_monthly: priceMonthly,
    price_yearly: priceYearly,
  }

  // Нова цена → нов Stripe Price (само за платени планове)
  try {
    if (plan.id !== 'free' && priceMonthly > 0 && (Number(plan.price_monthly) !== priceMonthly || !plan.stripe_price_id_monthly)) {
      patch.stripe_price_id_monthly = await newStripePrice({
        oldPriceId: plan.stripe_price_id_monthly, planId: plan.id, planName: name, amount: priceMonthly, interval: 'month',
      })
    }
    if (plan.id !== 'free' && priceYearly > 0 && (Number(plan.price_yearly ?? 0) !== priceYearly || !plan.stripe_price_id_yearly)) {
      patch.stripe_price_id_yearly = await newStripePrice({
        oldPriceId: plan.stripe_price_id_yearly, planId: plan.id, planName: name, amount: priceYearly, interval: 'year',
      })
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Stripe грешка'
    return NextResponse.json({ error: `Цената не е сменена — Stripe върна грешка: ${msg}` }, { status: 502 })
  }

  const { error } = await admin.from('plans').update(patch).eq('id', plan.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // По избор: веднага прилагаме по-малкия лимит към магазините на този план
  let affected = 0
  const lowered = maxListings !== null && (plan.max_listings === null || maxListings < plan.max_listings)
  if (b.apply_limit && lowered) {
    const { data: shops } = await admin.from('shops').select('id').eq('plan_id', plan.id)
    for (const s of shops ?? []) {
      const hidden = await applyPlanLimitAndNotify(admin, s.id, { onlyIfHidden: true })
      if (hidden > 0) affected++
    }
  }

  revalidatePath('/plans')
  return NextResponse.json({ ok: true, affected, newStripePrice: !!(patch.stripe_price_id_monthly || patch.stripe_price_id_yearly) })
}
