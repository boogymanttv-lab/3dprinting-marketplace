import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ruleEnabled, ruleConfig } from '@/lib/foundation/rules'
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()

  const profile = await admin.from('profiles').select('role').eq('id',user.id).maybeSingle()
  if (profile.error || !profile.data) return NextResponse.json({error:'Account role unavailable'},{status:503})
  if (profile.data.role==='super_admin' || user.app_metadata?.system_account===true || user.app_metadata?.protected_account===true)
    return NextResponse.json({error:'Protected account'},{status:403})

  // G4: with the privacy flow on, deletion is a verified, guarded request (open orders, subscriptions and finance records are checked by staff);
  // the account is never hard-deleted from here. With the flow off the previous behaviour is unchanged.
  if (await ruleEnabled('privacy_requests')) {
    const days = Number((await ruleConfig('privacy_requests')).response_days) || 30
    const { error } = await admin.rpc('privacy_request_submit', { p_user: user.id, p_kind: 'erasure', p_note: null, p_days: days })
    if (error) return NextResponse.json({ error: 'Грешка при подаване на заявката.' }, { status: error.message.includes('rate_limited') ? 429 : 503 })
    return NextResponse.json({ success: true, requested: true })
  }

  try {
    const { data: shop } = await admin
      .from('shops')
      .select('*')
      .eq('owner_id', user.id)
      .maybeSingle().throwOnError()

    if (shop?.stripe_subscription_id || shop?.stripe_customer_id || shop?.stripe_connect_account_id ||
        shop?.stripe_live_subscription_id || shop?.stripe_live_customer_id || shop?.stripe_live_connect_account_id) {
      return NextResponse.json({ error: 'Акаунтът има Stripe връзка. Необходима е ръчна проверка.' }, { status: 409 })
    }

    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) {
      console.error('[account/delete] failed to delete user', error)
      return NextResponse.json({ error: 'Грешка при изтриване на акаунта.' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[account/delete] unexpected error', err)
    return NextResponse.json({ error: 'Грешка при изтриване на акаунта.' }, { status: 500 })
  }
}
