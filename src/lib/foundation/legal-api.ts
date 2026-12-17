import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { ruleEnabled, type RuleKey } from '@/lib/foundation/rules'
import type { UserRole } from '@/types'

// Mission 005J Phase 4: small shared helpers for the legal routes. Every route is a 404 while its rule is off.
export const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
export const str = (v: unknown, min: number, max: number) => typeof v === 'string' && v.trim().length >= min && v.trim().length <= max ? v.trim() : null
export const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null
export async function body(request: Request) { return (await request.json().catch(() => null)) as Record<string, unknown> | null }

export async function userGate(rule: RuleKey) {
  if (!(await ruleEnabled(rule))) return { res: reply({ error: 'Not found' }, 404) } as const
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { res: reply({ error: 'Unauthorized' }, 401) } as const
  return { supabase, user } as const
}
export async function staffGate(rule: RuleKey, min: UserRole = 'operator') {
  if (!(await ruleEnabled(rule))) return { res: reply({ error: 'Not found' }, 404) } as const
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { res: reply({ error: 'Unauthorized' }, 401) } as const
  if (!hasMinRole(role, min)) return { res: reply({ error: 'Forbidden' }, 403) } as const
  return { user, role } as const
}
/** The caller's own shop id (never taken from the request). */
export async function ownShop(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  const { data } = await supabase.from('my_shop').select('id,name').eq('owner_id', userId).maybeSingle()
  return data as { id: string; name: string } | null
}
export const rpcError = (message: string) =>
  /not_found/.test(message) ? reply({ error: 'Not found' }, 404) : /rate_limited/.test(message) ? reply({ error: 'Too many requests' }, 429)
  : /required|too_short|invalid|cancelled|not_published|closed|already_extended|blocked|not_verified/.test(message) ? reply({ error: message.replace(/^.*?([a-z_]+)$/, '$1') }, 400) : reply({ error: 'Unavailable' }, 503)
/** Role gate without a rule switch: internal registers (incidents, retention settings) are staff tools, not legal flows. */
export async function adminGate(min: UserRole = 'super_admin') {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { res: reply({ error: 'Unauthorized' }, 401) } as const
  if (!hasMinRole(role, min)) return { res: reply({ error: 'Forbidden' }, 403) } as const
  return { user, role } as const
}
