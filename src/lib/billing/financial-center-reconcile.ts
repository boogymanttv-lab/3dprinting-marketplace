import 'server-only'
import type Stripe from 'stripe'
import { billing } from '../stripe'
import { uniqueRows, type FinancialRow, type periodRange } from './financial-center'

// Explicit, read-only Stripe refresh. Never creates refunds, payments or documents.
export async function reconcileCenter(rows: FinancialRow[], range: ReturnType<typeof periodRange>, offset = 0) {
  const candidates = uniqueRows(rows).filter(r => {
    const at = Date.parse(r.at)
    return at >= range.from && at < range.to && r.stripeRef
  }).sort((a,b) => b.at.localeCompare(a.at))
  const updated = new Map<string, FinancialRow>()
  if (!candidates.length) return { rows, checked:0, failed:0, remaining:0 }
  const ctx = await billing()
  if (!ctx.live) throw Error('Live Stripe unavailable')
  let failed = 0
  const batch = candidates.slice(offset,offset+20)
  async function chargeFor(r: FinancialRow): Promise<Stripe.Charge | null> {
    const id = r.stripeRef!
    if (/^in_[A-Za-z0-9]+$/.test(id)) {
      const invoice = await ctx.stripe.invoices.retrieve(id)
      if (!invoice.livemode || invoice.currency !== 'eur' || invoice.status !== 'paid' || invoice.amount_paid !== r.gross) return null
      const payments = await ctx.stripe.invoicePayments.list({ invoice:id, limit:100 })
      const paid = payments.data.filter(p => p.status === 'paid' && p.livemode)
      if (payments.has_more || paid.length !== 1) return null
      const payment = paid[0].payment
      if (payment.payment_intent) {
        const pi = await ctx.stripe.paymentIntents.retrieve(typeof payment.payment_intent === 'string' ? payment.payment_intent : payment.payment_intent.id,
          { expand:['latest_charge.balance_transaction'] })
        if (!pi.livemode || pi.status !== 'succeeded' || pi.currency !== 'eur' || pi.amount_received !== r.gross || !pi.latest_charge || typeof pi.latest_charge === 'string') return null
        return pi.latest_charge
      }
      if (payment.charge) return ctx.stripe.charges.retrieve(typeof payment.charge === 'string' ? payment.charge : payment.charge.id, { expand:['balance_transaction'] })
      return null
    }
    if (/^pi_[A-Za-z0-9]+$/.test(id)) {
      const pi = await ctx.stripe.paymentIntents.retrieve(id, { expand:['latest_charge.balance_transaction'] })
      if (!pi.livemode || pi.status !== 'succeeded' || pi.currency !== 'eur' || pi.amount_received !== r.gross || !pi.latest_charge || typeof pi.latest_charge === 'string') return null
      return pi.latest_charge
    }
    if (/^ch_[A-Za-z0-9]+$/.test(id)) return ctx.stripe.charges.retrieve(id, { expand:['balance_transaction'] })
    return null
  }
  for (let i=0; i<batch.length; i+=4) await Promise.all(batch.slice(i,i+4).map(async r => {
    try {
      if (r.kind === 'marketplace') {
        if (!r.connectedAccount || !/^acct_[A-Za-z0-9]+$/.test(r.connectedAccount) || !r.stripeRef) throw Error('Unconfirmed')
        const account = await ctx.stripe.accounts.retrieve(r.connectedAccount)
        const charge = await ctx.stripe.charges.retrieve(r.stripeRef, {}, { stripeAccount:r.connectedAccount })
        const feeId = typeof charge.application_fee === 'string' ? charge.application_fee : charge.application_fee?.id
        if (!charge.livemode || !charge.paid || charge.currency !== 'eur' || charge.amount !== r.gmv || !feeId) throw Error('Unconfirmed')
        const fee = await ctx.stripe.applicationFees.retrieve(feeId, { expand:['balance_transaction'] })
        const bt = fee.balance_transaction
        if (!fee.livemode || fee.currency !== 'eur' || fee.amount !== r.gross || fee.account !== r.connectedAccount ||
          !bt || typeof bt === 'string' || bt.currency !== 'eur' || account.controller?.fees?.payer !== 'account') throw Error('Unconfirmed')
        updated.set(r.key, { ...r, refund:fee.amount_refunded, stripeFee:bt.fee })
        return
      }
      const ch = await chargeFor(r), bt = ch?.balance_transaction
      if (!ch?.livemode || !ch.paid || ch.currency !== 'eur' || ch.amount !== r.gross || !bt || typeof bt === 'string' || bt.currency !== 'eur' ||
        ch.application_fee || ch.transfer || !bt.fee_details.every(f => f.type === 'stripe_fee')) throw Error('Unconfirmed')
      updated.set(r.key, { ...r, refund:ch.amount_refunded, stripeFee:bt.fee,
        reconcile:r.kind === 'studio' && (r.actualCost == null || r.status.startsWith('running')) })
    } catch { failed++ }
  }))
  return { rows:rows.map(r => updated.get(r.key) ?? r), checked:updated.size, failed, remaining:Math.max(0,candidates.length-offset-batch.length) }
}
