import type { SupabaseClient } from '@supabase/supabase-js'

// Read-only preview using the same eligibility calculation as the transition engine.
export async function noticeAudience(admin: SupabaseClient): Promise<{ shops: number; owners: number } | null> {
  const owners = new Set<string>()
  let shops = 0
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await admin.from('shops').select('id,owner_id').order('id').range(offset, offset + 499)
    if (error || !data) return null
    for (let i = 0; i < data.length; i += 12) {
      const results = await Promise.all(data.slice(i, i + 12).map(async shop => {
        const r = await admin.rpc('plan_transition_preview', { p_shop: shop.id })
        return { shop, data: r.data, error: r.error }
      }))
      for (const r of results) {
        if (r.error || !r.data?.found) return null
        if (Number(r.data.affected) > 0) { shops++; if (r.shop.owner_id) owners.add(r.shop.owner_id) }
      }
    }
    if (data.length < 500) break
  }
  return { shops, owners: owners.size }
}

export async function noticeHistory(admin: SupabaseClient): Promise<{ at: string; state: string; delivery: string | null }[] | null> {
  const { data, error } = await admin.from('email_budget_ledger')
    .select('created_at,state,delivery_state').eq('source', 'plan_notice_preview')
    .order('created_at', { ascending: false }).limit(10)
  if (error || !data) return null
  return data.map(r => ({ at: r.created_at, state: r.state, delivery: r.delivery_state }))
}
