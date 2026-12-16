import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { applyPlanLimitAndNotify } from '@/lib/plan-limits'
import { syncPublicListings } from '@/lib/cache-sync'

export const maxDuration = 60

// Вика се ежедневно от Vercel Cron (виж vercel.json). Връща на Free магазините
// с РЪЧНО зададен план (без Stripe абонамент), чиято крайна дата е изтекла,
// скрива обявите над лимита и праща имейл на собственика.
// Платените през Stripe планове се управляват от webhook-а.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = createAdminClient()
  const live = process.env.STRIPE_MODE === 'live'
  const expiration = admin
    .from('shops')
    .update({ plan_id: 'free', billing_interval: null, plan_starts_at: null, plan_expires_at: null })
    .neq('plan_id', 'free')
    .is('stripe_subscription_id', null)
    .not('plan_expires_at', 'is', null)
    .lt('plan_expires_at', new Date().toISOString())
  const { data: expired, error } = live
    ? await expiration.select('id,billing_live_plan_id')
    : await expiration.select('id')

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  for (const s of expired ?? []) {
    if (!('billing_live_plan_id' in s && s.billing_live_plan_id)) await applyPlanLimitAndNotify(admin, s.id)
  }

  // Резервно изтичане на промоции на обяви (основният начин е pg_cron всяка минута)
  const nowIso = new Date().toISOString()
  await admin.from('listings').update({ promo_rank: 0 }).gt('promo_rank', 0).lt('promo_until', nowIso)
  syncPublicListings() // plan expiry may hide listings; promo ranks change the order of the lists
  await admin.from('service_orders').update({ status: 'done' })
    .eq('status', 'active').lt('ends_at', nowIso)

  return NextResponse.json({ expired: expired?.length ?? 0 })
}
