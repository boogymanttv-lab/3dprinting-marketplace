import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicListings } from '@/lib/cache-sync'

export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { error } = await createAdminClient().rpc('change_account_lifecycle', {
    p_actor: user.id, p_target: user.id, p_action: 'deactivate',
  })
  if (error?.code === '42501') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (error) return NextResponse.json({ error: 'Временно не можем да деактивираме акаунта.' }, { status: 503 })
  syncPublicListings() // a deactivated seller's shop and listings leave the public pages
  return NextResponse.json({ success: true })
}
