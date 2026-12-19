import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { randomUUID, createHash } from 'node:crypto'
import Stripe from 'stripe'
import ts from 'typescript'

function load(file, modules = {}, env = {}) {
  modules = { '../studio/purchase':{ handleStudioEvent: async () => false }, '@/lib/billing/legacy':{ productionBilling: () => false },
    '@/lib/supabase/admin':{}, ...modules }
  const code = ts.transpileModule(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  runInNewContext(code, { exports, Buffer, AbortSignal, fetch: () => { throw new Error('Unexpected network request') }, process: { env }, require: name => {
    assert.ok(name in modules, name)
    return modules[name]
  } }, { filename: file })
  return exports
}

const sandboxDb = load('lib/billing/sandbox-db',{}, {})
const policy = load('lib/billing/policy', { './sandbox-db':sandboxDb })

test('new sellers use public subscription access, while pilot access remains shop-specific', () => {
  const shop = randomUUID()
  const live = { STRIPE_MODE: 'live', PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS: 'true', PRINTINGBG_LIVE_PILOT_SHOPS: shop }
  assert.equal(policy.subscriptionAccess(live), false)
  assert.equal(policy.subscriptionAccess(live, shop), true)
  assert.equal(policy.subscriptionAccess(live, randomUUID()), false)
  const publicLive = { ...live, PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS: 'true' }
  assert.equal(policy.subscriptionAccess(publicLive), true)
  assert.equal(policy.subscriptionAccess(publicLive, randomUUID()), true)
  assert.equal(policy.subscriptionAccess({ ...publicLive, PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS: 'false' }), false)
  assert.equal(policy.subscriptionAccess({ STRIPE_MODE: 'sandbox' }), true)
  assert.equal(policy.subscriptionAccess({}), false)
})

test('public access requires both capability flags and a valid shop; pilot remains restricted by default', () => {
  const shop = randomUUID()
  for (const capability of ['CONNECT','CARD','SUBSCRIPTIONS','ADS']) {
    const live = { STRIPE_MODE: 'live', ['PRINTINGBG_ENABLE_LIVE_' + capability]: 'true' }
    assert.equal(policy.liveShopAllows(live, capability, shop), false)
    const publicEnv = { ...live, ['PRINTINGBG_ENABLE_PUBLIC_' + capability]: 'true' }
    assert.equal(policy.liveShopAllows(publicEnv, capability, shop), true)
    assert.equal(policy.liveShopAllows({ ...publicEnv, STRIPE_MODE: 'sandbox' }, capability, shop), false)
    assert.equal(policy.liveShopAllows({ ...publicEnv, ['PRINTINGBG_ENABLE_LIVE_' + capability]: 'false' }, capability, shop), false)
    assert.equal(policy.liveShopAllows(publicEnv, capability, 'invalid'), false)
  }
})
const connect = load('lib/billing/connect', { './policy':policy, '../cache-sync':{ syncPublicListings: () => {} } })
const checkout = load('lib/billing/checkout', { './policy':policy })
const catalog = load('lib/plans/catalog')
const prices = load('lib/billing/prices', { './policy':policy, '../plans/catalog':catalog })
const subState = load('lib/billing/subscription-state', { './policy':policy, './prices':prices, '../cache-sync':{ syncPublicListings: () => {} } })
const hooks = load('lib/billing/webhook', {
  './policy':policy, './connect':connect, '../stripe':{}, stripe:{ default: Stripe }, './subscription-state':subState,
  '../cache-sync':{ syncPublicListings: () => {} }, './ledger':{ ledgerAccrue: async () => false, ledgerApply: async () => 0, disputeLedgerKind: () => null, subscriptionDraft: async () => null },
})
const metadata = { printingbg_ref: 'ref' }
const ready = {
  ...connect.accountParams('shop','maker@example.com'), id:'acct_shop', livemode:false, closed:false,
  defaults:{responsibilities:{fees_collector:'stripe',losses_collector:'stripe',requirements_collector:'stripe'}},
  requirements:{ entries:[] },
  configuration:{merchant:{applied:true,capabilities:{card_payments:{status:'active'},
    stripe_balance:{payouts:{status:'active'}}}}},
}
const connectEvents = load('lib/billing/connect-events', { './policy':policy, './connect':connect, '../stripe':{}, stripe:{ default: Stripe } })
const order = { id:'ref',kind:'order_payment',account_id:'acct_shop',amount:250,fee:25,session_id:'cs_test_fixtureorder' }
const intent = { id:'pi', metadata, amount:250, amount_received:250,currency:'eur',application_fee_amount:25,
  latest_charge:'ch',status:'succeeded', livemode:false }
const paid = { id:order.session_id, livemode:false, metadata, mode:'payment', currency:'eur',amount_total:250,
  payment_intent:intent,status:'complete',payment_status:'paid' }

function query(data) {
  const q = { throwOnError: async () => ({data}), single: () => Object.assign(q,{data}) }
  for (const method of ['select','eq','update','maybeSingle','insert','order','limit','not','in']) q[method] = () => q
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
  assert.equal(connect.sellerReadiness(ready).ready,true)
  const params = connect.accountParams('shop','maker@example.com')
  assert.equal(params.dashboard,'full')
  assert.equal(params.defaults.responsibilities.losses_collector,'stripe')
  assert.equal(params.defaults.responsibilities.fees_collector,'stripe')
  for (const patch of [{closed:true},{livemode:true},{dashboard:'express'},{requirements:null},
    {requirements:{entries:[{minimum_deadline:{status:'past_due'},errors:[]}]}},
    {defaults:{responsibilities:{fees_collector:'stripe',losses_collector:'application'}}},
    {configuration:{merchant:{applied:true,capabilities:{card_payments:{status:'active'},
      stripe_balance:{payouts:{status:'restricted'}}}}}}]) {
    assert.equal(connect.sellerReadiness({...ready,...patch}).ready,false)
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
    stripe:{v2:{core:{accounts:{retrieve:async()=>ready}}},checkout:{sessions:{create:async(p,o)=>{
      params=p; options=o
      return {...paid,url:'hosted'}
    }}}}}
  const api = load('app/api/stripe/order-checkout/route', {
    '@/lib/stripe':{authenticated:async()=>context,billingResponse:f=>f()},
    '@/lib/billing/policy':policy,'@/lib/billing/checkout':checkout,'@/lib/billing/connect':connect,
    '@/lib/plans/catalog':load('lib/plans/catalog'),
    '@/lib/foundation/card-eligibility':{loadCardEligibility:async()=>({eligible:true,reasons:[]})},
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
    // 005H: the state comes from the re-read subscription; the right only from a PAID invoice line of a configured plan price
    const env = { STRIPE_MODE:'sandbox', PRINTINGBG_SANDBOX_BUILD_PRICE:'price_build', PRINTINGBG_SANDBOX_PRO_PRICE:'price_pro', PRINTINGBG_SANDBOX_BUSINESS_PRICE:'price_business' }
    const sb = {...b, kind:'subscription', user_id:'u', shop_id:'s', account_id:null, subscription:null}
    const sub = {id:'sub_1',metadata,customer:b.customer,currency:'eur',livemode:false,status:'active',collection_method:'charge_automatically',
      items:{has_more:false,data:[{id:'si_1',quantity:1,price,current_period_start:100,current_period_end:555}]},cancel_at_period_end:true,
      cancel_at:555,canceled_at:null,ended_at:null,pending_update:null,latest_invoice:{id:'in_1',status:'paid'}}
    const invoice = {id:'in_1',livemode:false,status:'paid',customer:b.customer,currency:'eur',total:amount,amount_paid:amount,amount_remaining:0,created:7,
      parent:{subscription_details:{subscription:'sub_1'}},lines:{has_more:false,data:[{amount,currency:'eur',period:{start:100,end:555},pricing:{price_details:{price:id}}}]}}
    const cover = subState.paidCoverage(env, invoice, b.customer, 'sub_1', false)
    assert.deepEqual([cover.plan, cover.until, cover.invoice], [plan, 555, 'in_1'])
    for (const patch of [{status:'open'},{amount_remaining:1},{customer:'other'},{livemode:true},{currency:'usd'},{parent:{subscription_details:{subscription:'sub_x'}}}]) {
      assert.throws(()=>subState.paidCoverage(env,{...invoice,...patch},b.customer,'sub_1',false))
    }
    assert.equal(subState.paidCoverage(env,{...invoice,lines:{has_more:false,data:[{...invoice.lines.data[0],pricing:{price_details:{price:'price_unknown'}}}]}},b.customer,'sub_1',false),null,
      'an invoice for an unknown price pays for no plan')
    const st = subState.subscriptionState(env, sb, sub, cover, null, false, 1)
    assert.deepEqual([st.status, st.price_plan, st.period_end, st.cancel_at_period_end, st.paid.plan], ['active', plan, 555, true, plan])
    for (const patch of [{customer:'wrong'},{livemode:true},{metadata:{printingbg_ref:'other'}},{currency:'usd'},
      {items:{has_more:false,data:[{...sub.items.data[0],quantity:2}]}},{items:{has_more:false,data:[{...sub.items.data[0],price:{...price,unit_amount:1}}]}}]) {
      assert.throws(()=>subState.subscriptionState(env,sb,{...sub,...patch},cover,null,false,1))
    }
    // an unpaid upgrade is only "pending": the item keeps the old price, nothing in the state grants the higher plan
    const pending = subState.subscriptionState(env, sb, {...sub, pending_update:{expires_at:999, subscription_items:[{price:{id:'price_business'}}]}}, cover, null, false, 2)
    assert.deepEqual([pending.price_plan, pending.pending_plan, pending.paid.plan], [plan, 'business', plan])
  })
}

test('unauthorized portal request cannot create a Stripe session even with a supplied customer', async () => {
  const api = load('app/api/stripe/portal/route', {
    '@/lib/billing/policy':policy,
    '@/lib/billing/lifecycle':{ currentSubscription: async () => null, subscriptionsAllowed: () => true },
    '@/lib/stripe':{billingResponse:f=>f(), authenticated:async()=>({
      admin:{from:()=>query(null)},user:{id:'stranger'},
    })},
  })
  await assert.rejects(api.POST({customer:'other'}),e=>e.status===403)
})

test('decline, delayed completion, fee reconciliation, refund and dispute stay account-scoped', async () => {
  const saved = []
  const charge = { id:'ch',payment_intent:'pi',application_fee:null,currency:'eur',amount:250,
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
    disputes:{retrieve:async()=>({id:'dp',livemode:false,charge:'ch',amount:250,status:'lost',currency:'eur',balance_transactions:[]})},
    applicationFees:{retrieve:async()=>({id:'fee',account:'acct_shop',charge:'ch',amount:25,amount_refunded:10,currency:'eur',livemode:false})},
  }}
  const send = (type,object,account='acct_shop') => hooks.handleEvent(ctx,{type,livemode:false,data:{object},account})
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
  charge.application_fee = 'wrong_fee'
  await assert.rejects(send('application_fee.refunded',{id:'fee'},null))
  charge.application_fee = 'fee'
  await send('application_fee.refunded',{id:'fee'},null)
  assert.equal(saved.at(-1).net_fee,15)
  await send('charge.dispute.closed',{id:'dp'})
  assert.equal(saved.at(-1).status,'lost')
})

test('v2 onboarding sends a fixed-version Account Link without configurations', async () => {
  const mock = {rawRequest:async (method,path,data,options) => {
    assert.equal(method,'POST')
    assert.equal(path,'/v2/core/account_links')
    assert.equal(options.apiVersion,'2026-11-18.endive')
    assert.equal(data.account,'acct_shop')
    assert.ok(!('configurations' in data.use_case.account_onboarding))
    return {account:'acct_shop',url:'https://connect.stripe.com/fixture',livemode:false}
  }}
  assert.equal(await connect.createOnboardingLink(mock,'acct_shop','http://localhost:3000'),
    'https://connect.stripe.com/fixture')
})

test('thin event verifies its own secret, refetches Sandbox event and refreshes the matching seller', async () => {
  const stripe = new Stripe('sk_test_fixture')
  const env = {
    PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET:'whsec_' + randomUUID(),
    PRINTINGBG_SANDBOX_WEBHOOK_SECRET:'whsec_' + randomUUID(),
  }
  const fixture = {id:'evt_fixture',object:'v2.core.event',livemode:false,
    type:'v2.core.account[configuration.merchant].capability_status_updated',
    related_object:{id:'acct_shop',type:'v2.core.account',url:'/v2/core/accounts/acct_shop'}}
  const parse = (payload,secret) => {
    const body=JSON.stringify(payload)
    const signed=Stripe.webhooks.generateTestHeaderString({payload:body,secret})
    return connectEvents.verifyConnectEvent(stripe,body,signed,env)
  }
  const event = parse(fixture,env.PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET)
  assert.throws(()=>parse(fixture,env.PRINTINGBG_SANDBOX_WEBHOOK_SECRET))
  assert.throws(()=>parse({...fixture,livemode:true},env.PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET))
  let pulled = fixture, calls = 0
  const ctx = {admin:{from:()=>query({id:'shop'})},stripe:{v2:{core:{
    events:{retrieve:async(id,_,opts)=>{
      assert.equal(id,fixture.id)
      assert.equal(opts.apiVersion,'2026-11-18.endive')
      return pulled
    }},
    accounts:{retrieve:async id=>{assert.equal(id,'acct_shop');calls++;return ready}},
  }}}}
  await connectEvents.handleConnectEvent(ctx,event)
  pulled={...fixture,related_object:{...fixture.related_object,id:'acct_other'}}
  await assert.rejects(connectEvents.handleConnectEvent(ctx,event))
  assert.equal(calls,1)
})

test('hosted Supabase requires the exact test ref, scoped keys and correct marker', async () => {
  const ref = 'abcdefghijklmnopqrst'
  const platform = 'acct_fixture'
  const env = { STRIPE_MODE:'sandbox', PRINTINGBG_SANDBOX_SUPABASE_REF:ref, NEXT_PUBLIC_SUPABASE_URL:'https://'+ref+'.supabase.co',
    PRINTINGBG_STRIPE_SANDBOX_ACCOUNT:platform, NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_fake',
    SUPABASE_SERVICE_ROLE_KEY:'sb_secret_fake' }
  const marker = [{platform,supabase_project_ref:ref}]
  const calls=[]
  const allow = (url, opts) => {
    calls.push(url)
    assert.equal(opts.redirect,'error')
    return Promise.resolve(new Response(JSON.stringify(marker)))
  }
  assert.equal(await sandboxDb.verifyHostedSandbox(env,allow),true)
  assert.equal(calls.length,2)
  const mismatch= async()=>new Response(JSON.stringify([{platform:'acct_other',supabase_project_ref:ref}]))
  assert.equal(await sandboxDb.verifyHostedSandbox(env,mismatch),false)
  for(const patch of [
    {PRINTINGBG_SANDBOX_SUPABASE_REF:''},
    {NEXT_PUBLIC_SUPABASE_URL:'https://'+ref+'.supabase.co.evil.example'},
    {SUPABASE_SERVICE_ROLE_KEY:'sb_publishable_fake'},
    {NEXT_PUBLIC_SUPABASE_URL:'https://'+sandboxDb.PRODUCTION_SUPABASE_REF+'.supabase.co',
      PRINTINGBG_SANDBOX_SUPABASE_REF:sandboxDb.PRODUCTION_SUPABASE_REF},
  ]) {
    assert.equal(await sandboxDb.verifyHostedSandbox({...env,...patch},allow),false)
  }
  assert.equal(calls.length,2)
})

test('paid return needs matching business order and the fulfillment state is separate', () => {
  const view = load('lib/order-display')
  const binding = {state:'paid',intent:'pi_a',amount:2500}
  const order = {payment_method:'card',stripe_payment_intent_id:'pi_a',total_amount:25,status:'new'}
  assert.equal(view.confirmedOrder(binding,order),true)
  assert.equal(view.confirmedOrder(binding,{...order,status:'completed'}),true)
  assert.equal(view.confirmedOrder({...binding,state:'pending'},order),false)
  assert.equal(view.confirmedOrder(binding,null),false)
  assert.equal(view.confirmedOrder(binding,{...order,total_amount:24}),false)
  assert.equal(view.confirmedOrder(binding,{...order,stripe_payment_intent_id:'pi_b'}),false)
  assert.equal(view.paymentLabel('cod'),'Наложен платеж')
  assert.equal(checkout.checkoutParams({kind:'order_payment',payload:{unit:125,quantity:20},fee:250},'ref','http://localhost:3300').success_url,
    'http://localhost:3300/dashboard/my-orders/payment?session_id={CHECKOUT_SESSION_ID}')
})

test('seller fees come from matching Stripe fee detail and balance transaction', () => {
  const finance=load('lib/billing/seller-finance',{'@/lib/stripe':{}})
  const expected={id:'ch_a',intent:'pi_a',amount:2500,fee:250}
  const tx={source:'ch_a',amount:2500,currency:'eur',fee:354,net:2146,fee_details:[
    {type:'application_fee',amount:250,currency:'eur'},{type:'stripe_fee',amount:104,currency:'eur'},
  ]}
  const ch={id:'ch_a',payment_intent:'pi_a',amount:2500,currency:'eur',paid:true,livemode:false,amount_refunded:0,balance_transaction:tx}
  const parsed=finance.verifiedCharge(ch,expected)
  assert.equal(parsed.processing,104)
  assert.equal(parsed.platform,250)
  assert.equal(parsed.net,2146)
  assert.equal(finance.verifiedCharge({...ch,balance_transaction:'txn_pending'},expected),null)
  assert.equal(finance.verifiedCharge({...ch,livemode:true},expected),null)
  assert.equal(finance.verifiedCharge(ch,{...expected,fee:100}),null)
})

test('paid email renders escaped content and exact order links, then retries safely without real transport', async () => {
  const delivery=load('lib/email-delivery',{},{})
  const email=load('lib/email',{'./email-delivery':delivery,'./email-budget':{},'@/lib/marketing-content':load('lib/marketing-content'),'node:crypto':{ createHash }}, { NEXT_PUBLIC_APP_URL:'http://127.0.0.1:3300',STRIPE_MODE:'sandbox' })
  const worker=load('lib/billing/paid-email-outbox',{'@/lib/email':email,'@/lib/email-delivery':delivery},{ STRIPE_MODE:'sandbox' })
  const order='1a4a0ea5-1a19-432f-a29b-019de280df1f'
  const payload={to:'dummy@example.com',orderId:order,buyerName:'<script>',shopName:'A & B',
    listingTitle:'<item>',items:[{title:'<item>',quantity:2,price:1.25}],total:2.5}
  const captured=[]
  const outcomes=[]
  const rpc=(name,data)=>name==='claim_order_emails'?{
    throwOnError:async()=>({data:['buyer','seller'].map(audience=>({order_id:order,audience,lease:'lease',payload}))}),
  }: (outcomes.push(data.p_result),Promise.resolve({data:true}))
  await assert.rejects(worker.drainPaidEmails({rpc}))
  const transport=async(message,key)=>{
    assert.match(message.html,/&lt;item&gt;/)
    assert.ok(message.html.includes('?order='+order))
    assert.ok(message.html.includes('2.50'))
    assert.ok(!message.html.includes('<script>'))
    captured.push(key)
    if(key.endsWith('/buyer')&&captured.length===1) throw Error('simulated outage')
  }
  assert.equal((await worker.drainPaidEmails({rpc},{testTransport:transport})).retry,1)
  assert.equal((await worker.drainPaidEmails({rpc},{testTransport:transport})).testSent,2)
  assert.equal(captured[0],captured[2])
  assert.notEqual(captured[0],captured[1])
  assert.deepEqual(outcomes,['retry','test_sent','test_sent','test_sent'])
})

test('Live requires production, a single verified account, a runtime live key and opt-in per seller', () => {
  const shop = randomUUID()
  const env = {
    STRIPE_MODE: 'live', VERCEL_ENV: 'production',
    NEXT_PUBLIC_APP_URL: 'https://www.3dprintingbg.com',
    NEXT_PUBLIC_SUPABASE_URL: 'https://gyzjiwuaczfjrkztwjzm.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
    PRINTINGBG_STRIPE_LIVE_ACCOUNT: 'acct_new',
    PRINTINGBG_STRIPE_LIVE_KEY: 'rk_live_' + randomUUID().replaceAll('-',''),
    PRINTINGBG_LIVE_PILOT_SHOPS: shop,
  }
  assert.equal(policy.liveSettings(env).platform, 'acct_new')
  const restricted = env.PRINTINGBG_STRIPE_LIVE_KEY
  assert.throws(() => policy.liveSettings({ ...env, PRINTINGBG_STRIPE_LIVE_KEY: 'sk_live_' + randomUUID().replaceAll('-','') }))
  assert.throws(() => policy.liveSettings({ ...env, PRINTINGBG_STRIPE_LIVE_KEY: restricted,
    PRINTINGBG_STRIPE_LIVE_READONLY_KEY: restricted }))
  assert.equal(policy.liveSettings({ ...env, PRINTINGBG_STRIPE_LIVE_KEY: restricted,
    PRINTINGBG_STRIPE_LIVE_READONLY_KEY: 'rk_live_' + randomUUID().replaceAll('-','') }).key, restricted)
  for (const patch of [
    { VERCEL_ENV: 'preview' },
    { NEXT_PUBLIC_APP_URL: 'http://localhost:3000' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://hyhystfcjefqafteuhlo.supabase.co' },
    { PRINTINGBG_STRIPE_LIVE_ACCOUNT: 'acct_1UhCsLPRwYpkvvAO' },
    { PRINTINGBG_STRIPE_SANDBOX_ACCOUNT: 'acct_new' },
    { PRINTINGBG_STRIPE_LIVE_KEY: 'sk_test_fixture' },
    { PRINTINGBG_STRIPE_LIVE_KEY: 'rk_test_fixture' },
    { PRINTINGBG_STRIPE_LIVE_KEY: undefined },
  ]) assert.throws(() => policy.liveSettings({ ...env, ...patch }))
  assert.equal(policy.livePilotAllows(env, 'CARD', shop), false)
  const enabled = { ...env, PRINTINGBG_ENABLE_LIVE_CARD: 'true' }
  assert.equal(policy.livePilotAllows(enabled, 'CARD', shop), true)
  assert.equal(policy.livePilotAllows(enabled, 'CARD', randomUUID()), false)
  assert.equal(policy.livePilotAllows(enabled, 'SUBSCRIPTIONS', shop), false)
  assert.equal(policy.stripeEnv({ ...env, PRINTINGBG_SANDBOX_PORTAL: 'fixture' }, 'PORTAL'), undefined)
  assert.equal(connect.sellerReadiness({ ...ready, livemode:true }, true).ready, true)
})

test('Live snapshot secrets cannot accept Sandbox events or be reused for Connect', () => {
  const platform = 'whsec_' + randomUUID()
  const connectSecret = 'whsec_' + randomUUID()
  const env = { STRIPE_MODE:'live', PRINTINGBG_LIVE_WEBHOOK_SECRET:platform,
    PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET:connectSecret, PRINTINGBG_SANDBOX_WEBHOOK_SECRET:'whsec_fixture' }
  function signed(livemode, secret, api_version = policy.liveSnapshotVersion) {
    const raw = JSON.stringify({ id:'evt_fixture', type:'checkout.session.completed', livemode, api_version })
    return [raw, Stripe.webhooks.generateTestHeaderString({ payload:raw, secret })]
  }
  assert.equal(hooks.verifyEvent(...signed(true,platform),false,env).livemode,true)
  assert.throws(() => hooks.verifyEvent(...signed(false,platform),false,env))
  assert.throws(() => hooks.verifyEvent(...signed(true,platform,'2026-07-29.dahlia'),false,env))
  assert.throws(() => hooks.verifyEvent(...signed(true,connectSecret),false,env))
  assert.throws(() => hooks.verifyEvent(...signed(true,platform),false,
    { ...env, PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET:platform }))
})
