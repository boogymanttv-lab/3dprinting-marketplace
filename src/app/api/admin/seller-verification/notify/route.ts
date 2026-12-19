import { body, reply } from '@/lib/foundation/legal-api'
import { verificationError, verificationGate } from '@/lib/foundation/seller-verification-api'
import { ruleEnabled } from '@/lib/foundation/rules'
import { flushVerificationNotices, verificationConfig } from '@/lib/foundation/seller-verification'

/** D52: the OFFICIAL notification. Starts a 30-day case (window from the rule) for every existing producer that is not confirmed yet and has no open case, at most 50 per call, and queues the
 *  notices into the legal outbox. Super admin only; repeating it changes nothing for shops that already have a case. It limits nobody. */
export async function POST(request: Request) {
  const g = await verificationGate('super_admin'); if ('res' in g) return g.res
  const b = await body(request); if (b?.confirm !== 'NOTIFY') return reply({ error: 'confirm_required' }, 400)
  // The producer answers the notice in the seller-type form; without it the notice would ask for something the producer cannot do.
  if (!(await ruleEnabled('seller_type_form'))) return reply({ error: 'seller_type_form_off' }, 409)
  const cfg = await verificationConfig()
  if (cfg.noticeBasis !== 'delivered' || cfg.windowDays !== 30 || !process.env.RESEND_WEBHOOK_SECRET ||
    process.env.PRINTINGBG_LEGAL_MAIL !== 'true' || process.env.PRINTINGBG_ENABLE_LEGAL_EMAIL !== 'true' ||
    process.env.STRIPE_MODE !== 'live' || !(await ruleEnabled('legal_mail')))
    return reply({ error: 'delivery_configuration_required' }, 409)
  const { data, error } = await g.admin.rpc('seller_verification_start_batch', { p_actor: g.user.id, p_role: g.role, p_window_days: cfg.windowDays, p_limit: 50 })
  if (error) return verificationError(error.message)
  const flushed = await flushVerificationNotices(g.admin).catch(() => null)
  return reply({ ok: true, started: data, windowDays: cfg.windowDays, ...flushed })
}
