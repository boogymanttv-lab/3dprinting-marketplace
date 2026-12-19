import 'server-only'
import { studioOpenReserve } from './financial-center'
import type { SupabaseClient } from '@supabase/supabase-js'
import { catalogPlan } from '../plans/catalog'
import type { FinancialRow, StudioExpense, SubscriptionCoverage } from './financial-center'

// Fetch every page or fail explicitly. A truncated ledger must never be shown as a total.
async function all<T>(db: SupabaseClient, table: string, columns: string, order: string, account?: string): Promise<T[]> {
  const rows: T[] = []
  for (let offset = 0; offset < 100000; offset += 500) {
    let q = db.from(table).select(columns).order(order).range(offset, offset + 499)
    if (account) q = q.eq('account', account).order('object_id')
    if (table === 'billing_document_lines') q = q.order('line_no')
    const { data } = await q.throwOnError()
    const page = (data ?? []) as unknown as T[]
    rows.push(...page)
    if (page.length < 500) return rows
  }
  throw Error('Financial ledger exceeds the safe read limit')
}
type Purchase = { id:string; owner_id:string; label:string; price_cents:number; reserved_cents:number; state:string; created_at:string; paid_at:string|null; session_id:string|null; charge_id:string|null; payment_intent_id:string|null; refunded_cents:number; stripe_fee_cents:number|null; operation_id:string|null; dispute_status:string|null }
type Operation = { id:string; administrative:boolean; state:string; actual_cost_micros:number|null; reserved_cents:number|null; consumed_credits:number|null; created_at:string }
type Checkout = { id:string; kind:string; user_id:string; shop_id:string|null; account_id:string|null; session_id:string|null; created_at:string; amount:number; charge:string|null; intent:string|null; state:string }
type ObjectRow = { object_id:string; ref:string; created:number; snapshot:{ invoice?:string; plan?:string; created?:number; until?:number; amount?:number } }
type Ad = { id:string; title:string; owner_id:string|null; shop_id:string|null; checkout_id:string|null; amount_cents:number|null; paid_at:string|null; refund_needed:boolean }
type Commission = { charge_id:string; shop_id:string; currency:string; charge_cents:number; commission_cents:number; stripe_fee_refunded_cents:number; unreturned_cents:number; reconcile_needed:boolean; created_at:string }
export type CenterDocument = { id:string; number:string|null; doc_type:string; status:string; gross_cents:number|null; currency:string; created_at:string; studio_purchase_id:string|null; source_ref:string|null }
type Name = { id:string; name?:string; full_name?:string }
async function lookupNames(db: SupabaseClient, table: 'shops'|'profiles', column: 'name'|'full_name', ids: string[]) {
  const result: Name[] = [], unique = [...new Set(ids)]
  for (let i=0; i<unique.length; i+=200) {
    const { data } = await db.from(table).select('id,' + column).in('id',unique.slice(i,i+200)).throwOnError()
    result.push(...(data as unknown as Name[]))
  }
  return result
}

export async function financialCenterData(db: SupabaseClient) {
  if (process.env.STRIPE_MODE !== 'live') throw Error('Live ledger unavailable')
  const { data: config } = await db.from('billing_live_configuration').select('platform').eq('singleton', true).single().throwOnError()
  if (!config?.platform) throw Error('Live platform unavailable')
  const [purchases, operations, checkouts, objects, ads, commissions, subscriptions, docs, lines] = await Promise.all([
    all<Purchase>(db,'studio_purchases','id,owner_id,label,price_cents,reserved_cents,state,created_at,paid_at,session_id,charge_id,payment_intent_id,refunded_cents,stripe_fee_cents,operation_id,dispute_status','id'),
    all<Operation>(db,'studio_operations','id,administrative,state,actual_cost_micros,reserved_cents,consumed_credits,created_at','id'),
    all<Checkout>(db,'billing_checkouts','id,kind,user_id,shop_id,account_id,session_id,created_at,amount,charge,intent,state','id'),
    all<ObjectRow>(db,'billing_objects','object_id,ref,created,snapshot','object_id',config.platform),
    all<Ad>(db,'ad_campaigns','id,title,owner_id,shop_id,checkout_id,amount_cents,paid_at,refund_needed','id'),
    all<Commission>(db,'commission_charges','charge_id,shop_id,currency,charge_cents,commission_cents,stripe_fee_refunded_cents,unreturned_cents,reconcile_needed,created_at','charge_id'),
    all<{status:string}>(db,'billing_subscriptions','checkout_id,status','checkout_id'),
    all<CenterDocument>(db,'billing_documents','id,number,doc_type,status,gross_cents,currency,created_at,studio_purchase_id,source_ref','id'),
    all<{document_id:string;charge_id:string|null}>(db,'billing_document_lines','document_id,charge_id','document_id'),
  ])
  const shopIds = [...checkouts.map(c => c.shop_id), ...ads.map(a => a.shop_id), ...commissions.map(c => c.shop_id)].filter((id): id is string => Boolean(id))
  const userIds = [...purchases.map(p => p.owner_id), ...checkouts.map(c => c.user_id), ...ads.map(a => a.owner_id)].filter((id): id is string => Boolean(id))
  const [shops, profiles] = await Promise.all([
    lookupNames(db,'shops','name',shopIds), lookupNames(db,'profiles','full_name',userIds),
  ])
  const names = new Map([...profiles.map(p => [p.id,p.full_name || 'Клиент'] as const), ...shops.map(s => [s.id,s.name || 'Магазин'] as const)])
  const customer = (id?:string|null) => id ? names.get(id) ?? 'Клиент' : 'Платформата'
  const checkout = new Map(checkouts.map(c => [c.id,c]))
  const ops = new Map(operations.map(o => [o.id,o]))
  const rows: FinancialRow[] = [], coverage: SubscriptionCoverage[] = []
  const linkedOps = new Set(purchases.map(p => p.operation_id).filter(Boolean))
  const documentForSource = new Map(docs.filter(d => d.source_ref && d.doc_type === 'invoice').map(d => [d.source_ref,d.id]))
  const documentForCharge = new Map(lines.filter(l => l.charge_id).map(l => [l.charge_id,l.document_id]))
  const liveCheckout = (b?:Checkout) => Boolean(b?.session_id && /^cs_live_[A-Za-z0-9]+$/.test(b.session_id))
  for (const p of purchases) {
    if (!p.paid_at || !p.session_id || !/^cs_live_[A-Za-z0-9]+$/.test(p.session_id) || !p.charge_id || !p.payment_intent_id || p.price_cents <= 0) continue
    const o = p.operation_id ? ops.get(p.operation_id) : undefined
    rows.push({ key:p.payment_intent_id, aliases:[p.charge_id], kind:'studio', at:p.paid_at, customer:customer(p.owner_id),
      service:'AI Studio · ' + p.label, gross:p.price_cents, refund:p.refunded_cents, stripeFee:p.stripe_fee_cents,
      actualCost:o?.actual_cost_micros == null ? null : o.actual_cost_micros / 10000,
      reserved:studioOpenReserve(o?.state,o?.actual_cost_micros,p.reserved_cents),
      credits:o?.consumed_credits ?? null, gmv:null, status:p.state + (o ? ' / ' + o.state : ''),
      reconcile:p.stripe_fee_cents == null || o?.actual_cost_micros == null || p.state === 'review' ||
        (p.state === 'running' && o?.state === 'succeeded'), stripeRef:p.payment_intent_id,
      documentId:docs.find(d => d.studio_purchase_id === p.id)?.id })
  }
  for (const obj of objects) {
    const b = checkout.get(obj.ref), s = obj.snapshot
    if (b?.kind !== 'subscription' || !liveCheckout(b) || !s?.invoice || !Number.isSafeInteger(s.amount) || Number(s.amount) <= 0 ||
      !Number.isSafeInteger(s.created) || !Number.isSafeInteger(s.until) || !s.plan) continue
    coverage.push({ ref:obj.ref, created:Number(s.created), until:Number(s.until), plan:s.plan })
    rows.push({ key:s.invoice, aliases:[], kind:'subscriptions', at:new Date(Number(s.created)*1000).toISOString(),
      customer:customer(b.shop_id || b.user_id), service:catalogPlan(s.plan)?.name ?? 'Абонамент', gross:Number(s.amount),
      refund:null, stripeFee:null, actualCost:0, reserved:null, credits:null, gmv:null, status:'Платена фактура',
      reconcile:true, stripeRef:s.invoice, documentId:documentForSource.get(s.invoice) })
  }
  for (const a of ads) {
    const b = a.checkout_id ? checkout.get(a.checkout_id) : undefined
    if (!a.paid_at || !a.amount_cents || a.amount_cents <= 0 || !b || !liveCheckout(b) || b.kind !== 'ad_campaign' || b.state !== 'paid') continue
    rows.push({ key:b.intent || b.charge || 'ad:' + a.id, aliases:[b.charge,b.intent].filter((x):x is string => Boolean(x)),
      kind:'ads', at:a.paid_at, customer:customer(a.shop_id || a.owner_id), service:a.title, gross:a.amount_cents,
      refund:null, stripeFee:null, actualCost:0, reserved:null, credits:null, gmv:null, status:b.state,
      reconcile:true, stripeRef:b.charge || b.intent, documentId:documentForSource.get('ad:' + a.id) })
  }
  for (const c of commissions) {
    const b = checkouts.find(b => b.kind === 'order_payment' && b.charge === c.charge_id && b.shop_id === c.shop_id && b.account_id && liveCheckout(b) && b.state === 'paid')
    if (!b || c.currency !== 'eur' || c.commission_cents <= 0) continue
    rows.push({ key:c.charge_id, aliases:[], kind:'marketplace', at:c.created_at, customer:customer(c.shop_id),
      service:'Платформена комисиона', gross:c.commission_cents, refund:c.stripe_fee_refunded_cents,
      stripeFee:null, actualCost:0, reserved:null, credits:null, gmv:c.charge_cents, status:'Начислена комисиона',
      reconcile:c.reconcile_needed || c.unreturned_cents > 0, stripeRef:c.charge_id, connectedAccount:b.account_id ?? undefined,
      documentId:documentForCharge.get(c.charge_id) })
  }
  const expenses: StudioExpense[] = operations.filter(o => !linkedOps.has(o.id) && o.state !== 'reserved')
    .map(o => ({ id:o.id, at:o.created_at, actualCost:o.actual_cost_micros == null ? null : o.actual_cost_micros / 10000,
      reserved:studioOpenReserve(o.state,o.actual_cost_micros,o.reserved_cents), credits:o.consumed_credits, administrative:o.administrative, status:o.state }))
  const pending = [...purchases.filter(p => !p.paid_at && !['expired','refunded','failed'].includes(p.state)).map(p => p.created_at),
    ...checkouts.filter(c => c.state === 'pending' && liveCheckout(c)).map(c => c.created_at)]
  return { rows, expenses, coverage, docs, pending, subscriptionStates:subscriptions }
}
