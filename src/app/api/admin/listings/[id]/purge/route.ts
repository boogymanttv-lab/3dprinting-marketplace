import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings } from '@/lib/cache-sync'
import { notifyIndexNow } from '@/lib/indexnow'
import { publicListingPath } from '@/lib/indexnow-public'

// 005F: окончателно почистване на потвърдена ТЕСТОВА обява и тестовите ѝ зависимости. Само super_admin
// (проверява се тук и повторно в базата). GET = преглед на всичко засегнато и на блокерите, нищо не се изтрива.
// POST = изтриване след точно потвърждение; базата отказва при реални финансови операции или чужди записи.
// Не се променят външни ключове и не се ползва CASCADE: функциите трият изрично, в една транзакция.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function authorize(id: string) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (role !== 'super_admin') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  if (!UUID.test(id)) return { error: NextResponse.json({ error: 'Невалидна обява.' }, { status: 400 }) }
  return { user }
}

const ids = (value: unknown) => (Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [])
  .filter((v): v is string => typeof v === 'string' && UUID.test(v))

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if (auth.error) return auth.error
  const { data, error } = await createAdminClient().rpc('admin_listing_purge_plan', { p_actor: auth.user.id, p_listing: id, p_test_accounts: ids(new URL(request.url).searchParams.get('test')) })
  if (error) {
    console.error('[admin/listings/purge:plan]', error.message)
    return NextResponse.json({ error: 'Прегледът не можа да се подготви.' }, { status: 500 })
  }
  if (!data?.found) return NextResponse.json({ error: 'Обявата не е намерена.' }, { status: 404 })
  return NextResponse.json(data)
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if (auth.error) return auth.error
  const body = await request.json().catch(() => null)
  const previouslyPublic = await publicListingPath(id)
  const confirm = typeof body?.confirm === 'string' ? body.confirm : ''
  const { data, error } = await createAdminClient().rpc('admin_listing_purge', { p_actor: auth.user.id, p_listing: id, p_confirm: confirm, p_test_accounts: ids(body?.testAccounts) })
  if (error) {
    // P0001 = blocked or wrong confirmation (message is ours, safe to show); everything else stays generic.
    const blocked = error.code === 'P0001' || error.code === 'P0002'
    if (!blocked) console.error('[admin/listings/purge]', error.message)
    return NextResponse.json({ error: blocked ? error.message : 'Изтриването не беше изпълнено.' }, { status: blocked ? 409 : 500 })
  }
  syncPublicListings({ listingId: id })
  if (data?.deleted === true) notifyIndexNow(previouslyPublic)
  return NextResponse.json({ success: true, deleted: data?.deleted === true })
}
