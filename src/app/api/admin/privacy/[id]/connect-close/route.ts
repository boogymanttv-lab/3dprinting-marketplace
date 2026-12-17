import Stripe from 'stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { mailText, ownerEmail, queueLegalMail } from '@/lib/foundation/legal-mail'
import { body, reply, rpcError, staffGate, uuid } from '@/lib/foundation/legal-api'
import { liveSettings, sandboxSettings } from '@/lib/billing/policy'

/**
 * G4: controlled end of the Stripe link for an erasure request. NO Stripe write: the account belongs to the seller (Full Dashboard) and the platform has no right
 * to close it. `check` is read-only (database blockers plus open Stripe disputes, read with the existing restricted key). `execute` (super_admin, verified identity,
 * typed confirmation) archives the link, stops card payments for the shop and queues a notice. Any failed or unclear Stripe check blocks.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await staffGate('privacy_requests', 'super_admin'); if ('res' in g) return g.res
  const id = uuid((await ctx.params).id); const b = await body(request)
  if (!id) return reply({ error: 'invalid' }, 400)
  const admin = createAdminClient()
  const live = process.env.STRIPE_MODE === 'live'
  const { data: req } = await admin.from('privacy_requests').select('subject_id, kind').eq('id', id).maybeSingle()
  if (!req?.subject_id || req.kind !== 'erasure') return reply({ error: 'Not found' }, 404)
  const accountCol = live ? 'stripe_live_connect_account_id' : 'stripe_connect_account_id'
  const { data: shop } = await admin.from('shops').select(`id, ${accountCol}`).eq('owner_id', req.subject_id).not(accountCol, 'is', null).maybeSingle()
  const account = (shop as unknown as Record<string, string> | null)?.[accountCol]
  if (!shop || !account) return reply({ error: 'Not found' }, 404)

  const checked = async () => {
    const { data, error } = await admin.rpc('connect_unlink_check', { p_shop: shop.id, p_live: live })
    if (error) throw new Error('check')
    const out = data as { blockers: { code: string; count: number }[] }
    try {
      const key = (live ? liveSettings : sandboxSettings)(process.env).key
      const stripe = new Stripe(key)
      const disputes = await stripe.disputes.list({ limit: 20 }, { stripeAccount: account })
      const open = disputes.data.filter(d => ['needs_response', 'under_review', 'warning_needs_response', 'warning_under_review'].includes(d.status)).length
      if (open) out.blockers.push({ code: 'stripe_open_dispute', count: open })
    } catch { out.blockers.push({ code: 'stripe_check_failed', count: 1 }) }
    return { blockers: out.blockers, can_unlink: out.blockers.length === 0 }
  }
  if (b?.action === 'check') { try { return reply({ ok: true, ...(await checked()) }) } catch { return reply({ error: 'Unavailable' }, 503) } }
  if (b?.action !== 'execute' || typeof b.confirm !== 'string') return reply({ error: 'invalid' }, 400)
  let c; try { c = await checked() } catch { return reply({ error: 'Unavailable' }, 503) }
  if (!c.can_unlink) return reply({ error: 'unlink_blocked' }, 409)
  const { error } = await admin.rpc('connect_unlink', { p_shop: shop.id, p_request: id, p_confirm: b.confirm, p_actor: g.user.id, p_role: g.role, p_live: live })
  if (error) return /confirmation_required|identity_not_verified|unlink_blocked/.test(error.message) ? reply({ error: error.message.replace(/^.*?([a-z_]+)$/, '$1') }, 409) : rpcError(error.message)
  await queueLegalMail(admin, { dedupe: `connect-closed:${shop.id}:${id}`, kind: 'connect_closed', to: await ownerEmail(admin, shop.id), ...mailText.connectClosed() })
  return reply({ ok: true })
}
