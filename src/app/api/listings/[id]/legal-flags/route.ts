import { body, reply, str, userGate, uuid } from '@/lib/foundation/legal-api'

export async function GET(_r: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await userGate('personalised_items'); if ('res' in g) return g.res
  const id = uuid((await params).id); if (!id) return reply({ error: 'Not found' }, 404)
  const { data } = await g.supabase.from('listing_legal_flags').select('personalised, personalised_note').eq('listing_id', id).maybeSingle()
  return reply({ personalised: data?.personalised ?? false, personalised_note: data?.personalised_note ?? '' })
}

/** R4: the owner marks a listing as personalised. RLS (is_shop_owner) decides who may write; the flag only has an effect while the rule is on. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await userGate('personalised_items'); if ('res' in g) return g.res
  const id = uuid((await params).id); const b = await body(request)
  if (!id || !b || typeof b.personalised !== 'boolean') return reply({ error: 'invalid' }, 400)
  const note = b.personalised_note == null || b.personalised_note === '' ? null : str(b.personalised_note, 1, 500)
  if (b.personalised_note && !note) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.supabase.from('listing_legal_flags').upsert({ listing_id: id, personalised: b.personalised, personalised_note: note, updated_at: new Date().toISOString() }, { onConflict: 'listing_id' }).select('listing_id')
  if (error || !data?.length) return reply({ error: 'Not found' }, 404)
  return reply({ ok: true })
}
