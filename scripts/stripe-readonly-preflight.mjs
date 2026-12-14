import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'

const env = { ...parseEnv(readFileSync('.env.local', 'utf8')), ...process.env }

async function get(path, key) {
  const response = await fetch('https://api.stripe.com/v1/' + path, {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error', signal: AbortSignal.timeout(10000),
  }).catch(() => null)
  return response?.ok ? { status: 200, data: await response.json() } :
    { status: response?.status ?? 'unreachable', data: null }
}

async function identity(key, expected) {
  if (!key) return { status: 'missing key' }
  const [account, balance] = await Promise.all([get('account', key), get('balance', key)])
  return {
    status: account.status, mode: balance.status === 200 ? (balance.data.livemode ? 'live' : 'test') : 'unknown',
    confirmedAccount: !!expected && account.data?.id === expected,
    balanceStatus: balance.status,
  }
}

const legacy = await identity(env.STRIPE_SECRET_KEY, env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT)
console.log(JSON.stringify({ legacy }))
const live = await identity(env.PRINTINGBG_STRIPE_LIVE_KEY, env.PRINTINGBG_STRIPE_LIVE_ACCOUNT)
console.log(JSON.stringify({ newPlatform: live }))

if (live.mode === 'live' && live.confirmedAccount &&
    env.PRINTINGBG_STRIPE_LIVE_ACCOUNT !== env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT &&
    env.PRINTINGBG_STRIPE_LIVE_ACCOUNT !== 'acct_1UhCsLPRwYpkvvAO') {
  for (const [plan, correctAmount] of [['Pro', 990], ['Business', 2490]]) {
    const name = '3DPrintingBG ' + plan
    const criteria = new URLSearchParams({ query: "name:'" + name + "' AND active:'true'", limit: '100' })
    const products = await get('products/search?' + criteria, env.PRINTINGBG_STRIPE_LIVE_KEY)
    if (!products.data) { console.log(JSON.stringify({ plan, status: products.status })); continue }
    const exact = products.data.data.filter(product => product.livemode && product.name === name)
    const priceSets = await Promise.all(exact.map(product => get('prices?' + new URLSearchParams({
      product: product.id, active: 'true', limit: '100',
    }), env.PRINTINGBG_STRIPE_LIVE_KEY)))
    const complete = !products.data.has_more && priceSets.every(page => page.data && !page.data.has_more)
    const prices = priceSets.flatMap(page => page.data?.data ?? [])
    const matches = prices.filter(p => p.livemode && p.active && p.currency === 'eur' &&
      p.unit_amount === correctAmount && p.billing_scheme === 'per_unit' && !p.transform_quantity &&
      p.recurring?.interval === 'month' && p.recurring.interval_count === 1 && p.recurring.usage_type === 'licensed')
    console.log(JSON.stringify({ plan, products: exact.length, activePrices: prices.length, matchingPrices: matches.length, complete }))
  }
}
