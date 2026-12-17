import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import vm from 'node:vm'

// 005J: paid advertising. Pure helpers come from the real source; guards are checked on the real route sources and the migration.
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const js = ts.transpileModule(read('src/lib/ads.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
const mod = { exports: {} }
vm.runInNewContext(js, { module: mod, exports: mod.exports, URL, Map, Date, String, Uint8Array, Intl, Number, Math, Object })
const { adWindow, validateSellerCampaign, adErrorResponse, adTotalCents, placementBuyable, adsEnabled, ctr, visitorKey, AD_SELLER_ACTIONS, AD_CAMPAIGN_STATUSES } = mod.exports
const sql = read('supabase/production/005l-01-advertising-system.sql')

test('window: whole UTC days, from tomorrow, exact end', () => {
  const now = new Date('2026-12-17T10:00:00Z')
  assert.equal(JSON.stringify(adWindow('2026-12-18', 7, now)), JSON.stringify({ starts_at: '2026-12-18T00:00:00.000Z', ends_at: '2026-12-25T00:00:00.000Z' }))
  for (const [d, n] of [['2026-12-17', 7], ['2026-12-16', 7], ['2026-02-30', 7], ['18.12.2026', 7], ['2026-12-18', 0], ['2026-12-18', 1.5], ['2026-12-18', 366], [null, 7]]) assert.equal(adWindow(d, n, now), null, `${d}/${n}`)
})

test('seller input: kind-specific rules, https-only banner link', () => {
  const ok = { kind: 'banner', slot: 'home_left', start: '2099-01-01', days: 7, title: 'Моят банер', target_url: 'https://example.com/x' }
  assert.equal(validateSellerCampaign(ok).value.target_url, 'https://example.com/x')
  assert.ok(validateSellerCampaign({ ...ok, target_url: 'http://example.com' }).error)
  assert.ok(validateSellerCampaign({ ...ok, target_url: 'javascript:alert(1)' }).error)
  assert.ok(validateSellerCampaign({ ...ok, title: 'ab' }).error)
  assert.ok(validateSellerCampaign({ ...ok, kind: 'listing' }).error, 'listing needs a listing id')
  assert.equal(validateSellerCampaign({ kind: 'shop', slot: 'home_shops', start: '2099-01-01', days: 3 }).value.title, 'Промотиран магазин')
  assert.ok(validateSellerCampaign({ ...ok, kind: 'x' }).error)
  assert.ok(validateSellerCampaign({ ...ok, slot: "a'; drop" }).error)
})

test('price math is integer cents; a placement is buyable only with an enabled, published price', () => {
  assert.equal(adTotalCents(7, 250), 1750)
  assert.equal(placementBuyable({ enabled: true, price_published: true, price_per_day_cents: 250 }), true)
  for (const p of [{ enabled: false, price_published: true, price_per_day_cents: 250 }, { enabled: true, price_published: false, price_per_day_cents: 250 }, { enabled: true, price_published: true, price_per_day_cents: null }, { enabled: true, price_published: true, price_per_day_cents: 0 }]) assert.equal(placementBuyable(p), false)
})

test('database error codes become clear statuses; unknown errors never leak', () => {
  assert.equal(adErrorResponse('no_capacity').status, 409)
  assert.equal(adErrorResponse('sales_disabled').status, 409)
  assert.equal(adErrorResponse('prices_not_published').status, 409)
  const unknown = adErrorResponse('relation "secret_table" does not exist')
  assert.equal(unknown.status, 500); assert.ok(!unknown.error.includes('secret'))
})

test('feature flag and CTR', () => {
  assert.equal(adsEnabled({}), false); assert.equal(adsEnabled({ PRINTINGBG_ADS: 'true' }), false); assert.equal(adsEnabled({ PRINTINGBG_ADS: 'on' }), true)
  assert.equal(ctr(0, 0), 0); assert.equal(ctr(200, 5), 2.5)
})

test('visitor key: stable per day, differs per day/ip/ua, 32 hex, no raw ip inside', () => {
  const k = (...a) => visitorKey(createHmac, 'secret-secret-secret', ...a)
  assert.match(k('1.2.3.4', 'UA', '2026-12-17'), /^[0-9a-f]{32}$/)
  assert.equal(k('1.2.3.4', 'UA', '2026-12-17'), k('1.2.3.4', 'UA', '2026-12-17'))
  assert.notEqual(k('1.2.3.4', 'UA', '2026-12-17'), k('1.2.3.4', 'UA', '2026-12-18'))
  assert.notEqual(k('1.2.3.4', 'UA', '2026-12-17'), k('1.2.3.5', 'UA', '2026-12-17'))
})

test('the seller can never pay, approve or activate through his own actions', () => {
  assert.equal(JSON.stringify([...new Set(Object.values(AD_SELLER_ACTIONS).flat())].sort()), JSON.stringify(['cancel', 'pay', 'submit']))
  assert.equal(JSON.stringify(AD_SELLER_ACTIONS.pending_review), '["cancel"]')
  for (const s of ['scheduled', 'active', 'paused', 'ended', 'canceled']) assert.equal(AD_SELLER_ACTIONS[s].length, 0)
  assert.ok(AD_CAMPAIGN_STATUSES.includes('approved') && AD_SELLER_ACTIONS.approved.includes('pay'))
})

test('migration: owner-approved tariffs are seeded UNPUBLISHED, sales start disabled, no free activation, only service_role runs the functions', () => {
  const seeds = sql.slice(sql.indexOf("insert into public.ad_placements"), sql.indexOf('on conflict (key)', sql.indexOf("insert into public.ad_placements")))
  for (const [k, cents] of [['catalog_listings', 29], ['home_listings', 49], ['stores_shops', 39], ['home_shops', 69], ['catalog_banner', 99], ['home_left', 149], ['home_right', 149]]) assert.match(seeds, new RegExp(`\\('${k}'[^\\n]*, ${cents}, 7, 30\\)`), k)
  assert.ok(!/price_published\s*,|price_published\)\s*values/.test(seeds), 'the seed must not set price_published')
  assert.match(sql, /sales_enabled boolean not null default false/)
  assert.match(sql, /price_published boolean not null default false/)
  assert.match(sql, /ad_campaigns_owner_paid/)
  assert.match(sql, /paid_at is not null and checkout_id is not null/)
  assert.match(sql, /ad_campaign_mark_paid\(uuid, text, text, timestamptz\)[^;]*from public, anon, authenticated/)
  assert.ok(!/grant execute on function public\.ad_campaign[^;]*to (anon|authenticated)/.test(sql))
  assert.match(sql, /printingbg\.allow_production/)
})

function files(dir, out = []) { for (const n of readdirSync(dir)) { const p = join(dir, n); statSync(p).isDirectory() ? files(p, out) : out.push(p) } return out }
const root = new URL('../src/app/api/seller/ads', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

test('every seller ad route is closed (404) while PRINTINGBG_ADS is off and resolves the session before touching data', () => {
  const routes = files(root).filter(f => f.endsWith('route.ts'))
  assert.equal(routes.length, 4)
  for (const f of routes) {
    const s = readFileSync(f, 'utf8')
    assert.match(s, /sellerContext\(\)|adsEnabled\(\)/, f)
    assert.ok(!/amount_cents\s*:\s*(body|form|Number\()/.test(s), 'the amount must never come from the request')
  }
  const gate = read('src/lib/ads-server.ts')
  assert.ok(gate.indexOf('adsEnabled()') < gate.indexOf('auth.getUser()'))
})

test('checkout: amount from the database snapshot, live mode behind its own pilot switch, short session', () => {
  const route = read('src/app/api/seller/ads/[id]/checkout/route.ts')
  assert.match(route, /ad_campaign_checkout_prepare/)
  assert.match(route, /amount: row\.amount_cents/)
  assert.match(route, /livePilotAllows\(process\.env, 'ADS'/)
  assert.match(route, /check\(adsEnabled\(\), 404\)/)
  assert.match(read('src/lib/billing/checkout.ts'), /expires_at: Math\.floor\(Date\.now\(\) \/ 1000\) \+ 31 \* 60/)
  assert.match(read('src/lib/billing/policy.ts'), /'ADS'/)
  assert.match(sql, /45 minutes/)
})

test('statistics protection: hashed daily visitor, owner views not counted, v2 function, payload cap', () => {
  const ev = read('src/app/api/ads/event/route.ts')
  for (const re of [/record_ad_event_v2/, /owner_id === user\.id/, /content-length/, /createHmac/, /perCampaign/]) assert.match(ev, re)
  assert.ok(!/headers\.get\('x-forwarded-for'\)[^\n]*insert/.test(ev))
  assert.match(sql, /unique|primary key \(campaign_id, day, visitor, kind\)|on conflict do nothing/i)
})

test('admin: prices and sales switch are super-admin only; moderation needs operator; the old editor touches only platform ads', () => {
  const pl = read('src/app/api/admin/ads/placements/route.ts'), rv = read('src/app/api/admin/ads/review/route.ts'), old = read('src/app/api/admin/ads/[id]/route.ts')
  assert.match(pl, /role !== 'super_admin'/); assert.match(rv, /hasMinRole\(role, 'operator'\)/); assert.match(old, /\.is\('owner_id', null\)/)
  assert.match(pl, /price_per_day_cents/)
  assert.ok(!/sales_enabled:\s*true/.test(pl))
})

test('cron: closed unless enabled, bookkeeping only; hourly entry exists', () => {
  assert.match(read('src/app/api/cron/ads/route.ts'), /cronGate\(request, \{ enabled: adsEnabled\(\) \}\)/)
  assert.match(read('vercel.json'), /\/api\/cron\/ads/)
})

test('public surfaces: every promoted item is labelled "Реклама" and nothing renders without a live campaign', () => {
  assert.match(read('src/components/ads/Sponsored.tsx'), />Реклама</)
  assert.match(read('src/components/ads/AdSlot.tsx'), />Реклама</)
  const pub = read('src/lib/ads-public.ts')
  assert.match(pub, /in\('status', \['active', 'scheduled'\]\)/); assert.match(pub, /lte\('starts_at'/); assert.match(pub, /gt\('ends_at'/)
  assert.match(read('src/components/ads/Promoted.tsx'), /if \(!items\.length\) return null/)
})

test('financial documents: a paid campaign becomes one idempotent DRAFT in the existing register; no tax regime is decided', () => {
  assert.match(sql, /create or replace function public\.billing_ad_draft/)
  assert.match(sql, /source_ref[^;]*'ad:' \|\| c\.id::text/)
  assert.match(sql, /perform public\.billing_ad_draft\(c\.id\)/)
  const fn = sql.slice(sql.indexOf('function public.billing_ad_draft'), sql.indexOf('function public.ad_campaign_mark_paid'))
  assert.ok(!/tax_regime|vat_cents|issued/.test(fn.replace(/status in \([^)]*\)/, '')), 'the draft must not choose a regime, VAT or issue anything')
  assert.match(sql, /if d\.source_ref ~ ''\^in_'' and coalesce\(/)
  assert.match(read('supabase/production/005l-01-rollback.sql'), /drop function if exists public\.billing_ad_draft/)
})
