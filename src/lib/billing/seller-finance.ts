import type Stripe from 'stripe'
import { sandbox } from '@/lib/stripe'

export function verifiedCharge(charge: Stripe.Charge, expected: { id: string; intent: string; amount: number; fee: number }) {
  const transaction = charge.balance_transaction
  if (charge.livemode !== false || !charge.paid || charge.id !== expected.id || charge.payment_intent !== expected.intent ||
    charge.amount !== expected.amount || charge.currency !== 'eur' || !transaction || typeof transaction === 'string' ||
    transaction.source !== charge.id || transaction.amount !== expected.amount || transaction.currency !== 'eur' ||
    transaction.amount - transaction.fee !== transaction.net || transaction.fee_details.some(f => f.currency !== 'eur')) return null
  const platform = transaction.fee_details.filter(f => f.type === 'application_fee').reduce((n,f) => n + f.amount,0)
  const processing = transaction.fee_details.filter(f => f.type === 'stripe_fee').reduce((n,f) => n + f.amount,0)
  if (platform !== expected.fee || transaction.fee_details.reduce((n,f) => n + f.amount,0) !== transaction.fee) return null
  return { platform, processing, other: transaction.fee - platform - processing,
    net: transaction.net, refunded: charge.amount_refunded }
}

export async function sellerFinance(shopId: string, ownerId: string) {
  try {
    const { stripe,admin } = await sandbox()
    const { data: shop } = await admin.from('shops').select('stripe_connect_account_id').eq('id',shopId)
      .eq('owner_id',ownerId).maybeSingle().throwOnError()
    if (!shop) return null
    const { data: bindings,count } = await admin.from('billing_checkouts').select('amount,fee,charge,intent,account_id',{count:'exact'})
      .eq('kind','order_payment').eq('state','paid').eq('shop_id',shopId).order('created_at',{ascending:false}).limit(25).throwOnError()
    const account = shop.stripe_connect_account_id
    const history = bindings ?? []
    const totals = history.reduce((n,row) => n + row.amount,0)
    const source = account ? await stripe.balance.retrieve({}, {stripeAccount:account}).catch(() => null) : null
    const pending = source?.livemode === false ? source.pending.filter(b => b.currency === 'eur').reduce((n,b) => n + b.amount,0) : null
    const amounts = await Promise.all(history.map(async row => {
      if (!account || row.account_id !== account || !row.charge || !row.intent) return null
      try {
        const charge = await stripe.charges.retrieve(row.charge,{expand:['balance_transaction']},{stripeAccount:account})
        return verifiedCharge(charge,{id:row.charge,intent:row.intent,amount:row.amount,fee:row.fee})
      } catch { return null }
    }))
    const verified = amounts.every(row => row !== null)
    const details = verified ? amounts.reduce((out,row) => ({
      platform:out.platform + (row?.platform ?? 0), processing:out.processing + (row?.processing ?? 0),
      other:out.other + (row?.other ?? 0), net:out.net + (row?.net ?? 0), refunded:out.refunded + (row?.refunded ?? 0),
    }),{platform:0,processing:0,other:0,net:0,refunded:0}) : null
    return { totals, count:count ?? history.length, shown:history.length, pending, details }
  } catch { return null }
}
