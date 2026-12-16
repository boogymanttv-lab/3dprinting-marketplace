// Mission 005G — Sandbox only: the listing limit holds under concurrent writes from separate connections (committed data, removed at the end).
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const connect = async () => { const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect(); return c }
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
const admin = await connect()
const TAG = 'CONC-005G-'
const cleanup = () => admin.query(`delete from listings where title like $1`, [TAG + '%'])
try {
  await cleanup()
  const shop = (await admin.query(`select s.id, (select count(*)::int from listings l where l.shop_id=s.id and l.is_active and not l.is_request_order) active from shops s where s.plan_id='free' order by 2 asc limit 1`)).rows[0]
  const cat = (await admin.query(`select id from categories limit 1`)).rows[0].id
  const cap = (await admin.query(`select cap_value from shop_current_cap($1)`, [shop.id])).rows[0].cap_value
  const free = cap - shop.active
  console.log(`shop cap ${cap}, active ${shop.active}, free slots ${free}`)
  ok(cap !== null && free >= 0, 'the Sandbox shop has a finite limit to test against')
  const mk = (n, active) => admin.query(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,$3,'t',1,'EUR',5,'new','{}',$4) returning id`, [shop.id, cat, TAG + n, active]).then(r => r.rows[0].id)
  const ids = []; for (let i = 0; i < 8; i++) ids.push(await mk(i, false))
  // 8 connections activate 8 different hidden listings at the same moment
  const conns = await Promise.all(ids.map(connect))
  const results = await Promise.allSettled(conns.map((c, i) => c.query(`update listings set is_active=true where id=$1`, [ids[i]])))
  const accepted = results.filter(r => r.status === 'fulfilled').length
  const nowActive = (await admin.query(`select count(*)::int n from listings where shop_id=$1 and is_active and not is_request_order`, [shop.id])).rows[0].n
  ok(nowActive <= cap, `concurrent activation never exceeds the limit (active ${nowActive} <= cap ${cap})`)
  ok(accepted === free, `exactly the free slots were granted (${accepted} of ${free})`)
  ok(results.filter(r => r.status === 'rejected').every(r => /лимит/.test(r.reason.message)), 'the rest were refused with the limit message')
  await Promise.all(conns.map(c => c.end()))
  // concurrent inserts of new active listings
  const conns2 = await Promise.all(Array.from({ length: 6 }, connect))
  await Promise.allSettled(conns2.map((c, i) => c.query(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,$3,'t',1,'EUR',5,'new','{}',true)`, [shop.id, cat, TAG + 'ins' + i])))
  const after = (await admin.query(`select count(*)::int n from listings where shop_id=$1 and is_active and not is_request_order`, [shop.id])).rows[0].n
  ok(after <= cap, `concurrent inserts never exceed the limit (active ${after} <= cap ${cap})`)
  await Promise.all(conns2.map(c => c.end()))
  // moving a listing into the shop (shop_id manipulation) is also counted
  const other = (await admin.query(`select id from shops where id<>$1 limit 1`, [shop.id])).rows[0].id
  const foreign = (await admin.query(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,$3,'t',1,'EUR',5,'new','{}',true) returning id`, [other, cat, TAG + 'foreign']).catch(e => ({ rows: [{ id: null }], e }))).rows[0].id
  if (foreign) {
    await admin.query(`update listings set shop_id=$1 where id=$2`, [shop.id, foreign]).catch(() => null)
    const n = (await admin.query(`select count(*)::int n from listings where shop_id=$1 and is_active and not is_request_order`, [shop.id])).rows[0].n
    ok(n <= cap, `moving an active listing into a full shop does not exceed the limit (${n} <= ${cap})`)
  }
} finally { await cleanup(); const left = (await admin.query(`select count(*)::int n from listings where title like $1`, [TAG + '%'])).rows[0].n; console.log('cleanup, test listings left:', left); await admin.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
