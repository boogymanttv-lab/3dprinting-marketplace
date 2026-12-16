// Mission 005F — Sandbox only: listing archive marker (005f-01) and the protected purge of test listings (005f-02).
// Everything runs inside ONE transaction that is rolled back; nothing is left in the Sandbox database.
import fs from 'fs'; import { createRequire } from 'module'
const require = createRequire((process.env.PG_MODULE_DIR || process.cwd()) + '/package.json'); const pg = require('pg')
const env = Object.fromEntries(fs.readFileSync('.env.development.local', 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
const url = env.PRINTINGBG_SANDBOX_DATABASE_URL, ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!url || !ref || !url.includes(ref) || !ref.startsWith('hyhy')) { console.error('Refusing: not the Sandbox database'); process.exit(2) }
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } }); await c.connect()
let pass = 0, fail = 0
const ok = (cond, name) => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`) }
// Production-guarded files, with the Sandbox marker check removed (this database carries the Sandbox marker table)
const load = f => fs.readFileSync(`supabase/production/${f}`, 'utf8').replace(/^begin;\s*$/m, '').replace(/^commit;\s*$/m, '').replace("or to_regclass('public.billing_sandbox') is not null", '')
let role = null
const setRole = async (r, sub) => { await c.query('reset role'); role = r; if (r) { await c.query(`set local role ${r}`); if (sub) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub, role: r })]) } }
const q = async (sql, params = []) => { await c.query('savepoint s'); try { const r = await c.query(sql, params); await c.query('release savepoint s'); return { rows: r.rows, err: null } } catch (e) { await c.query('rollback to savepoint s'); if (role) await c.query(`set local role ${role}`); return { rows: [], err: e.message } } }
const one = async (sql, p) => (await q(sql, p)).rows[0]
await c.query('begin')
try {
  await c.query(`select set_config('printingbg.supabase_project_ref','gyzjiwuaczfjrkztwjzm',true)`)
  await c.query(load('005f-01-listing-archive.sql')); await c.query('drop function if exists public.admin_listing_purge_plan(uuid,uuid); drop function if exists public.admin_listing_purge(uuid,uuid,text)'); await c.query(load('005f-02-purge-test-listing.sql'))

  const biz = await one(`select s.id shop, s.owner_id owner from shops s where s.plan_id='business' limit 1`)
  const free = await one(`select s.id shop, s.owner_id owner from shops s join plans p on p.id=s.plan_id where p.max_listings=3 and (select count(*) from listings l where l.shop_id=s.id and l.is_active and not l.is_request_order)=3 limit 1`)
  const other = await one(`select id from profiles where id <> $1 and role='user' limit 1`, [biz.owner])
  const cat = await one(`select id from categories limit 1`)
  const mk = async (shop, title, active = false) => (await one(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,$3,'t',1.99,'EUR',50,'new','{}',$4) returning id`, [shop, cat.id, title, active])).id

  // ---- archive marker and moderation protection
  const flagged = await mk(biz.shop, 'T-flagged')
  await c.query(`update listings set moderation_status='flagged', moderation_note='note', flagged_at=now() where id=$1`, [flagged])
  await setRole('authenticated', biz.owner)
  ok(!(await q(`update listings set archived_at=now() where id=$1`, [flagged])).err, 'owner can set archived_at on a flagged listing')
  ok((await q(`update listings set moderation_status='active' where id=$1`, [flagged])).err?.includes('Protected listing moderation'), 'owner still cannot clear the moderation flag')
  ok((await q(`update listings set moderation_note=null where id=$1`, [flagged])).err?.includes('Protected listing moderation'), 'owner still cannot erase the moderator note')
  ok(!!(await q(`update listings set is_active=true, archived_at=null where id=$1`, [flagged])).err, 'owner cannot re-publish a flagged listing (even after archiving/un-archiving)')
  await setRole(null)
  const f = await one(`select is_active, moderation_status, moderation_note, archived_at from listings where id=$1`, [flagged])
  ok(f.moderation_status === 'flagged' && f.moderation_note === 'note' && f.is_active === false && f.archived_at, 'flag, note and archive marker are all kept together')

  // ---- plan limit: archived listings do not use a slot
  const act = (await c.query(`select id from listings where shop_id=$1 and is_active and not is_request_order limit 1`, [free.shop])).rows[0].id
  const fl2 = await mk(free.shop, 'T-flagged-archived')
  await c.query(`update listings set moderation_status='flagged', archived_at=now() where id=$1`, [fl2])
  ok((await q(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,'T-new','t',1,'EUR',1,'new','{}',true)`, [free.shop, cat.id])).err?.includes('лимитът'), 'a shop at its limit cannot add an active listing (flagged-archived one does not free or use a slot)')
  await setRole('authenticated', free.owner)
  ok(!(await q(`update listings set is_active=false, archived_at=now() where id=$1`, [act])).err, 'owner archives an active listing')
  await setRole(null)
  ok(!(await q(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,'T-new','t',1,'EUR',1,'new','{}',true)`, [free.shop, cat.id])).err, 'after archiving, the slot is free again (archived does not count)')
  const cnt = await one(`select count(*)::int n from listings where shop_id=$1 and is_active and not is_request_order`, [free.shop])
  ok(cnt.n === 3, 'active count stays at the limit (flagged-archived never counted)')

  // ---- purge: build a test listing with its own test order, conversation, message, offer-less
  const listing = await mk(biz.shop, 'test', true)
  const mkOrder = async (buyer, pm = 'cod', extra = {}) => {
    const o = await one(`insert into orders (listing_id, shop_id, buyer_id, listing_title, listing_price, quantity, total_amount, payment_method, status, stripe_payment_intent_id) values ($1,$2,$3,'test',1.99,1,1.99,$4,'new',$5) returning id`, [listing, biz.shop, buyer, pm, extra.pi ?? null])
    await c.query(`insert into order_items (order_id, listing_id, listing_title, listing_price, quantity) values ($1,$2,'test',1.99,1)`, [o.id, listing]); return o.id
  }
  const ownOrder = await mkOrder(biz.owner)
  const conv = await one(`insert into conversations (listing_id, shop_id, buyer_id) values ($1,$2,$3) returning id`, [listing, biz.shop, biz.owner])
  await c.query(`insert into messages (conversation_id, sender_id, content) values ($1,$2,'hi')`, [conv.id, biz.owner])
  await c.query(`insert into favorites (user_id, listing_id) values ($1,$2)`, [biz.owner, listing])
  const unrelated = (await one(`select (select count(*) from orders)::int o, (select count(*) from listings)::int l, (select count(*) from messages)::int m`))
  const sa = (await one(`select id from profiles where id <> $1 and id <> $2 and role <> 'super_admin' limit 1`, [biz.owner, other.id])).id
  await c.query(`update profiles set role='super_admin' where id=$1`, [sa])
  const plan = async (as, id = listing, test = []) => { const r = await q(`select public.admin_listing_purge_plan($1,$2,$3) p`, [as, id, test]); if (r.err) console.log("PLAN ERR", r.err); return r.rows[0]?.p }

  const p = await plan(sa)
  ok(p?.found && p.blockers.length === 0 && p.will_delete.orders.length === 1 && p.will_delete.conversations.length === 1 && p.will_delete.messages === 1 && p.will_delete.favorites === 1, 'preview lists the order, conversation, message and favourite and has no blockers')
  ok((await q(`select public.admin_listing_purge_plan($1,$2,$3)`, [other.id, listing, []])).err?.includes('super_admin'), 'a non-super_admin actor cannot even preview')
  await c.query(`update profiles set role='operator' where id=$1`, [biz.owner])
  ok((await q(`select public.admin_listing_purge_plan($1,$2,$3)`, [biz.owner, listing, []])).err?.includes('super_admin'), 'operator cannot preview or purge')
  ok((await q(`select public.admin_listing_purge($1,$2,'ИЗТРИЙ x',$3)`, [biz.owner, listing, []])).err?.includes('super_admin'), 'operator cannot purge')
  ok((await q(`select public.admin_listing_purge($1,$2,'грешно',$3)`, [sa, listing, []])).err?.includes('потвърждението'), 'wrong confirmation text is rejected')
  ok((await one(`select count(*)::int n from listings where id=$1`, [listing])).n === 1, 'nothing was deleted by the rejected calls')

  // roles
  for (const r of ['anon', 'authenticated']) { await setRole(r, sa); ok((await q(`select public.admin_listing_purge($1,$2,'x',$3)`, [sa, listing, []])).err?.includes('permission denied'), `${r} cannot execute the purge function`); ok((await q(`select public.admin_listing_purge_plan($1,$2,$3)`, [sa, listing, []])).err?.includes('permission denied'), `${r} cannot execute the preview function`); ok(!!(await q(`select * from listing_purge_log`)).err, `${r} cannot read the purge log`); await setRole(null) }

  // blockers (each added, checked, then removed)
  const blocked = async (label, setup, fragment) => { await c.query('savepoint b'); await setup(); const r = await plan(sa); ok(r.blockers.some(b => b.includes(fragment)), `blocker: ${label}`); const e = await q(`select public.admin_listing_purge($1,$2,$3,$4)`, [sa, listing, r.confirmation, []]); ok(!!e.err, `purge refuses: ${label}`); await c.query('rollback to savepoint b') }
  await blocked('foreign order', async () => { await mkOrder(other.id) }, 'чужди поръчки')
  await blocked('card/Stripe order', async () => { await mkOrder(biz.owner, 'card', { pi: 'pi_test_x' }) }, 'картово')
  await blocked('billing checkout', async () => { await c.query('alter table billing_checkouts disable trigger user'); await c.query(`insert into billing_checkouts (kind, user_id, shop_id, account_id, amount, payload, stock_listing_id, stock_units) values ('order_payment', $1, $3, 'acct_x', 500, '{}', $2, 1)`, [biz.owner, listing, biz.shop]) }, 'billing')
  await blocked('foreign conversation', async () => { await c.query(`insert into conversations (listing_id, shop_id, buyer_id) values ($1,$2,$3)`, [listing, biz.shop, other.id]) }, 'разговори')
  await blocked('credit entry on the listing', async () => { await c.query(`insert into credit_transactions (user_id, amount, type, description, ref) values ($1,1,'purchase','t',$2)`, [biz.owner, listing]) }, 'кредитни')

  // declared test accounts: a foreign order is allowed ONLY for an account explicitly declared, and only if it is cash/in-person
  await c.query('savepoint d'); await mkOrder(other.id)
  const undeclared = await plan(sa)
  ok(undeclared.blockers.length > 0 && undeclared.other_accounts.length === 1 && undeclared.other_accounts[0].declared_test === false && undeclared.other_accounts[0].email_masked.includes('***'), 'preview lists the other account (masked) as not declared and blocks')
  const declared = await plan(sa, listing, [other.id])
  ok(declared.blockers.length === 0 && declared.other_accounts[0].declared_test === true, 'declaring that account as a test account lifts the blocker')
  const third = (await one(`select id from profiles where id not in ($1,$2,$3) limit 1`, [biz.owner, other.id, sa])).id
  ok((await plan(sa, listing, [third])).blockers.length > 0, 'declaring an unrelated account changes nothing')
  ok((await q(`select public.admin_listing_purge($1,$2,$3,$4)`, [sa, listing, undeclared.confirmation, []])).err?.includes('блокирано'), 'purge without the declaration is refused')
  await mkOrder(other.id, 'card', { pi: 'pi_test_y' })
  ok((await plan(sa, listing, [other.id])).blockers.some(b => b.includes('картово')), 'a declared test account still cannot cover a card/Stripe order')
  await c.query('rollback to savepoint d')

  // the real purge
  const res = await one(`select public.admin_listing_purge($1,$2,$3,$4) r`, [sa, listing, p.confirmation, []])
  ok(res?.r?.deleted === true, 'purge with the exact confirmation succeeds')
  const left = await one(`select (select count(*) from listings where id=$1)::int l, (select count(*) from orders where id=$2)::int o, (select count(*) from order_items where order_id=$2)::int oi, (select count(*) from conversations where id=$3)::int cv, (select count(*) from messages where conversation_id=$3)::int m, (select count(*) from favorites where listing_id=$1)::int f`, [listing, ownOrder, conv.id])
  ok(Object.values(left).every(v => v === 0), 'listing, order, items, conversation, messages and favourites are gone')
  const after = await one(`select (select count(*) from orders)::int o, (select count(*) from listings)::int l, (select count(*) from messages)::int m`)
  ok(after.o === unrelated.o - 1 && after.l === unrelated.l - 1 && after.m === unrelated.m - 1, 'only the previewed rows were deleted (no other orders, listings or messages)')
  const log = await one(`select actor_id, listing_title, snapshot->'will_delete' w from listing_purge_log where listing_id=$1`, [listing])
  ok(log?.actor_id === sa && log.listing_title === 'test' && log.w, 'an audit row records who purged what')
  ok((await one(`select count(*)::int n from pg_constraint where conrelid='public.order_items'::regclass and contype='f' and confdeltype='c'`)).n === 1, 'no foreign key was changed (order_items->orders stays the only cascade among these)')
} finally { await c.query('rollback'); await c.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
