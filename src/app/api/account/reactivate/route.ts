import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Called right after a successful login — if the account was temporarily
// closed, being able to log in again automatically brings everything back.
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: reactivated, error } = await createAdminClient().rpc('change_account_lifecycle', {
    p_actor: user.id, p_target: user.id, p_action: 'reactivate',
  })
  if (error?.code === '42501') return NextResponse.json({ reactivated: false }, { status: 403 })
  if (error) return NextResponse.json({ reactivated: false }, { status: 503 })
  return NextResponse.json({ reactivated })
}
