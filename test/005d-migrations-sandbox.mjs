// Mission 005D — Sandbox-only tests of migrations 019 (unread counters), 020 (order status notifications),
// 021 (shop badges), 022 (own ads) and 023 (counter protection), with real roles and RLS.
// Single-statement cases run in rolled-back transactions. The concurrency case commits 24 inserts from 8 parallel sessions on one
// existing conversation and then restores the exact previous state (messages deleted, counters reset).
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const connect = async () => { const x = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await x.connect(); return x }
const c = await connect()
let pass = 0, fail = 0
const ok = (cond, name) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }

// Runs steps inside one transaction (rolled back). role: null (service level), 'anon' or a user id (authenticated).
const tx = async (role, steps) => {
  await c.query('begin')
  const out = []
  try {
    if (role === 'anon') await c.query('set local role anon')
    else if (role) { await c.query('set local role authenticated'); await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: role, role: 'authenticated' })]) }
    for (const [sql, params] of steps) {
      try { const r = await c.query('savepoint s'); const q = await c.query(sql, params || []); out.push({ rows: q.rows, n: q.rowCount, err: null }); await c.query('release savepoint s') }
      catch (e) { out.push({ rows: [], n: 0, err: e.message }); await c.query('rollback to savepoint s') }
    }
  } finally { await c.query('rollback') }
  return out
}

// ── fixtures ────────────────────────────────────────────────────────────────
const { rows: [conv] } = await c.query(`select c.id, c.buyer_id, c.buyer_unread, c.seller_unread, s.owner_id seller_id from public.conversations c join public.shops s on s.id=c.shop_id where c.buyer_id <> s.owner_id limit 1`)
const { rows: [stranger] } = await c.query(`select id from public.profiles where id not in (select buyer_id from public.conversations) and id not in (select owner_id from public.shops) limit 1`)
const msg = `insert into public.messages (conversation_id, sender_id, content) values ($1,$2,'SANDBOX TEST 005D') returning id`
const counters = `select buyer_unread, seller_unread from public.conversations where id=$1`

// ── 019 unread counters ─────────────────────────────────────────────────────
{
  const [, a, b, c2] = await tx(null, [[`select 1`], [msg, [conv.id, conv.buyer_id]], [counters, [conv.id]], [`select 1`]])
  ok(!a.err && b.rows[0].seller_unread === conv.seller_unread + 1 && b.rows[0].buyer_unread === conv.buyer_unread, '019 a buyer message bumps only the seller counter')
  const r = await tx(null, [[msg, [conv.id, conv.seller_id]], [counters, [conv.id]]])
  ok(r[1].rows[0].buyer_unread === conv.buyer_unread + 1 && r[1].rows[0].seller_unread === conv.seller_unread, '019 b seller message bumps only the buyer counter')
}
{
  const ids = []
  const workers = await Promise.all(Array.from({ length: 8 }, () => connect())) // the pooler allows 15 sessions
  try {
    await Promise.all(workers.map(async w => { for (let i = 0; i < 3; i++) { const r = await w.query(msg, [conv.id, conv.buyer_id]); ids.push(r.rows[0].id) } }))
    const { rows: [after] } = await c.query(counters, [conv.id])
    ok(after.seller_unread === conv.seller_unread + 24, `019 c 8 parallel sessions x 3 messages -> exactly +24 (got +${after.seller_unread - conv.seller_unread})`)
  } finally {
    await c.query('delete from public.messages where id = any($1)', [ids])
    await c.query('update public.conversations set buyer_unread=$2, seller_unread=$3 where id=$1', [conv.id, conv.buyer_unread, conv.seller_unread])
    await Promise.all(workers.map(w => w.end()))
  }
  const { rows: [back] } = await c.query(counters, [conv.id])
  ok(back.buyer_unread === conv.buyer_unread && back.seller_unread === conv.seller_unread, '019 c state restored after the concurrency test')
}
{
  const seed = [`update public.conversations set buyer_unread=3, seller_unread=4 where id=$1`, [conv.id]]
  const read = await tx(conv.buyer_id, [seed, [`update public.conversations set buyer_unread=0 where id=$1`, [conv.id]], [counters, [conv.id]]])
  ok(!read[1].err && read[2].rows[0].buyer_unread === 0, '019 d buyer opening a conversation resets his own counter')
  const readS = await tx(conv.seller_id, [seed, [`update public.conversations set seller_unread=0 where id=$1`, [conv.id]]])
  ok(!readS[1].err && readS[1].n === 1, '019 d seller opening a conversation resets his own counter')
}
{
  const t = (role, sql, params) => tx(role, [[sql, params]]).then(r => r[0])
  const guard = r => r.err && /maintained by the platform/.test(r.err)
  // seed non-zero counters as the service level, then act as the participant (role is switched back inside the same transaction)
  const seeded = (uid, sql) => tx(uid, [[`reset role`], [`update public.conversations set buyer_unread=3, seller_unread=4 where id=$1`, [conv.id]], [`set local role authenticated`], [sql, [conv.id]]]).then(r => r[3])
  ok(guard(await seeded(conv.buyer_id, `update public.conversations set seller_unread=0 where id=$1`)), '023 a buyer cannot reset the seller counter')
  ok(guard(await t(conv.buyer_id, `update public.conversations set buyer_unread=99 where id=$1`, [conv.id])), '023 b buyer cannot inflate his own counter')
  ok(guard(await t(conv.seller_id, `update public.conversations set seller_unread=99 where id=$1`, [conv.id])), '023 c seller cannot inflate his own counter')
  ok(guard(await seeded(conv.seller_id, `update public.conversations set buyer_unread=0 where id=$1`)), '023 d seller cannot reset the buyer counter')
  ok((await t(stranger.id, `update public.conversations set buyer_unread=0, seller_unread=0 where id=$1`, [conv.id])).n === 0, '023 e a stranger updates 0 rows (RLS)')
  const { rows: [{ shop_id }] } = await c.query('select shop_id from public.conversations where id=$1', [conv.id])
  ok(guard(await t(conv.buyer_id, `insert into public.conversations (buyer_id, shop_id, seller_unread) values ($1,$2,9)`, [conv.buyer_id, shop_id])), '023 f a new conversation cannot start with a preset counter')
  const { rows: [priv] } = await c.query(`select has_function_privilege('authenticated','public.bump_conversation_unread()','EXECUTE') a, has_function_privilege('anon','public.bump_conversation_unread()','EXECUTE') b`)
  ok(!priv.a && !priv.b, '019 e the bump function is not callable by API roles')
}

// ── 020 order status notifications ──────────────────────────────────────────
{
  const { rows: [o] } = await c.query(`select id, buyer_id, status from public.orders where buyer_id is not null limit 1`)
  const flip = (s) => [`update public.orders set status=$2 where id=$1`, [o.id, s]]
  const count = [`select count(*)::int n from public.order_status_notifications where order_id=$1 and status='accepted'`, [o.id]]
  const r = await tx(null, [flip('accepted'), flip('shipped'), flip('accepted'), count])
  ok(r[3].rows[0].n === 1, '020 a repeating a status does not create a second notification')
  const own = await tx(null, [flip('shipped')])
  const mine = await tx(o.buyer_id, [[`select count(*)::int n from public.order_status_notifications where recipient_id=$1`, [o.buyer_id]]])
  ok(!mine[0].err, '020 b buyer can read his notifications')
  const seen = await tx(null, [flip('processing')])
  // visibility and write protection with a notification created inside the same transaction
  const steps = [flip('processing'), [`select id from public.order_status_notifications where order_id=$1 and status='processing'`, [o.id]]]
  await c.query('begin')
  try {
    await c.query(`update public.orders set status='processing' where id=$1`, [o.id])
    const { rows: [n] } = await c.query(`select id from public.order_status_notifications where order_id=$1 and status='processing'`, [o.id])
    await c.query('set local role authenticated')
    const as = async (uid, sql, p) => { await c.query(`select set_config('request.jwt.claims',$1,true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]); await c.query('savepoint x'); try { const q = await c.query(sql, p); await c.query('release savepoint x'); return { n: q.rowCount, err: null } } catch (e) { await c.query('rollback to savepoint x'); return { n: 0, err: e.message } } }
    ok((await as(o.buyer_id, 'select 1 from public.order_status_notifications where id=$1', [n.id])).n === 1, '020 c buyer sees the notification')
    ok((await as(stranger.id, 'select 1 from public.order_status_notifications where id=$1', [n.id])).n === 0, '020 d a stranger does not')
    ok((await as(o.buyer_id, `update public.order_status_notifications set read_at=now() where id=$1`, [n.id])).n === 1, '020 e buyer can mark it read')
    ok((await as(o.buyer_id, `update public.order_status_notifications set status='completed' where id=$1`, [n.id])).err !== null, '020 f buyer cannot change its content (column privilege)')
    ok((await as(o.buyer_id, `insert into public.order_status_notifications (order_id, recipient_id, status) values ($1,$2,'completed')`, [o.id, o.buyer_id])).err !== null, '020 g buyer cannot create notifications')
    ok((await as(stranger.id, `update public.order_status_notifications set read_at=now() where id=$1`, [n.id])).n === 0, '020 h a stranger cannot mark it read')
  } finally { await c.query('rollback') }
}

// ── 021 shop badges ─────────────────────────────────────────────────────────
{
  const { rows: [s] } = await c.query(`select id, owner_id from public.shops limit 1`)
  const guard = r => r.err && /assigned by the administration/.test(r.err)
  const t = (role, sql, p) => tx(role, [[sql, p]]).then(r => r[0])
  ok(guard(await t(s.owner_id, `update public.shops set top_at=now() where id=$1`, [s.id])), '021 a owner cannot grant himself "top"')
  ok(guard(await t(s.owner_id, `update public.shops set verified_at=now() where id=$1`, [s.id])), '021 b owner cannot grant himself "verified"')
  ok(!(await t(s.owner_id, `update public.shops set description=description where id=$1`, [s.id])).err, '021 c normal owner updates still work')
  ok(!(await t(null, `update public.shops set top_at=now(), verified_at=now() where id=$1`, [s.id])).err, '021 d the service level can assign badges')
  ok(guard(await t(stranger.id, `insert into public.shops (owner_id, name, slug, top_at) values ($1,'x','x-005d',now())`, [stranger.id])), '021 e a new shop cannot be created with a badge')
}

// ── 022 own ads ─────────────────────────────────────────────────────────────
{
  const base = (over = {}) => { const v = { title: 'SANDBOX TEST ad', advertiser: 'Sandbox', slot: 'home_left', image_url: 'https://example.com/a.png', target_url: 'https://example.com/x', status: 'active', starts_at: new Date(Date.now() - 3600e3).toISOString(), ends_at: new Date(Date.now() + 3600e3).toISOString(), ...over }; return [`insert into public.ad_campaigns (title,advertiser,slot,image_url,target_url,status,starts_at,ends_at) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [v.title, v.advertiser, v.slot, v.image_url, v.target_url, v.status, v.starts_at, v.ends_at]] }
  const bad = async (over, name) => { const r = await tx(null, [base(over)]); ok(r[0].err && /check constraint/.test(r[0].err), `022 constraint: ${name}`) }
  await bad({ target_url: 'http://example.com' }, 'http target rejected')
  await bad({ target_url: 'javascript:alert(1)' }, 'javascript: target rejected')
  await bad({ target_url: 'https://user:pw@example.com' }, 'credentials in target rejected')
  await bad({ image_url: 'data:image/png;base64,AAAA' }, 'data: image rejected')
  await bad({ slot: 'header' }, 'unknown slot rejected')
  await bad({ ends_at: new Date(Date.now() - 7200e3).toISOString() }, 'end before start rejected')

  const [ins, anonLive] = await tx(null, [base(), [`select 1`]])
  ok(!ins.err, '022 a a valid campaign can be created by the service level')
  const live = await tx(null, [base(), [`select id from public.ad_campaigns where title='SANDBOX TEST ad'`]])
  const id = live[0].rows[0].id
  // visibility for anon: live yes, draft / expired / paused no
  await c.query('begin')
  try {
    const ids = {}
    for (const [k, over] of [['live', {}], ['draft', { status: 'draft' }], ['paused', { status: 'paused' }], ['expired', { starts_at: new Date(Date.now() - 7200e3).toISOString(), ends_at: new Date(Date.now() - 3600e3).toISOString() }], ['future', { starts_at: new Date(Date.now() + 3600e3).toISOString(), ends_at: new Date(Date.now() + 7200e3).toISOString() }]]) {
      const [sql, p] = base({ title: 'SANDBOX TEST ' + k, ...over }); ids[k] = (await c.query(sql, p)).rows[0].id
    }
    await c.query('set local role anon')
    const { rows } = await c.query(`select title from public.ad_campaigns where title like 'SANDBOX TEST %'`)
    ok(rows.length === 1 && rows[0].title === 'SANDBOX TEST live', `022 b anon sees only the live campaign (saw: ${rows.map(r => r.title).join(', ')})`)
    await c.query('reset role')
    const ev = async (k, kind) => c.query('select public.record_ad_event($1,$2)', [ids[k], kind])
    await ev('live', 'impression'); await ev('live', 'impression'); await ev('live', 'click'); await ev('live', 'click'); await ev('live', 'click')
    await ev('draft', 'impression'); await ev('expired', 'impression'); await ev('live', 'hack')
    const { rows: st } = await c.query(`select campaign_id, impressions, clicks from public.ad_daily_stats where campaign_id = any($1)`, [Object.values(ids)])
    const live1 = st.find(r => r.campaign_id === ids.live)
    ok(st.length === 1 && live1.impressions === 2 && live1.clicks === 2, `022 c only the live campaign is counted and clicks never exceed impressions (got ${live1?.impressions}/${live1?.clicks})`)
  } finally { await c.query('rollback') }
  const [w1, w2, w3, w4] = await tx('anon', [[`insert into public.ad_campaigns (title,advertiser,slot,image_url,target_url,starts_at,ends_at) values ('x','y','home_left','https://a.b/c.png','https://a.b','2026-01-01','2027-01-01')`], [`update public.ad_campaigns set status='active'`], [`delete from public.ad_campaigns`], [`select public.record_ad_event('00000000-0000-4000-8000-000000000000','click')`]])
  ok(w1.err && w2.err && w3.err && w4.err, '022 d anon cannot write campaigns or call the counter function')
  const u = await tx(stranger.id, [[`insert into public.ad_campaigns (title,advertiser,slot,image_url,target_url,starts_at,ends_at) values ('x','y','home_left','https://a.b/c.png','https://a.b','2026-01-01','2027-01-01')`], [`select public.record_ad_event('00000000-0000-4000-8000-000000000000','click')`], [`select * from public.ad_daily_stats`]])
  ok(u[0].err && u[1].err && u[2].err, '022 e a signed-in user cannot write campaigns, call the counter or read the statistics')
}

await c.end(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
