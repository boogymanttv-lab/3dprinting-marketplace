import type { SupabaseClient } from '@supabase/supabase-js'

// What the database says about a shop's listing limit and the grace period. Nothing here is computed from the clock of the browser or
// invented for display: it comes from plan_transition_preview() (005g-02), which is the same logic the limit triggers use.
export type ShopTransition = {
  phase: 'not_started' | 'grace' | 'awaiting_availability' | 'enforced'
  graceDays: number
  startedAt: string | null
  endsAt: string | null
  currentCap: number | null
  futureCap: number | null
  active: number
  hiddenByLimit: number
  daysLeft: number | null    // computed on the server when the page is rendered
  affected: number
  affectedIds: string[]
}

export async function shopTransition(admin: SupabaseClient, shopId: string): Promise<ShopTransition | null> {
  const { data, error } = await admin.rpc('plan_transition_preview', { p_shop: shopId })
  if (error || !data?.found) return null // before 005g-02 is applied the function does not exist: show nothing, not a guess
  return {
    phase: data.phase, graceDays: data.grace_days, startedAt: data.started_at, endsAt: data.ends_at, daysLeft: daysLeft(data.ends_at),
    currentCap: data.current_cap, futureCap: data.future_cap, active: data.active, hiddenByLimit: data.hidden_by_limit,
    affected: data.affected, affectedIds: data.affected_ids ?? [],
  }
}

export function daysLeft(endsAt: string | null, now = Date.now()): number | null {
  if (!endsAt) return null
  return Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 86400000))
}
