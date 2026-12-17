import type Stripe from 'stripe'
import { billing } from '@/lib/stripe'

export function verifiedCharge(charge: Stripe.Charge, expected: { id: string; intent: string; amount: number; fee: number }, live = false) {
  const transaction = charge.balance_transaction
  if (charge.livemode !== live || !charge.paid || charge.id !== expected.id || charge.payment_intent !== expected.intent ||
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
    const { stripe,admin,live } = await billing()
    const { data: shop } = await admin.from('shops').select(live ? 'stripe_connect_account_id:stripe_live_connect_account_id' : 'stripe_connect_account_id').eq('id',shopId)
      .eq('owner_id',ownerId).maybeSingle().throwOnError()
    if (!shop) return null
    const { data: bindings } = await admin.from('billing_checkouts').select('id,amount,fee,charge,intent,account_id')
      .eq('kind','order_payment').eq('state','paid').eq('shop_id',shopId).order('created_at',{ascending:false}).limit(25).throwOnError()
    const account = shop.stripe_connect_account_id
    const history = bindings ?? []
    const turnover = await admin.rpc('confirmed_card_turnover',{p_shop:shopId,p_owner:ownerId}).single().throwOnError()
    const { total, payments } = turnover.data as { total: number; payments:number }
    const disputes = history.length ? await admin.from('billing_objects').select('snapshot')
      .in('ref',history.map(row => row.id)).not('snapshot->>disputed','is',null).throwOnError() : {data:[]}
    const disputeRows = disputes.data ?? []
    const disputed = disputeRows.reduce((n,row) => n + Number(row.snapshot.disputed ?? 0),0)
    const changes = new Map<string,{ currency:string; net:number }>()
    for (const row of disputeRows) {
      for (const change of row.snapshot.balance_changes ?? []) changes.set(change.id,change)
    }
    const disputeBalance = [...changes.values()].every(row => row.currency === 'eur')
      ? [...changes.values()].reduce((n,row) => n + row.net,0) : null
    const source = account ? await stripe.balance.retrieve({}, {stripeAccount:account}).catch(() => null) : null
    const pending = source?.livemode === live ? source.pending.filter(b => b.currency === 'eur').reduce((n,b) => n + b.amount,0) : null
    const amounts = await Promise.all(history.map(async row => {
      // the account stored on the paid checkout, NOT the shop's current link: history stays complete after the Stripe link was ended or changed
      if (!row.account_id || !row.charge || !row.intent) return null
      try {
        const charge = await stripe.charges.retrieve(row.charge,{expand:['balance_transaction']},{stripeAccount:row.account_id})
        return verifiedCharge(charge,{id:row.charge,intent:row.intent,amount:row.amount,fee:row.fee},live)
      } catch { return null }
    }))
    const verified = amounts.every(row => row !== null)
    const details = verified ? amounts.reduce((out,row) => ({
      platform:out.platform + (row?.platform ?? 0), processing:out.processing + (row?.processing ?? 0),
      other:out.other + (row?.other ?? 0), net:out.net + (row?.net ?? 0), refunded:out.refunded + (row?.refunded ?? 0),
    }),{platform:0,processing:0,other:0,net:0,refunded:0}) : null
    return { totals:Number(total), count:Number(payments), shown:history.length, linked:Boolean(account), pending, details, disputed, disputeBalance,
      netWithoutAdjustments:details && !disputed && !details.refunded ? details.net : null }
  } catch { return null }
}
