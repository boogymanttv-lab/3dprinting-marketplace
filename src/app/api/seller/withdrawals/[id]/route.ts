import { createAdminClient } from '@/lib/supabase/admin'
import { reply, userGate, uuid } from '@/lib/foundation/legal-api'

/** R3: the seller acknowledges a withdrawal request for their own shop (the database checks ownership). */
export async function POST(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await userGate('withdrawal_button'); if ('res' in g) return g.res
  const id = uuid((await params).id); if (!id) return reply({ error: 'Not found' }, 404)
  const { data, error } = await createAdminClient().rpc('order_withdrawal_ack', { p_id: id, p_owner: g.user.id })
  if (error) return reply({ error: 'Unavailable' }, 503)
  return data === true ? reply({ ok: true }) : reply({ error: 'Not found' }, 404)
}
