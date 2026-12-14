import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'

const production = 'https://gyzjiwuaczfjrkztwjzm.supabase.co'
const env = { ...parseEnv(readFileSync('.env.local', 'utf8')), ...process.env }
if (env.NEXT_PUBLIC_SUPABASE_URL !== production || !env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error('Production URL or authorized key unavailable')
}
const key = env.SUPABASE_SERVICE_ROLE_KEY
if (!key.startsWith('sb_secret_')) {
  const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url'))
  if (claims.ref !== 'gyzjiwuaczfjrkztwjzm' || claims.role !== 'service_role') {
    throw new Error('Wrong Supabase project or role')
  }
}
const headers = { apikey: key, ...(key.startsWith('sb_secret_') ? {} : { Authorization: 'Bearer ' + key }), Prefer: 'count=exact' }
const rest = production + '/rest/v1/'
const checks = {
  profiles: ['profiles'], shops: ['shops'], activeShops: ['shops', 'is_active=eq.true'],
  listings: ['listings'], activeListings: ['listings', 'is_active=eq.true'], orders: ['orders'], orderItems: ['order_items'],
  cardOrders: ['orders', 'payment_method=eq.card'], orderIntents: ['orders', 'stripe_payment_intent_id=not.is.null'],
  messages: ['messages'], creditTransactions: ['credit_transactions'], purchasedCreditEntries: ['credit_transactions', 'type=eq.topup'],
  services: ['services', '', 'code'], serviceOrders: ['service_orders'],
  legacySellers: ['shops', 'stripe_connect_account_id=not.is.null'],
  legacyCustomers: ['shops', 'stripe_customer_id=not.is.null'],
  legacySubscriptions: ['shops', 'stripe_subscription_id=not.is.null'],
  monthlyLegacyPrices: ['plans', 'stripe_price_id_monthly=not.is.null'],
  yearlyLegacyPrices: ['plans', 'stripe_price_id_yearly=not.is.null'],
  freeShops: ['shops', 'plan_id=eq.free'], proShops: ['shops', 'plan_id=eq.pro'], businessShops: ['shops', 'plan_id=eq.business'],
  billingCheckouts: ['billing_checkouts'], liveMarker: ['billing_live_configuration', '', 'singleton'],
  orderNotifications: ['order_notifications', '', 'order_id'],
}
const counts = await Promise.all(Object.entries(checks).map(async ([name, [table, filter, column = 'id']]) => {
  const response = await fetch(rest + table + '?select=' + column + (filter ? '&' + filter : ''), {
    method: 'HEAD', headers, signal: AbortSignal.timeout(10000), redirect: 'error',
  }).catch(() => null)
  return [name, response?.ok ? Number(response.headers.get('content-range')?.split('/').at(-1) ?? NaN) :
    { status: response?.status ?? 'unreachable' }]
}))
const planCatalog = await fetch(rest + 'plans?select=id,price_monthly,price_yearly,max_listings&order=id', {
  headers, signal: AbortSignal.timeout(10000), redirect: 'error',
}).then(async response => response.ok ? response.json() : { status: response.status }).catch(() => null)
console.log(JSON.stringify({ plans: planCatalog, project: 'gyzjiwuaczfjrkztwjzm', counts: Object.fromEntries(counts) }, null, 2))
