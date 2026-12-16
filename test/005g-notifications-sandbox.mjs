// Mission 005G — Sandbox only: delivery state machine of plan notifications (claim with lease, retry with back-off, permanent failure, dedupe).
// One transaction, rolled back.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
const q = async (sql, p = []) => { await c.query('savepoint s'); try { const r = await c.query(sql, p); await c.query('release savepoint s'); return { rows: r.rows, err: null } } catch (e) { await c.query('rollback to savepoint s'); return { rows: [], err: e.message } } }
const one = async (sql, p) => (await q(sql, p)).rows[0]
await c.query('begin')
try {
  const shop = await one(`select id from shops limit 1`)
  const T0 = new Date('2030-01-01T00:00:00Z')
  const at = m => new Date(T0.getTime() + m * 60000).toISOString()
  ok(await one(`select plan_notify($1,'upgrade_ok','t:1','{"plan_name":"Build"}') r`, [shop.id]).then(r => r.r) === true, 'plan_notify inserts once')
  ok(await one(`select plan_notify($1,'upgrade_ok','t:1','{}') r`, [shop.id]).then(r => r.r) === false, 'the same dedupe key never creates a second notification')
  await c.query(`update plan_notifications set email_next_attempt_at=$1 where dedupe_key='t:1'`, [at(0)])
  ok((await q(`select * from claim_plan_notifications(0)`)).err?.includes('Invalid limit'), 'invalid claim limit is refused')

  let cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(1)])).rows
  ok(cl.length === 1 && cl[0].attempts === 1 && cl[0].kind === 'upgrade_ok', 'a due notification is claimed (attempt 1)')
  ok((await q(`select * from claim_plan_notifications(10,$1)`, [at(2)])).rows.length === 0, 'a second worker does not get a notification that is leased')
  ok(await one(`select finish_plan_notification($1, gen_random_uuid(), 'sent') r`, [cl[0].id]).then(r => r.r) === false, 'a result with a wrong lease changes nothing')
  ok(await one(`select finish_plan_notification($1,$2,'retry','smtp 451',$3) r`, [cl[0].id, cl[0].lease, at(2)]).then(r => r.r) === true, 'a transient error is recorded')
  let row = await one(`select email_state, email_attempts, email_next_attempt_at from plan_notifications where id=$1`, [cl[0].id])
  ok(row.email_state === 'failed' && row.email_attempts === 1 && Math.round((new Date(row.email_next_attempt_at) - new Date(at(2))) / 60000) === 5, 'retry is scheduled 5 minutes later (back-off)')
  ok((await q(`select * from claim_plan_notifications(10,$1)`, [at(4)])).rows.length === 0, 'not claimed again before the back-off ends')
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(8)])).rows
  ok(cl.length === 1 && cl[0].attempts === 2, 'claimed again after the back-off (attempt 2)')
  await q(`select finish_plan_notification($1,$2,'retry','x',$3)`, [cl[0].id, cl[0].lease, at(8)])
  row = await one(`select email_next_attempt_at from plan_notifications where id=$1`, [cl[0].id])
  ok(Math.round((new Date(row.email_next_attempt_at) - new Date(at(8))) / 60000) === 10, 'back-off doubles (10 minutes)')
  // a worker that dies: the lease expires after 10 minutes and the notification is claimed again
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(30)])).rows; ok(cl.length === 1 && cl[0].attempts === 3, 'attempt 3')
  ok((await q(`select * from claim_plan_notifications(10,$1)`, [at(35)])).rows.length === 0, 'a live lease is respected')
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(41)])).rows; ok(cl.length === 1 && cl[0].attempts === 4, 'an expired lease (dead worker) is claimed again')
  await q(`select finish_plan_notification($1,$2,'retry','x',$3)`, [cl[0].id, cl[0].lease, at(41)])
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(200)])).rows; ok(cl.length === 1 && cl[0].attempts === 5, 'attempt 5')
  await q(`select finish_plan_notification($1,$2,'retry','x',$3)`, [cl[0].id, cl[0].lease, at(200)])
  row = await one(`select email_state, email_attempts from plan_notifications where id=$1`, [cl[0].id])
  ok(row.email_state === 'failed' && row.email_attempts === 5, 'after 5 attempts it stays failed')
  ok((await q(`select * from claim_plan_notifications(10,$1)`, [at(100000)])).rows.length === 0, 'a permanently failed notification is never claimed again')

  await c.query(`select plan_notify($1,'payment_failed','t:2','{}')`, [shop.id]); await c.query(`update plan_notifications set email_next_attempt_at=$1 where dedupe_key='t:2'`, [at(0)])
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(1)])).rows
  ok(await one(`select finish_plan_notification($1,$2,'sent',null,$3) r`, [cl[0].id, cl[0].lease, at(1)]).then(r => r.r) === true, 'sent is recorded')
  row = await one(`select email_state, email_sent_at, email_lease from plan_notifications where dedupe_key='t:2'`)
  ok(row.email_state === 'sent' && row.email_sent_at && row.email_lease === null, 'state sent, time stored, lease cleared')
  ok(await one(`select finish_plan_notification($1,$2,'sent') r`, [cl[0].id, cl[0].lease]).then(r => r.r) === false, 'finishing twice is refused')
  ok((await q(`select * from claim_plan_notifications(10,$1)`, [at(5000)])).rows.length === 0, 'a sent notification is not sent again')

  await c.query(`select plan_notify($1,'grace_started','t:3','{}')`, [shop.id]); await c.query(`update plan_notifications set email_next_attempt_at=$1 where dedupe_key='t:3'`, [at(0)])
  cl = (await q(`select * from claim_plan_notifications(10,$1)`, [at(1)])).rows
  await q(`select finish_plan_notification($1,$2,'test_sent')`, [cl[0].id, cl[0].lease])
  ok((await one(`select email_state s from plan_notifications where dedupe_key='t:3'`)).s === 'skipped', 'a Sandbox test transport is stored as skipped, never as sent')
  ok((await q(`set local role authenticated; select * from claim_plan_notifications(1)`)).err !== null, 'authenticated users cannot claim notifications')
  await c.query('reset role')
  ok((await q(`set local role anon; select * from plan_notifications`)).err !== null, 'anon cannot read notifications')
} finally { await c.query('rollback'); await c.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
