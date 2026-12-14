import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const measurementId = 'G-TEST123456'
const sessionId = 'cs_live_testfixture123'
const listingId = '8e987ee2-6f9e-4e8d-a504-cc2cd1780ced'

function loadTypeScript(file, globals, modules = {}) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  runInNewContext(code, { exports, require: name => modules[name] ?? require(name), ...globals }, { filename: file })
  return exports
}

function storage() {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

function browserFixture(measurement = measurementId, verified = 'true', {
  origin = 'https://marketplace.example',
  cookies = `printingbg_ga=1; printingbg_ga_${measurementId.slice(2)}=2; sb-auth-token=3`,
} = {}) {
  const window = new EventTarget()
  window.location = new URL('/', origin)
  const localStorage = storage()
  const sessionStorage = storage()
  const scripts = []
  const cookiesRemoved = []
  const document = {
    referrer: 'https://external.example/profile/email@example.test?token=private',
    title: 'Private title email@example.test',
    createElement: () => ({}),
    head: { appendChild: script => scripts.push(script) },
    get cookie() { return cookies },
    set cookie(value) { cookiesRemoved.push(value) },
  }
  const globals = { window, localStorage, sessionStorage, document, navigator: {}, URLSearchParams, Event,
    process: { env: { NEXT_PUBLIC_GA4_MEASUREMENT_ID: measurement, NEXT_PUBLIC_GA4_STREAM_VERIFIED: verified } } }
  const analytics = loadTypeScript('src/lib/analytics.ts', globals)
  const checkout = loadTypeScript('src/lib/analytics-checkout.ts', globals, { './analytics': analytics })
  const commands = () => Array.from(window.dataLayer ?? [], command => JSON.parse(JSON.stringify(Array.from(command))))
  return { analytics, checkout, localStorage, sessionStorage, window, scripts, cookiesRemoved, commands,
    events: () => commands().filter(([command]) => command === 'event'),
    navigate: path => { window.location = new URL(path, origin); analytics.syncAnalytics() } }
}

test('missing configuration, legacy acknowledgement and explicit refusal never request a tag', () => {
  const disabled = browserFixture('')
  disabled.analytics.saveAnalyticsConsent('granted')
  assert.equal(disabled.scripts.length, 0)
  assert.equal(disabled.analytics.trackAnalytics('login', { method: 'email' }), false)

  const unverified = browserFixture(measurementId, '')
  unverified.analytics.saveAnalyticsConsent('granted')
  assert.equal(unverified.scripts.length, 0)
  assert.equal(unverified.analytics.trackAnalytics('login', { method: 'email' }), false)

  const browser = browserFixture()
  browser.localStorage.setItem('cookie-consent', 'accepted')
  browser.navigate('/')
  assert.equal(browser.analytics.getAnalyticsConsent(), null)
  browser.analytics.saveAnalyticsConsent('denied')
  browser.navigate('/blog')
  assert.equal(browser.analytics.trackAnalytics('login', { method: 'email' }), false)
  assert.equal(browser.scripts.length, 0)
  assert.deepEqual(browser.commands(), [])
})

test('acceptance queues Consent Mode v2 before configuration and sends one sanitized view per navigation', () => {
  const browser = browserFixture()
  browser.navigate('/?q=email%40example.test&session_id=private#secret')
  browser.analytics.saveAnalyticsConsent('granted')
  browser.analytics.syncAnalytics()
  browser.navigate('/?session_id=other&q=email%40example.test&page=1#other')
  browser.navigate('/?q=%2B359123456789')
  browser.navigate('/stores/private-name?redirectTo=%2Fmessages')
  browser.navigate('/messages?shop=private')
  browser.navigate('/requests?tab=mine')
  browser.navigate('/?q=email%40example.test')
  const commands = browser.commands()
  assert.deepEqual(commands.slice(0, 2), [
    ['consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }],
    ['consent', 'update', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }],
  ])
  assert.equal(commands.find(([command]) => command === 'config')[2].send_page_view, false)
  assert.equal(browser.scripts.length, 1)
  assert.equal(browser.scripts[0].referrerPolicy, 'no-referrer')
  assert.deepEqual(browser.events().map(([, event, data]) => [event, data.page_location]), [
    ['page_view', 'https://marketplace.example/'],
    ['page_view', 'https://marketplace.example/'],
    ['page_view', 'https://marketplace.example/stores/detail'],
    ['page_view', 'https://marketplace.example/'],
  ])
  assert.doesNotMatch(JSON.stringify(commands), /email(?:@|%40)example|session_id|private-name|redirectTo|359123456789|secret/)
})

test('withdrawal disables the loaded tag, clears measurement state and prevents replay', () => {
  const browser = browserFixture()
  browser.analytics.saveAnalyticsConsent('granted')
  browser.scripts[0].onload()
  browser.checkout.trackStripeCheckout(sessionId, { checkout_type: 'marketplace', items: [{ item_id: listingId }] })
  browser.analytics.saveAnalyticsConsent('denied')
  assert.equal(browser.window[`ga-disable-${measurementId}`], true)
  assert.deepEqual(browser.commands().at(-1), ['consent', 'update', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  }])
  assert.equal(browser.cookiesRemoved.filter(value => value.startsWith('printingbg_ga')).length >= 2, true)
  assert.equal(browser.cookiesRemoved.some(value => value.startsWith('sb-auth')), false)
  const before = browser.events().length
  browser.navigate('/blog/mock')
  assert.equal(browser.analytics.trackAnalytics('quote_requested', undefined), false)
  assert.equal(browser.events().length, before)
  browser.analytics.saveAnalyticsConsent('granted')
  assert.equal(browser.checkout.hasPendingCheckout(sessionId), false)
  assert.equal(browser.events().length, before + 1)
  assert.equal(browser.scripts.length, 1)
})

test('withdrawal clears default GA cookies on the current host and the www apex', () => {
  const streamCookie = `_ga_${measurementId.slice(2)}`
  const browser = browserFixture(measurementId, 'true', {
    origin: 'https://www.marketplace.example',
    cookies: `_ga=1; ${streamCookie}=2; _ga_OTHERSTREAM=3; sb-auth-token=4`,
  })
  browser.analytics.saveAnalyticsConsent('granted')
  browser.scripts[0].onload()
  browser.analytics.saveAnalyticsConsent('denied')
  for (const name of ['_ga', streamCookie]) {
    const expirations = browser.cookiesRemoved.filter(value => value.startsWith(`${name}=`))
    assert.deepEqual(expirations, [
      `${name}=; Path=/; Max-Age=0; SameSite=Lax`,
      `${name}=; Path=/; Max-Age=0; SameSite=Lax; Domain=www.marketplace.example`,
      `${name}=; Path=/; Max-Age=0; SameSite=Lax; Domain=marketplace.example`,
    ])
  }
  assert.equal(browser.cookiesRemoved.some(value => /^(_ga_OTHERSTREAM|sb-auth-token)=/.test(value)), false)

  const unrelated = browserFixture(measurementId, 'true', { cookies: '_ga=1; _ga_OTHERSTREAM=2' })
  unrelated.analytics.saveAnalyticsConsent('denied')
  assert.deepEqual(unrelated.cookiesRemoved, [])
})

test('withdrawal before gtag.js finishes loading drops queued views and actions', () => {
  const browser = browserFixture()
  browser.analytics.saveAnalyticsConsent('granted')
  browser.analytics.trackAnalytics('quote_requested', undefined)
  browser.analytics.saveAnalyticsConsent('denied')
  assert.deepEqual(browser.events(), [])
  browser.analytics.saveAnalyticsConsent('granted')
  assert.deepEqual(browser.events().map(([, event]) => event), ['page_view'])
})

test('catalog impressions deduplicate within a view and reject free text as an item identifier', () => {
  const browser = browserFixture()
  browser.analytics.saveAnalyticsConsent('granted')
  assert.equal(browser.analytics.listingAnalyticsItem('email@example.test').length, 0)
  const items = browser.analytics.listingAnalyticsItem(listingId, 20)
  browser.analytics.trackAnalytics('view_item', { items }, 'item')
  browser.analytics.trackAnalytics('view_item', { items }, 'item')
  browser.navigate('/category/filament')
  browser.analytics.trackAnalytics('view_item', { items }, 'item')
  assert.equal(browser.events().filter(([, event]) => event === 'view_item').length, 2)
})

test('checkout consumes the same-tab consent marker once and keeps payment identifiers out of gtag', async () => {
  const browser = browserFixture()
  const conversion = { kind: 'order', conversionId: 'opaque-transaction-id', itemId: listingId, quantity: 2, unitPrice: 21, value: 42, currency: 'EUR' }
  browser.analytics.saveAnalyticsConsent('granted')
  await browser.checkout.reportConfirmedCheckout(sessionId, conversion)
  browser.checkout.trackStripeCheckout('cs_test_fixture123456789', { checkout_type: 'marketplace', items: [{ item_id: listingId }] })
  assert.equal(browser.checkout.hasPendingCheckout('cs_test_fixture123456789'), false)
  browser.checkout.trackStripeCheckout(sessionId, { checkout_type: 'marketplace', items: [{ item_id: listingId }] })
  await Promise.all([browser.checkout.reportConfirmedCheckout(sessionId, conversion), browser.checkout.reportConfirmedCheckout(sessionId, conversion)])
  const purchases = browser.events().filter(([, event]) => event === 'purchase')
  assert.equal(purchases.length, 1)
  assert.equal(purchases[0][2].value, 42)
  assert.equal(purchases[0][2].transaction_id, conversion.conversionId)
  assert.doesNotMatch(JSON.stringify(browser.commands()), /cs_live_|cs_test_/)
})

test('server issues analytics data only after validating identity, live payment and the persisted business record', async () => {
  let user = { id: 'buyer' }
  let persisted = null
  let stripeStatus = 'paid'
  let livemode = true
  const query = { select: () => query, eq: () => query, limit: () => query, maybeSingle: async () => ({ data: persisted }) }
  const modules = {
    'next/server': { NextResponse: { json: (body, { status }) => ({ body, status }) } },
    '@/lib/analytics': { analyticsEnabled: true },
    '@/lib/analytics-checkout': { liveCheckoutId: /^cs_live_[A-Za-z0-9]{10,150}$/ },
    '@/lib/supabase/admin': { createAdminClient: () => ({ from: table => table === 'billing_checkouts' ? { select() { return this }, eq() { return this }, maybeSingle: async () => ({ data: {
      id:'ref',user_id:'buyer',account_id:'acct_shop',kind:'order_payment',amount:4200,state:'paid',
    } }) } : query }) },
    '@/lib/supabase/server': { createClient: () => ({ auth: { getUser: () => ({ data: { user } }) } }) },
    '@/lib/billing/legacy-analytics': {},
    '@/lib/stripe': { stripe: { checkout: { sessions: { retrieve: (_,params,opts) => {
      assert.equal(opts.stripeAccount,'acct_shop')
      return {
      id: sessionId, livemode, payment_status: stripeStatus, status: 'complete', mode: 'payment',
      metadata: { printingbg_ref:'ref', phone: 'secret-phone' },
      payment_intent: 'pi_secret', currency: 'eur', amount_total: 4200,
    } } } } } },
  }
  modules['@/lib/stripe'].billing = async () => ({ stripe: modules['@/lib/stripe'].stripe })
  const { POST } = loadTypeScript('src/app/api/analytics/checkout/route.ts', { process: { env: {} } }, modules)
  const request = () => POST(new Request('https://marketplace.example/api/analytics/checkout', { method: 'POST', body: JSON.stringify({ sessionId }) }))
  assert.equal((await request()).status, 202)
  persisted = { listing_id: listingId, quantity: 2, listing_price: 21 }
  stripeStatus = 'unpaid'
  assert.equal((await request()).status, 202)
  stripeStatus = 'paid'
  livemode = false
  assert.equal((await request()).status, 404)
  livemode = true
  user = { id: 'another-buyer' }
  assert.equal((await request()).status, 404)
  user = { id: 'buyer' }
  const { body, status } = await request()
  assert.equal(status, 200)
  assert.equal(body.kind, 'order')
  assert.equal(body.value, 42)
  assert.match(body.conversionId, /^[a-f0-9]{64}$/)
  assert.doesNotMatch(JSON.stringify(body), /cs_live|pi_secret|secret-phone|buyer/)
})

test('credits and subscriptions require records for the exact checkout and authenticated owner', async () => {
  const rows = { shops: [], credit_transactions: [], billing_checkouts: [{
    id:'ref',session_id:sessionId,user_id:'owner',state:'paid',amount:2500,kind:'credits_topup',
  }] }
  let mode = 'payment'
  let subscriptionStatus = 'incomplete'
  const modules = {
    'next/server': { NextResponse: { json: (body, { status }) => ({ body, status }) } },
    '@/lib/analytics': { analyticsEnabled: true },
    '@/lib/analytics-checkout': { liveCheckoutId: /^cs_live_[A-Za-z0-9]{10,150}$/ },
    '@/lib/supabase/admin': { createAdminClient: () => ({ from: table => {
      const filters = []
      const query = {
        select: () => query,
        eq: (field, value) => { filters.push([field, value]); return query },
        maybeSingle: async () => ({ data: rows[table].find(row => filters.every(([key, value]) => row[key] === value)) }),
      }
      return query
    } }) },
    '@/lib/supabase/server': { createClient: () => ({ auth: { getUser: () => ({ data: { user: { id: 'owner' } } }) } }) },
    '@/lib/billing/legacy-analytics': {},
    '@/lib/stripe': { stripe: {
      checkout: { sessions: { retrieve: () => ({
        id: sessionId, livemode: true, payment_status: 'paid', status: 'complete', mode,
        customer: 'cus_expected', subscription: 'sub_expected', currency: 'eur', amount_total: 2500,
        metadata: { printingbg_ref:'ref' },
      }) } },
      subscriptions: { retrieve: () => ({ status: subscriptionStatus }) },
    } },
  }
  modules['@/lib/stripe'].billing = async () => ({ stripe: modules['@/lib/stripe'].stripe })
  const { POST } = loadTypeScript('src/app/api/analytics/checkout/route.ts', { process: { env: {} } }, modules)
  const request = () => POST(new Request('https://marketplace.example/api/analytics/checkout', { method: 'POST', body: JSON.stringify({ sessionId }) }))

  rows.credit_transactions.push({ user_id: 'owner', type: 'topup', stripe_session_id: 'cs_live_previouscheckout' })
  assert.equal((await request()).status, 202)
  rows.credit_transactions.push({ user_id: 'owner', type: 'topup', stripe_session_id: sessionId })
  const credits = await request()
  assert.equal(credits.status, 200)
  assert.equal(credits.body.kind, 'credits')
  assert.equal(credits.body.value, 25)

  mode = 'subscription'
  Object.assign(rows.billing_checkouts[0],{kind:'subscription',plan_id:'pro',payload:{name:'shop'},shop_id:'shop'})
  rows.shops.push({ owner_id: 'other-owner', stripe_live_customer_id: 'cus_expected', stripe_live_subscription_id: 'sub_expected', billing_live_plan_id: 'pro' })
  assert.equal((await request()).status, 202)
  rows.shops.push({ owner_id: 'owner', stripe_live_customer_id: 'cus_expected', stripe_live_subscription_id: 'sub_expected', billing_live_plan_id: 'pro' })
  assert.equal((await request()).status, 404)
  subscriptionStatus = 'active'
  const subscription = await request()
  assert.equal(subscription.status, 200)
  assert.equal(subscription.body.kind, 'subscription')
  assert.equal(subscription.body.shopCreated, true)
  assert.doesNotMatch(JSON.stringify(subscription.body), /cus_expected|sub_expected|cs_live/)
})
