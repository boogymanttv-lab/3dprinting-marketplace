import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { complaintsAvailable } from '@/lib/foundation/complaint-availability'
import { reply, rpcError, uuid } from '@/lib/foundation/legal-api'

// Mission 005J D51: shared gate for the order-complaint routes. While the rule `order_complaints` is off every route is a 404. Identity comes ONLY from the session;
// who may see or change a complaint is decided inside the database functions (buyer of the order / owner of the shop / staff), never from request fields.
export async function complaintGate() {
  if (!(await complaintsAvailable())) return { res: reply({ error: 'Not found' }, 404) } as const
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { res: reply({ error: 'Unauthorized' }, 401) } as const
  return { user, role, staff: hasMinRole(role, 'operator'), admin: createAdminClient() } as const
}
export const complaintId = async (params: Promise<{ id: string }>) => uuid((await params).id)
export const complaintError = (message: string) =>
  /already_open/.test(message) ? reply({ error: 'already_open' }, 409) : /limit_reached/.test(message) ? reply({ error: 'limit_reached' }, 400) : rpcError(message)
