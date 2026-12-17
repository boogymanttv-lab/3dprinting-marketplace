import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { ruleEnabled } from '@/lib/foundation/rules'
import { reply, rpcError } from '@/lib/foundation/legal-api'
import type { UserRole } from '@/types'

/** D52 gate: 404 while the rule `seller_confirmation` is off (nothing is revealed), then session + role. Identity and role come only from the session. */
export async function verificationGate(min: UserRole = 'operator') {
  if (!(await ruleEnabled('seller_confirmation'))) return { res: reply({ error: 'Not found' }, 404) } as const
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { res: reply({ error: 'Unauthorized' }, 401) } as const
  if (!hasMinRole(role, min)) return { res: reply({ error: 'Forbidden' }, 403) } as const
  return { user, role, admin: createAdminClient() } as const
}
export const verificationError = (m: string) => /not_declared|note_required|invalid_decision|invalid_window|notice_not_failed|no_conflict/.test(m) ? reply({ error: m.replace(/^.*?(not_declared|note_required|invalid_decision|invalid_window|notice_not_failed|no_conflict).*$/, '$1') }, 400) : rpcError(m)
