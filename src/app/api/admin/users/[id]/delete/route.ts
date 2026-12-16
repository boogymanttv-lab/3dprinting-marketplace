import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'super_admin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (id === user.id) return NextResponse.json({ error: 'Не можеш да изтриеш собствения си акаунт оттук.' }, { status: 400 })

  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Потребителят не е намерен.' }, { status: 404 })

  const admin = createAdminClient()

  try {
    const existing = await admin.auth.admin.getUserById(id)
    if (existing.error || !existing.data?.user) return NextResponse.json({ error: 'Потребителят не е намерен.' }, { status: 404 })

    const { data: shop } = await admin
      .from('shops')
      .select('*')
      .eq('owner_id', id)
      .maybeSingle().throwOnError()

    if (shop?.stripe_subscription_id || shop?.stripe_customer_id || shop?.stripe_connect_account_id ||
        shop?.stripe_live_subscription_id || shop?.stripe_live_customer_id || shop?.stripe_live_connect_account_id) {
      return NextResponse.json({ error: 'Акаунтът има Stripe връзка. Необходима е ръчна проверка.' }, { status: 409 })
    }

    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) {
      console.error('[admin/users/delete] failed to delete user', error)
      return NextResponse.json({ error: 'Грешка при изтриване на акаунта.' }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[admin/users/delete] unexpected error', err)
    return NextResponse.json({ error: 'Грешка при изтриване на акаунта.' }, { status: 500 })
  }
}
