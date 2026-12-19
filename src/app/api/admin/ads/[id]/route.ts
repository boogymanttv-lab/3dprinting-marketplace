import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { validateAdInput } from '@/lib/ads'

// Edit or pause/end a campaign (operator and above). Campaigns are never deleted: ended ones keep their statistics.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Невалидна кампания.' }, { status: 400 })

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 })
  const parsed = validateAdInput(body as Record<string, unknown>, true)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (Object.keys(parsed.value).length === 0) return NextResponse.json({ error: 'Няма промени.' }, { status: 400 })

  const admin = createAdminClient()
  const managed = await admin.from('admin_privileges').select('id').eq('kind','ad')
    .contains('config',{campaign:id}).limit(1).maybeSingle()
  if (managed.error) return NextResponse.json({error:'Не може да се провери типът на кампанията.'},{status:503})
  if (managed.data) return NextResponse.json({error:'Кампанията се управлява от „Привилегии и преференции“.'},{status:409})
  const { data, error } = await admin.from('ad_campaigns').update({ ...parsed.value, updated_at: new Date().toISOString() }).eq('id', id).is('owner_id', null).select('id').maybeSingle()
  if (error) return NextResponse.json({ error: 'Промяната не беше записана.' }, { status: 400 })
  if (!data) return NextResponse.json({ error: 'Кампанията не е намерена.' }, { status: 404 })
  return NextResponse.json({ success: true })
}
