// Mission 005C — real concurrency + RLS test of migration 017 against the SANDBOX database only.
// Needs PRINTINGBG_SANDBOX_DATABASE_URL / PRINTINGBG_SANDBOX_SUPABASE_REF (from .env.development.local) and `pg`
// (resolved from PG_MODULE_DIR). Creates one throw-away request and offers, and removes them at the end.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const connect = async () => { const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect(); return c }
let pass = 0, fail = 0
const ok = (cond, name, extra = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`) }
const asUser = async (c, uid) => { await c.query('begin'); await c.query('set local role authenticated'); await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]) }

const admin = await connect()
const { rows: shops } = await admin.query(`select id, owner_id from public.shops where is_active order by created_at limit 6`)
const { rows: [buyer] } = await admin.query(`select id from public.profiles where id not in (select owner_id from public.shops) limit 1`)
const { rows: [req] } = await admin.query(`insert into public.requests (buyer_id, title, description) values ($1,'__005c_offer_count_test','test') returning id`, [buyer.id])
const count = async () => Number((await admin.query('select offer_count from public.requests where id=$1', [req.id])).rows[0].offer_count)
const real = async () => Number((await admin.query('select count(*) n from public.request_offers where request_id=$1', [req.id])).rows[0].n)
try {
  ok(shops.length >= 4, `have ${shops.length} shops for parallel offers`)
  ok(await count() === 0, 'new request starts at 0')

  // 1. parallel INSERT as real authenticated makers (RLS on), each holds its transaction open so they overlap
  await Promise.all(shops.map(async s => {
    const c = await connect()
    try {
      await asUser(c, s.owner_id)
      await c.query(`insert into public.request_offers (request_id, shop_id, price, currency) values ($1,$2,10,'EUR')`, [req.id, s.id])
      await c.query('select pg_sleep(0.4)')
      await c.query('commit')
    } catch (e) { await c.query('rollback').catch(() => {}); console.log('  insert error:', e.message) } finally { await c.end() }
  }))
  ok(await real() === shops.length, `${shops.length} offers inserted in parallel as authenticated makers`)
  ok(await count() === shops.length, 'offer_count equals real offers after parallel INSERT', `count=${await count()}`)

  // 2. RLS: a maker still cannot write requests directly, and cannot call the trigger function
  const m = await connect()
  await asUser(m, shops[0].owner_id)
  const upd = await m.query(`update public.requests set offer_count = 99 where id = $1`, [req.id])
  ok(upd.rowCount === 0, 'maker UPDATE on requests still blocked by RLS (0 rows)')
  await m.query('rollback')
  await asUser(m, shops[0].owner_id)
  let denied = false; try { await m.query('select public.sync_request_offer_count()') } catch (e) { denied = /permission denied/i.test(e.message) }
  ok(denied, 'authenticated cannot EXECUTE sync_request_offer_count()')
  await m.query('rollback')
  await asUser(m, shops[0].owner_id)
  let delBlocked = false
  try { const del = await m.query(`delete from public.request_offers where request_id=$1`, [req.id]); delBlocked = del.rowCount === 0 } catch (e) { delBlocked = /permission denied/i.test(e.message) }
  await m.query('rollback'); await m.end()
  ok(delBlocked && await real() === shops.length, 'maker DELETE on request_offers is denied (no privilege/policy)')
  ok(await count() === shops.length, 'offer_count unchanged after blocked attempts')

  // 3. parallel DELETE (service level, as cleanup/cascade would do)
  const ids = (await admin.query('select id from public.request_offers where request_id=$1', [req.id])).rows.map(r => r.id)
  await Promise.all(ids.map(async id => {
    const c = await connect()
    try { await c.query('begin'); await c.query('delete from public.request_offers where id=$1', [id]); await c.query('select pg_sleep(0.3)'); await c.query('commit') } finally { await c.end() }
  }))
  ok(await real() === 0, 'all offers deleted in parallel')
  ok(await count() === 0, 'offer_count back to 0 after parallel DELETE', `count=${await count()}`)

  // 4. consistency over the whole table
  const { rows: bad } = await admin.query(`select r.id from public.requests r left join public.request_offers o on o.request_id=r.id group by r.id having r.offer_count <> count(o.id)`)
  ok(bad.length === 0, 'no request has offer_count different from its real offers')
} finally {
  await admin.query('delete from public.requests where id=$1', [req.id]); await admin.end()
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
