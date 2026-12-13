import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { randomUUID } from 'node:crypto'
import Stripe from 'stripe'
import ts from 'typescript'

function load(file, modules = {}, env = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(code, { exports, process: { env }, require: name => {
    assert.ok(name in modules, name)
    return modules[name]
  } }, { filename: file })
  return exports
}

const policy = load('lib/billing/policy')
const connect = load('lib/billing/connect', { './policy':policy })
const checkout = load('lib/billing/checkout', { './policy':policy })
const hooks = load('lib/billing/webhook', {
  './policy':policy, './connect':connect, '../stripe':{}, stripe:{ default: Stripe },
})
const metadata = { printingbg_ref: 'ref' }
const ready = {
  ...connect.accountParams('shop'), id:'acct_shop', details_submitted:true, charges_enabled:true, payouts_enabled:true,
  requirements:{ currently_due:[], pending_verification:[], past_due:[], errors:[] },
  capabilities:{ card_payments:'active', transfers:'active' },
}
const order = { id:'ref',kind:'order_payment',account_id:'acct_shop',amount:250,fee:25,session_id:'cs_order' }
const intent = { id:'pi', metadata, amount:250, amount_received:250,currency:'eur',application_fee_amount:25,
  latest_charge:'ch',status:'succeeded', livemode:false }
const paid = { id:order.session_id, livemode:false, metadata, mode:'payment', currency:'eur',amount_total:250,
  payment_intent:intent,status:'complete',payment_status:'paid' }

function query(data) {
  const q = { throwOnError: async () => ({data}), single: () => Object.assign(q,{data}) }
  for (const method of ['select','eq','update','maybeSingle','insert']) q[method] = () => q
  return q
}

test('isolation refuses production, live keys, hosted DB and non-local URL', () => {
  const local = { STRIPE_MODE:'sandbox', PRINTINGBG_STRIPE_SANDBOX_ACCOUNT:'acct_fixture',
    PRINTINGBG_STRIPE_SANDBOX_KEY:'sk_test_' + randomUUID().replaceAll('-',''),
    NEXT_PUBLIC_APP_URL:'http://localhost:3000',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321' }
  assert.equal(policy.sandboxSettings(local).platform,'acct_fixture')
  for (const override of [{ STRIPE_MODE:'live' },{ VERCEL_ENV:'production' },{ PRINTINGBG_STRIPE_SANDBOX_KEY:'sk_live_' },
    { NEXT_PUBLIC_APP_URL:'https://example.invalid' },{ NEXT_PUBLIC_SUPABASE_URL:'http://localhost:3000.example.invalid' }]) {
    assert.throws(() => policy.sandboxSettings({...local,...override}))
  }
})

test('hosted onboarding asks for full Dashboard and rejects unready or platform-liable sellers', () => {
  assert.equal(policy.accountReady(ready),true)
  for (const patch of [{charges_enabled:false},{payouts_enabled:false},{details_submitted:false},
    {requirements:{currently_due:['document']}},{requirements:{pending_verification:['id']}},
    {capabilities:{card_payments:'active'}},{controller:{...ready.controller,losses:{payments:'application'}}}]) {
    assert.ok(!policy.accountReady({...ready,...patch}))
  }
})

test('server price, quantity, fee rounding and direct charge account survive client tampering', async () => {
  for (const qty of [NaN,0,-1,'1',1.5,4,1e15]) assert.throws(() => policy.orderAmounts(1,qty,3,1000))
  assert.throws(() => policy.cents('0.009'))
  assert.equal(policy.orderAmounts('1.25',1,3,1000).fee,13)
  let params, options
  const tables = {
    listings:{id:'listing',shop_id:'shop',price:'1.25',title:'Item',quantity:2,currency:'EUR'},
    shops:{id:'shop',owner_id:'seller',stripe_connect_account_id:'acct_shop'},
    plans:{fee_bps:1000},billing_checkouts:{id:'ref'},
  }
  const context = {user:{id:'buyer'},base:'http://localhost:3000',admin:{from:t=>query(tables[t])},
    stripe:{accounts:{retrieve:async()=>ready},checkout:{sessions:{create:async(p,o)=>{
      params=p; options=o
      return {...paid,url:'hosted'}
    }}}}}
  const api = load('app/api/stripe/order-checkout/route', {
    '@/lib/stripe':{authenticated:async()=>context,billingResponse:f=>f()},
    '@/lib/billing/policy':policy,'@/lib/billing/checkout':checkout,'@/lib/billing/connect':connect,
  })
  const result = await api.POST({json:async()=>({listingId:'listing',attempt:randomUUID(),shopId:'other',price:1,fee:0,
    quantity:2,phone:'private',deliveryType:'in_person'})})
  assert.equal(result.url,'hosted')
  assert.equal(options.stripeAccount,'acct_shop')
  assert.equal(options.idempotencyKey,'checkout-ref')
  assert.equal(params.line_items[0].price_data.unit_amount,125)
  assert.equal(params.payment_intent_data.application_fee_amount,25)
  assert.ok(!('transfer_data' in params.payment_intent_data))
  assert.ok(!JSON.stringify(params).includes('private'))
})

test('Stripe SDK signatures reject changed payload, wrong endpoint, stale timestamp and live events', () => {
  const env = { PRINTINGBG_SANDBOX_WEBHOOK_SECRET:'whsec_'+randomUUID(), PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET:'whsec_'+randomUUID() }
  const raw = JSON.stringify({livemode:false,account:'acct_shop'})
  const sign = (payload,timestamp) => Stripe.webhooks.generateTestHeaderString({
    payload, secret:env.PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET,timestamp,
  })
  assert.equal(hooks.verifyEvent(raw,sign(raw),true,env).account,'acct_shop')
  assert.throws(()=>hooks.verifyEvent(raw+' ',sign(raw),true,env))
  assert.throws(()=>hooks.verifyEvent(raw,sign(raw),false,env))
  assert.throws(()=>hooks.verifyEvent(raw,sign(raw,100),true,env))
  for (const payload of ['{"livemode":true,"account":"acct_shop"}','{"livemode":false}']) {
    assert.throws(()=>hooks.verifyEvent(payload,sign(payload),true,env))
  }
})

test('paid only after confirmed checkout, amount, fee, currency and payment intent', () => {
  assert.equal(hooks.paymentSnapshot(order,paid).action,'pay')
  assert.equal(hooks.paymentSnapshot(order,{...paid,payment_status:'unpaid'}).action,'observe')
  for (const patch of [{currency:'usd'},{amount_total:1},{status:'open'},
    ...[{amount_received:1},{status:'processing'},{application_fee_amount:10},{livemode:true}]
      .map(pi=>({payment_intent:{...intent,...pi}}))]) {
    assert.throws(()=>hooks.paymentSnapshot(order,{...paid,...patch}))
  }
})

for (const [plan,amount] of [['pro',990],['business',2490]]) {
  test(plan + ' monthly price, paid term, failed renewal and cancellation', () => {
    const id = 'price_' + plan
    const price = {id,livemode:false,active:true,currency:'eur',unit_amount:amount,billing_scheme:'per_unit',
      recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}
    assert.ok(policy.priceMatches(price,id,amount))
    for (const patch of [{livemode:true},{unit_amount:1},{active:false},{id:'other'},{currency:'usd'}]) {
      assert.ok(!policy.priceMatches({...price,...patch},id,amount))
    }
    const b = {id:'ref',kind:'subscription',amount,price_id:id,customer:'customer'}
    const params = checkout.checkoutParams(b,'ref','http://localhost:3000')
    assert.equal(params.mode,'subscription')
    assert.equal(params.line_items[0].price,id)
    const sub = {id:'sub',metadata,customer:b.customer,currency:'eur',livemode:false,status:'active',
      items:{data:[{quantity:1,price,current_period_end:555}]},cancel_at_period_end:true,
      latest_invoice:{id:'invoice',customer:b.customer,currency:'eur',total:amount,status:'paid',
        amount_paid:amount,amount_remaining:0,lines:{data:[{period:{end:555},amount}]}}}
    assert.equal(hooks.subscriptionSnapshot(b,sub).until,555)
    assert.equal(hooks.subscriptionSnapshot(b,{...sub,status:'past_due'}).action,'delinquent')
    assert.equal(hooks.subscriptionSnapshot(b,{...sub,status:'canceled'}).action,'cancel')
    assert.throws(()=>hooks.subscriptionSnapshot(b,{...sub,customer:'wrong'}))
  })
}

test('unauthorized portal request cannot create a Stripe session even with a supplied customer', async () => {
  const api = load('app/api/stripe/portal/route', {
    '@/lib/billing/policy':policy,
    '@/lib/stripe':{billingResponse:f=>f(), authenticated:async()=>({
      admin:{from:()=>query(null)},user:{id:'stranger'},
    })},
  })
  await assert.rejects(api.POST({customer:'other'}),e=>e.status===403)
})

test('decline, delayed completion, fee reconciliation, refund and dispute stay account-scoped', async () => {
  const saved = []
  const charge = { id:'ch',payment_intent:'pi',application_fee:'fee',currency:'eur',amount:250,
    amount_refunded:100,paid:true,refunded:false,livemode:false }
  let session = {...paid,payment_status:'unpaid'}
  const ctx = {admin:{from:()=>query(order), rpc:(_,args)=>{
    assert.equal(args.p_account,'acct_shop')
    saved.push(args.p_data)
    return query(null)
  }}, stripe:{
    checkout:{sessions:{retrieve:async(id,_,opts)=>{
      assert.equal(opts.stripeAccount,'acct_shop')
      assert.equal(id,order.session_id)
      return session
    }}},
    paymentIntents:{retrieve:async()=>intent},charges:{retrieve:async()=>charge},
    disputes:{retrieve:async()=>({id:'dp',charge:'ch',amount:250,status:'lost',currency:'eur',balance_transactions:[]})},
    applicationFees:{retrieve:async()=>({id:'fee',account:'acct_shop',charge:'ch',amount:25,amount_refunded:10,currency:'eur'})},
  }}
  const send = (type,object,account='acct_shop') => hooks.handleEvent(ctx,{type,data:{object},account})
  await assert.rejects(send('checkout.session.completed',session,'acct_other'))
  await send('payment_intent.payment_failed',intent)
  await send('checkout.session.completed',session)
  await send('checkout.session.async_payment_failed',session)
  assert.deepEqual(saved.map(s=>s.action), ['observe','observe','failed'])
  session=paid
  await send('checkout.session.async_payment_succeeded',session)
  assert.equal(saved.at(-1).action,'pay')
  await send('charge.refunded',charge)
  assert.equal(saved.at(-1).refunded,100)
  await send('application_fee.refunded',{id:'fee'},null)
  assert.equal(saved.at(-1).net_fee,15)
  await send('charge.dispute.closed',{id:'dp'})
  assert.equal(saved.at(-1).status,'lost')
})
