// 005J D38: rehearsal of 005i-02 + 005j-00..08 and their rollbacks on an ISOLATED schema-only copy of the Production schema
// (database d38_copy on the Sandbox cluster, restored from the verified Production backup WITHOUT data; no Production row ever leaves the machine).
// Usage: PG_FROM=<dir with node_modules/pg> node scripts/production-d38-copy-rehearsal.mjs <stage>
//   stage: baseline | 005i-02 | expand | contract | contract-rollback | rollback | forward | 005i-02-rollback | state
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(process.env.PG_FROM ?? import.meta.url); const { Client } = require('pg')
const R = new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') + '/'
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('prod')
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL.replace(/\/postgres(\?.*)?$/, '/d38_copy')
const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
if ((await c.query('select current_database() d')).rows[0].d !== 'd38_copy') throw new Error('wrong database')
const SQL = f => readFileSync(R + 'supabase/production/' + f + '.sql', 'utf8')
const EXPAND = ['005j-00-foundation', '005j-01-public-access', '005j-02-owner-id-protection', '005j-03-commission-ledger', '005j-04-invoicing-flow', '005j-05-phase4', '005j-06-privacy', '005j-07-connect']
async function run(files) { for (const f of files) { try { await c.query(SQL(f)); console.log('applied', f) } catch (e) { console.log('FAILED', f, String(e.message).slice(0, 160)); process.exitCode = 1; return false } } return true }

async function oldWrites(label) {
  const S = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
  await c.query(`insert into public.plans (id, name) values ('free','Free') on conflict do nothing`).catch(e => console.log('plans seed:', String(e.message).slice(0, 100)))
  await c.query(`insert into auth.users (id, email, instance_id, aud, role) values ('${S}','d38-seller@example.invalid','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),('${B}','d38-buyer@example.invalid','00000000-0000-0000-0000-000000000000','authenticated','authenticated') on conflict do nothing`)
  await c.query(`insert into public.profiles (id,email) values ('${S}','d38-seller@example.invalid'),('${B}','d38-buyer@example.invalid') on conflict do nothing`)
  const as = async (sub, role, name, sql) => {
    await c.query('begin'); await c.query(`set local role ${role}`); await c.query(`select set_config('request.jwt.claims', '{"sub":"${sub}","role":"${role}"}', true), set_config('request.jwt.claim.sub','${sub}',true)`)
    try { const r = await c.query(sql); await c.query('rollback'); return { name, ok: true, rows: r.rowCount } } catch (e) { await c.query('rollback'); return { name, ok: false, err: String(e.message).slice(0, 90) } }
  }
  const res = []
  // seller creates shop first (committed, so later actions can use it)
  await c.query(`delete from public.shops where slug='d38-shop'`).catch(() => {})
  let r = await as(S, 'authenticated', 'seller: insert shop', `insert into public.shops (owner_id,name,slug) values ('${S}','D38 shop','d38-shop')`); res.push(r)
  // commit a shop as the owner role bypass for follow-up checks (superuser insert, same row shape)
  await c.query(`insert into public.shops (owner_id,name,slug) values ('${S}','D38 shop','d38-shop') on conflict do nothing`)
  const shop = (await c.query(`select id from public.shops where slug='d38-shop'`)).rows[0].id
  await c.query(`insert into public.listings (shop_id,title,price) select '${shop}','D38 listing',10 where not exists (select 1 from public.listings where shop_id='${shop}')`)
  const lst = (await c.query(`select id from public.listings where shop_id='${shop}' limit 1`)).rows[0].id
  const cases = [
    [S, 'authenticated', 'seller: update shop text', `update public.shops set description='x', city='y' where owner_id='${S}'`],
    [S, 'authenticated', 'seller: insert listing', `insert into public.listings (shop_id,title,price) values ('${shop}','L2',5)`],
    [S, 'authenticated', 'seller: update listing', `update public.listings set price=11, title='L3' where id='${lst}'`],
    [S, 'authenticated', 'seller: read own shop incl. owner_id', `select owner_id, plan_id, stripe_customer_id from public.shops where owner_id='${S}'`],
    [S, 'authenticated', 'seller: update own profile', `update public.profiles set full_name='D38' where id='${S}'`],
    [B, 'authenticated', 'buyer: insert order', `insert into public.orders (buyer_id,shop_id,listing_title,listing_price,total_amount) values ('${B}','${shop}','D38',10,10)`],
    [B, 'authenticated', 'buyer: insert request', `insert into public.requests (buyer_id,title,description) values ('${B}','t','d')`],
    [B, 'authenticated', 'buyer: favorite', `insert into public.favorites (user_id,listing_id) values ('${B}','${lst}')`],
    [B, 'authenticated', 'buyer: start conversation', `insert into public.conversations (shop_id,buyer_id) values ('${shop}','${B}')`],
    ['00000000-0000-0000-0000-000000000000', 'anon', 'anon: read shops (incl. owner_id)', `select id, owner_id, name, slug from public.shops limit 3`],
    ['00000000-0000-0000-0000-000000000000', 'anon', 'anon: read listings', `select id,title,price from public.listings limit 3`],
    ['00000000-0000-0000-0000-000000000000', 'anon', 'anon: read plans', `select * from public.plans limit 3`],
  ]
  for (const [s, ro, n, q] of cases) res.push(await as(s, ro, n, q))
  console.log(`--- old-version operations vs ${label}:`); for (const x of res) console.log(x.ok ? 'PASS' : 'FAIL', x.name, x.ok ? '' : x.err)
  console.log(`old ops ${label}: ${res.filter(x => x.ok).length}/${res.length}`)
  await c.query(`delete from public.listings where shop_id='${shop}'`).catch(() => {}); await c.query(`delete from public.shops where id='${shop}'`).catch(() => {})
}

const stage = process.argv[2]
const state = async () => console.log(JSON.stringify((await c.query(`select
  (select count(*) from information_schema.tables where table_schema='public') public_tables,
  (select count(*) from pg_namespace where nspname like 'rollback_archive_%') archives,
  to_regclass('public.audit_log') is not null audit_log, to_regclass('public.shops_public') is not null shops_public,
  has_table_privilege('authenticated','public.shops','select') shops_table_select,
  has_column_privilege('authenticated','public.shops','owner_id','select') owner_id_select,
  position('is_featured' in pg_get_functiondef('public.guard_listing_entitlements'::regproc)) > 0 guard_blocks_featured`)).rows[0]))
if (stage === 'baseline') { await oldWrites('Production schema (baseline)') }
else if (stage === '005i-02') { await run(['005i-02-protect-featured']); await oldWrites('after 005i-02') }
else if (stage === 'expand') { await run(EXPAND); await oldWrites('expand schema (005i-02 + 005j-00..07)') }
else if (stage === 'contract') { await run(['005j-08-contract-shops-columns']); await oldWrites('contract (005j-08)') }
else if (stage === 'contract-rollback') { await run(['005j-08-rollback']); await oldWrites('after 005j-08 rollback') }
else if (stage === 'rollback') await run(['005j-rollback'])
else if (stage === 'forward') await run(EXPAND)
else if (stage === '005i-02-rollback') await run(['005i-02-rollback'])
else if (stage === 'featured') {
  const S = '00000000-0000-4000-8000-0000000000a1'
  await c.query(`insert into public.shops (owner_id,name,slug) values ('${S}','F','d38-f') on conflict do nothing`)
  const sh = (await c.query(`select id from public.shops where slug='d38-f'`)).rows[0].id
  await c.query(`insert into public.listings (shop_id,title,price) values ('${sh}','F',1)`)
  const t = async (sql, role) => { await c.query('begin'); await c.query(`set local role ${role}`); await c.query(`select set_config('request.jwt.claims','{"sub":"${S}","role":"${role}"}',true)`); try { const r = await c.query(sql); await c.query('rollback'); return 'ALLOWED rows=' + r.rowCount } catch (e) { await c.query('rollback'); return 'BLOCKED ' + e.code } }
  console.log('seller sets is_featured:', await t(`update public.listings set is_featured=true where shop_id='${sh}'`, 'authenticated'))
  console.log('seller edits title:', await t(`update public.listings set title='G' where shop_id='${sh}'`, 'authenticated'))
  try { const r = await c.query(`update public.listings set is_featured=true where shop_id='${sh}'`); console.log('admin/service path:', 'ALLOWED rows=' + r.rowCount) } catch (e) { console.log('admin/service path: BLOCKED', e.code) }
  await c.query(`delete from public.listings where shop_id='${sh}'`); await c.query(`delete from public.shops where id='${sh}'`)
}
else if (stage !== 'state') throw new Error('stage')
await state(); await c.end()
