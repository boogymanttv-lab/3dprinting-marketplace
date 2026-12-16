import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ruleEnabled } from '@/lib/foundation/rules'
import { gpsrMissing, parseGpsr } from '@/lib/foundation/gpsr'

/** Saves the GPSR fields of the owner's listing (RLS: owner only). Answers 404 while the `gpsr_listing_fields` rule is off. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  if (!(await ruleEnabled('gpsr_listing_fields'))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const fields = parseGpsr(await request.json().catch(() => null))
  if (!fields) return NextResponse.json({ error: 'Invalid' }, { status: 400 })
  const { data, error } = await supabase.from('listing_gpsr').upsert({ listing_id: id, ...fields, updated_at: new Date().toISOString() }).select('listing_id')
  if (error || !data?.length) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ ok: true, missing: gpsrMissing(fields) })
}
