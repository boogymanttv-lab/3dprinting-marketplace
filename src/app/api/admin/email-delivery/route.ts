import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

/** D58 monitoring: delivery counters, the shared e-mail budget and the last provider events. Staff only. No addresses, subjects or message text are ever returned. */
export async function GET() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403, headers: noStore })
  const admin = createAdminClient()
  const [summary, events, states] = await Promise.all([
    admin.rpc('legal_health_summary'),
    admin.from('email_provider_events').select('event_type, outcome, bounce_type, bounce_subtype, occurred_at, received_at').order('received_at', { ascending: false }).limit(50),
    admin.from('legal_mail_outbox').select('delivery_state, delivery_conflict').not('provider_message_id', 'is', null).limit(1000),
  ])
  const counts: Record<string, number> = {}
  for (const r of states.data ?? []) counts[r.delivery_state ?? 'no_event'] = (counts[r.delivery_state ?? 'no_event'] ?? 0) + 1
  const s = (summary.data ?? {}) as Record<string, unknown>
  return NextResponse.json({ delivery: s.delivery ?? null, budget: s.budget ?? null, direct_queue: s.direct_queue ?? null, by_state: counts, conflicts: (states.data ?? []).filter(r => r.delivery_conflict).length, recent: events.data ?? [] }, { headers: noStore })
}
