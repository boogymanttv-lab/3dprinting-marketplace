// 005J Phase 6 / U6: read-only readiness and no-data-loss check for the Connect/seller-status migration (005j-07).
//   node scripts/connect-migration-check.mjs snapshot <file>     writes counts and content fingerprints of the tables the migration must NOT change
//   node scripts/connect-migration-check.mjs compare <file>      after the migration: identical fingerprints or it exits 1
//   node scripts/connect-migration-check.mjs report              how many shops are connected, typed, mirrored, and what the card rule WOULD block if switched on
// Sandbox only by default (the database must have the billing_sandbox marker). It only SELECTs.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const require = createRequire(process.env.PG_FROM ?? R)
const { Client } = require('pg')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('Refusing: Production')
const c = new Client({ connectionString: env.PRINTINGBG_SANDBOX_DATABASE_URL, ssl: { rejectUnauthorized: false } })
await c.connect()
if (!(await c.query("select to_regclass('public.billing_sandbox') t")).rows[0].t) throw new Error('Not the Sandbox database')
const q = async s => (await c.query(s)).rows
const [cmd, file] = process.argv.slice(2)
const FP = {
  shops: "select id, owner_id, name, slug, plan_id, stripe_connect_account_id, stripe_connect_onboarded, stripe_connect_charges_enabled, stripe_connect_payouts_enabled, is_active from shops order by id",
  listings: 'select id, shop_id, title, price, is_active from listings order by id',
  orders: 'select id, buyer_id, shop_id, total_amount, status from orders order by id',
  seller_types: "select shop_id, seller_type, verification_status, declared_trader, declared_at from seller_profiles order by shop_id",
}
async function snapshot() {
  const out = {}
  for (const [k, sql] of Object.entries(FP)) { const rows = await q(sql); out[k] = { count: rows.length, sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex') } }
  return out
}
if (cmd === 'snapshot') { writeFileSync(file, JSON.stringify(await snapshot(), null, 2)); console.log('snapshot written', JSON.stringify(await snapshot())) }
else if (cmd === 'compare') {
  const before = JSON.parse(readFileSync(file, 'utf8')), now = await snapshot(); let bad = 0
  for (const k of Object.keys(before)) { const same = before[k].count === now[k].count && before[k].sha256 === now[k].sha256; if (!same) bad++; console.log(same ? 'SAME ' : 'DIFF ', k, before[k].count, '->', now[k].count) }
  await c.end(); process.exit(bad ? 1 : 0)
} else if (cmd === 'report') {
  console.log(JSON.stringify({
    shops: (await q('select count(*)::int n from shops'))[0].n,
    without_profile: (await q('select count(*)::int n from shops s left join seller_profiles p on p.shop_id = s.id where p.shop_id is null'))[0].n,
    connected: (await q('select count(*)::int n from shops where stripe_connect_account_id is not null'))[0].n,
    types: await q("select seller_type, verification_status, count(*)::int n from seller_profiles group by 1, 2 order by 1, 2"),
    mirror: await q("select stripe_state, count(*)::int n from seller_profiles group by 1 order by 1"),
    type_review: (await q('select count(*)::int n from seller_profiles where stripe_type_review'))[0].n,
    card_ready_now: (await q('select count(*)::int n from shops where stripe_connect_charges_enabled'))[0].n,
    card_ready_if_rule_on: (await q("select count(*)::int n from shops s join seller_profiles p on p.shop_id = s.id where s.stripe_connect_charges_enabled and p.seller_type <> 'unset' and p.verification_status = 'confirmed' and p.stripe_state = 'enabled' and not p.stripe_type_review"))[0].n,
  }, null, 1))
} else throw new Error('usage: snapshot <file> | compare <file> | report')
await c.end()
