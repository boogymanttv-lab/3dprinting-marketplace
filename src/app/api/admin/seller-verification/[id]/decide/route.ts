import { body, reply, str, uuid } from '@/lib/foundation/legal-api'
import { verificationError, verificationGate } from '@/lib/foundation/seller-verification-api'
import { DECISIONS, flushVerificationNotices } from '@/lib/foundation/seller-verification'

/** D52: confirm / request information / close a case. Operator+; the database audits it with the real role and refuses to confirm a producer who has not declared a type. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await verificationGate(); if ('res' in g) return g.res
  const id = uuid((await params).id), b = await body(request), decision = b?.decision
  const raw = b?.note, note = raw == null || raw === '' ? '' : str(raw, 0, 1000)
  if (!id || typeof decision !== 'string' || !(DECISIONS as readonly string[]).includes(decision) || note === null) return reply({ error: 'invalid' }, 400)
  const { data, error } = await g.admin.rpc('seller_verification_decide', { p_case: id, p_actor: g.user.id, p_role: g.role, p_decision: decision, p_note: note })
  if (error) return verificationError(error.message)
  if (!data) return reply({ error: 'Not found' }, 404)
  await flushVerificationNotices(g.admin).catch(() => {})
  return reply({ ok: true })
}
