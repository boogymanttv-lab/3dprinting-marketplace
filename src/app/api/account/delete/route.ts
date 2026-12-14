import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminClient()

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
