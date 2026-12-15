import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import Stripe from 'stripe'

const env = {
  STRIPE_MODE: 'live', VERCEL_ENV: 'production',
  NEXT_PUBLIC_SUPABASE_URL: 'https://gyzjiwuaczfjrkztwjzm.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_fixture',
  STRIPE_SECRET_KEY: 'sk_live_oldfixture', STRIPE_WEBHOOK_SECRET: 'whsec_oldfixture',
  PRINTINGBG_LEGACY_STRIPE_ACCOUNT: 'acct_oldfixture', PRINTINGBG_STRIPE_LIVE_ACCOUNT:'acct_newfixture',
  PRINTINGBG_LIVE_WEBHOOK_SECRET: 'whsec_newfixture',
  PRINTINGBG_ENABLE_LIVE_CARD: 'false', PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS: 'false',
  PRINTINGBG_ENABLE_LIVE_CONNECT: 'false', PRINTINGBG_ENABLE_LIVE_CREDITS: 'false',
}

function load(file, imports = {}, settings = env) {
  const input = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(input, { compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, process:{ env:settings }, Buffer, URL, Request, require(id) {
    assert.ok(Object.hasOwn(imports,id), id)
    return imports[id]
  } }, { filename:file })
  return exports
}

const sandboxDb = load('lib/billing/sandbox-db')
const policy = load('lib/billing/policy', { './sandbox-db':sandboxDb })
const settings = load('lib/billing/legacy-settings', { './policy':policy,'./sandbox-db':sandboxDb })
const legacy = load('lib/billing/legacy', { stripe:{ default:Stripe }, '../supabase/admin':{},
  './policy':policy, './legacy-settings':settings })
const legacyWebhook = load('lib/billing/legacy-webhook', {
  './policy':policy, './legacy':legacy, '../stripe':{}, '../email':{}, '../plan-limits':{},
  '../credits':{ TOPUP_PACKAGES:[{ id:'fixture', eur:5, credits:20, bonus:2 }] },
})
const base = 'https://www.3dprintingbg.com'
const payment = { id:'cs_live_fixture',livemode:true,status:'complete',payment_status:'paid', mode:'payment',
  amount_total:500,currency:'eur',success_url:base + '/dashboard/credits?topup=success',
  metadata:{ mode:'credits_topup',user_id:'buyer',package_id:'fixture',credits:'22' } }

test('legacy tolerates disabled pilot but rejects Sandbox keys, same accounts and wrong signatures', () => {
  assert.ok(legacy.productionBilling())
  assert.equal(settings.legacySettings(env).account,'acct_oldfixture')
  for (const patch of [{ STRIPE_MODE:'sandbox' }, { STRIPE_SECRET_KEY:'sk_test_fixture' },
    { PRINTINGBG_LEGACY_STRIPE_ACCOUNT:env.PRINTINGBG_STRIPE_LIVE_ACCOUNT },
    { STRIPE_WEBHOOK_SECRET:env.PRINTINGBG_LIVE_WEBHOOK_SECRET }]) {
    const filtered = { ...env,...patch }
    const raw = JSON.stringify({ livemode:true,type:'checkout.session.completed' })
    const sig = Stripe.webhooks.generateTestHeaderString({ payload:raw,secret:filtered.STRIPE_WEBHOOK_SECRET })
    assert.throws(() => legacy.verifyLegacyEvent(raw,sig,filtered))
  }
  for (const [live, type, account, ok] of [
    [true,'checkout.session.completed',undefined,true],
    [false,'checkout.session.completed',undefined,false],
    [true,'checkout.session.completed','acct_connected',false],
    [true,'account.updated','acct_connected',true],
  ]) {
    const raw = JSON.stringify({ livemode:live,type,account })
    const sig = Stripe.webhooks.generateTestHeaderString({ payload:raw,secret:env.STRIPE_WEBHOOK_SECRET })
    if (ok) assert.equal(legacy.verifyLegacyEvent(raw,sig,env).type,type)
    else assert.throws(() => legacy.verifyLegacyEvent(raw,sig,env))
  }
})

test('old URL is decommissioned in live, delivers legacy only in legacy mode and leaves Sandbox on its handler', () => {
  const expected = { legacy:'legacy', live:'gone', sandbox:'sandbox' }
  for (const mode of Object.keys(expected)) {
    const requests = []
    const route = load('app/api/stripe/webhook/route', {
      '@/lib/billing/legacy-webhook':{ legacyWebhook:() => requests.push('legacy'),
        legacySignatureOnly:() => requests.push('gone') },
      '@/lib/billing/webhook':{ webhook:() => requests.push('sandbox') },
    }, { ...env, STRIPE_MODE:mode })
    route.POST(new Request(base))
    assert.deepEqual(requests,[expected[mode]])
  }
})

test('legacy settlement links paid credits to the proven app session and ignores other merchants and v2', async () => {
  const seen = []
  let reads = 0
  const ctx = { base, stripe:{ checkout:{ sessions:{ retrieve:async () => { reads++; return payment } } },
  }, admin:{
    from:() => ({ select() { return this },eq() { return this },maybeSingle() { return this },throwOnError:async () => ({data:{id:'shop'}}) }),
    rpc(name, data) { seen.push([name,data]); return { throwOnError:async () => ({data:true}) } },
  } }
  const send = object => legacyWebhook.handleLegacyEvent(ctx,{ type:'checkout.session.completed',data:{object} })
  await send({ ...payment,success_url:'https://unrelated.invalid/dashboard/credits' })
  await send({ ...payment,metadata:{ ...payment.metadata,printingbg_ref:'newcheckout' } })
  await send({ ...payment,payment_status:'unpaid' })
  assert.equal(reads,0)
  await send(payment)
  assert.equal(reads,1)
  assert.equal(seen[0][0],'add_credits')
  assert.equal(seen[0][1].p_amount,22)
  assert.equal(seen[0][1].p_session,payment.id)
})

test('new credit top-ups are blocked while Portal stays callable without the new account', async () => {
  const called = []
  const routeDependencies = {
    '@/lib/billing/legacy':legacy,
    '@/lib/billing/legacy-actions':{ legacyTopup: async body => called.push(body.packageId),
      legacyPortal:async () => called.push('portal') },
    '@/lib/stripe':{ billingResponse: f => f(), authenticated: () => assert.fail('new Stripe adapter used') },
    '@/lib/billing/checkout':{}, '@/lib/billing/policy':policy, '@/lib/credits':{}, '@/lib/supabase/admin':{},
    'next/server':{ NextResponse:{ json:(body,init) => ({ body, status:init?.status }) } },
  }
  for (const mode of ['legacy','test','live']) {
    const topup = load('app/api/credits/topup/route',routeDependencies,{ ...env, STRIPE_MODE:mode })
    const res = await topup.POST(new Request(base,{ method:'POST', body:JSON.stringify({ packageId:'fixture' }) }))
    assert.equal(res.status,410)
  }
  const portal = load('app/api/stripe/portal/route',routeDependencies,{ ...env, STRIPE_MODE:'legacy' })
  await portal.POST()
  assert.deepEqual(called,['portal'])
})

test('with Live flags off legacy accounts keep their rail and an in-flight new subscription cannot fall back', async () => {
  let shop = { id:'testshop',stripe_customer_id:'cus_existing',stripe_connect_account_id:'acct_seller' }
  let pending = null
  const actions = load('lib/billing/legacy-actions', {
    './legacy':legacy,'./policy':policy,'../credits':{},'../supabase/server':{},
    '../supabase/admin':{ createAdminClient:() => ({ from(table) {
      return { select() { return this },eq() { return this },in() { return this },limit() { return this },
        maybeSingle() { return this },throwOnError:async () => ({ data:table === 'shops' ? shop : pending }) }
    } }) },
  })
  for (const flow of ['CONNECT','CARD','SUBSCRIPTIONS']) assert.equal(await actions.sellerRail(flow,shop.id),'legacy')
  shop = { id:'testshop' }
  pending = { id:'v2' }
  assert.equal(await actions.sellerRail('SUBSCRIPTIONS',shop.id),'live')
  pending = null
  assert.equal(await actions.sellerRail('SUBSCRIPTIONS',shop.id),'legacy')
})

test('the existing Maistorix Clover platform destination signature remains compatible', () => {
  const raw = JSON.stringify({ type:'checkout.session.completed', livemode:true,
    api_version:'2026-01-28.clover', data:{ object:payment } })
  const signature = Stripe.webhooks.generateTestHeaderString({ payload:raw,secret:env.STRIPE_WEBHOOK_SECRET })
  const event = legacy.verifyLegacyEvent(raw, signature, env)
  assert.equal(event.api_version,'2026-01-28.clover')
  assert.equal(legacyWebhook.legacyCheckoutKind(event.data.object,base),'credits_topup')
  assert.throws(() => legacy.verifyLegacyEvent(raw, signature, {
    ...env, STRIPE_WEBHOOK_SECRET:env.PRINTINGBG_LIVE_WEBHOOK_SECRET,
  }))
})
