import type Stripe from 'stripe'
import type { BillingContext } from '@/lib/stripe'
import { objectId } from '@/lib/billing/policy'
import { meshy, type ProviderTask } from './providers'

export function studioUsage(task: ProviderTask, rate: number | null | undefined): { consumed_credits?: number; actual_cost_micros?: number } {
  const credits = task.consumed_credits
  if (!['SUCCEEDED','FAILED','CANCELED'].includes(task.status) || typeof credits !== 'number' ||
    !Number.isSafeInteger(credits) || credits < 0) return {}
  const micros = credits === 0 ? 0 : rate && rate > 0 ? rate * credits : null
  return { consumed_credits: credits, ...(micros !== null && Number.isSafeInteger(micros) ? { actual_cost_micros: micros } : {}) }
}

export async function studioChargeFee(stripe: Stripe, charge: Stripe.Charge) {
  const ref = charge.balance_transaction
  const bt = typeof ref === 'string' ? await stripe.balanceTransactions.retrieve(ref) : ref
  if (!bt || objectId(bt.source) !== charge.id || bt.currency !== 'eur' || bt.amount !== charge.amount ||
    !Number.isSafeInteger(bt.fee) || bt.fee < 0 || bt.net !== bt.amount - bt.fee ||
    bt.fee_details.some(f => f.type === 'application_fee')) return null
  return { stripe_fee_cents: bt.fee, balance_transaction_id: bt.id }
}

export async function reconcileStudioFees(ctx: BillingContext) {
  const { data } = await ctx.admin.from('studio_purchases')
    .select('id,charge_id,payment_intent_id,price_cents').not('paid_at','is',null)
    .not('charge_id','is',null).not('payment_intent_id','is',null).is('stripe_fee_cents',null)
    .like('session_id', ctx.live ? 'cs_live_%' : 'cs_test_%').order('paid_at').order('id').limit(12).throwOnError()
  let recorded = 0, pending = 0
  for (const p of data ?? []) {
    try {
      const charge = await ctx.stripe.charges.retrieve(p.charge_id, { expand:['balance_transaction'] })
      if (charge.id !== p.charge_id || charge.livemode !== Boolean(ctx.live) || !charge.paid || !charge.captured ||
        charge.currency !== 'eur' || charge.amount !== p.price_cents || charge.amount_captured !== p.price_cents ||
        objectId(charge.payment_intent) !== p.payment_intent_id || charge.metadata?.studio_purchase_ref !== p.id ||
        charge.application_fee || charge.transfer || charge.transfer_data) { pending++; continue }
      const fee = await studioChargeFee(ctx.stripe, charge)
      if (!fee) { pending++; continue }
      const { data: saved } = await ctx.admin.from('studio_purchases').update(fee).eq('id',p.id)
        .eq('charge_id',p.charge_id).eq('payment_intent_id',p.payment_intent_id).is('stripe_fee_cents',null)
        .select('id').maybeSingle().throwOnError()
      if (saved) recorded++
    } catch { pending++ }
  }
  return { recorded, pending }
}

export async function reconcileStudioUsage(admin: BillingContext['admin']) {
  if (!process.env.MESHY_API_KEY) return { recorded:0, pending:0 }
  const { data } = await admin.from('studio_operations').select('id,provider_task,credit_unit_cost_micros,consumed_credits')
    .eq('provider','meshy').in('state',['succeeded','failed']).not('provider_task','is',null)
    .or('consumed_credits.is.null,and(actual_cost_micros.is.null,credit_unit_cost_micros.not.is.null)')
    .order('last_checked_at',{ nullsFirst:true }).order('id').limit(6).throwOnError()
  let recorded = 0, pending = 0
  await Promise.all((data ?? []).map(async op => {
    try {
      await admin.from('studio_operations').update({last_checked_at:new Date().toISOString()})
        .eq('id',op.id).eq('provider_task',op.provider_task).throwOnError()
      const task = await meshy.get(op.provider_task)
      if (task.id !== op.provider_task) { pending++; return }
      const usage = studioUsage(task,op.credit_unit_cost_micros)
      if (usage.consumed_credits === undefined || (op.consumed_credits !== null && op.consumed_credits !== usage.consumed_credits)) {
        pending++; return
      }
      let save = admin.from('studio_operations').update(usage).eq('id',op.id).eq('provider_task',op.provider_task)
        .in('state',['succeeded','failed']).is('actual_cost_micros',null)
      save = op.consumed_credits === null ? save.is('consumed_credits',null) : save.eq('consumed_credits',op.consumed_credits)
      const { data: saved } = await save.select('id').maybeSingle().throwOnError()
      if (saved) recorded++
    } catch { pending++ }
  }))
  return { recorded, pending }
}
