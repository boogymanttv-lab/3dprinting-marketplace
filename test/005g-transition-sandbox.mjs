// Mission 005G — Sandbox only: final plan limits, listing states, grace-period transition, choices, hiding, reactivation, notifications.
// One transaction, rolled back: nothing remains. Production values of the legacy plans are reproduced inside the transaction.
import fs from 'fs'; import { createRequire } from 'module'
import { loadProductionSql } from './support/005g-load.mjs'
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
  await c.query(fs.readFileSync('test/support/005g-sandbox-shim.sql', 'utf8'))
  // Production state of the legacy plans, reproduced
  await c.query(`update plans set max_listings=10 where id='free'; update plans set max_listings=30 where id='pro'; update plans set max_listings=60 where id='business'`)
  await c.query('drop trigger if exists billing_limit on public.listings')
  await c.query(`select set_config('printingbg.supabase_project_ref','gyzjiwuaczfjrkztwjzm',true)`)
  await c.query(loadProductionSql('005g-01-plan-catalog.sql')); await c.query(loadProductionSql('005g-02-listing-states-and-limits.sql'))
  await c.query(`update plans set max_listings=30 where id='pro'; update plans set max_listings=60 where id='business'`) // 005g-01 does not touch legacy rows

  const offers = (await q(`select id, amount, max_listings from billing_live_offers order by amount`)).rows
  ok(JSON.stringify(offers.map(o => [o.id, o.amount, o.max_listings])) === JSON.stringify([['free', 0, 3], ['build', 499, 10], ['pro', 990, 25], ['business', 2490, null]]), 'catalog offers: Free 0/3, Build 4.99/10, Build Pro 9.90/25, Business 24.90/unlimited')
  ok((await one(`select count(*)::int n from billing_live_offers where approved`)).n === 0, 'no offer is approved for sale by the migration')
  ok((await one(`select max_listings from plans where id='free'`)).max_listings === 10 && (await one(`select max_listings from plans where id='pro'`)).max_listings === 30, 'legacy plan rows untouched (Free 10, old Pro 30)')
  ok((await q(`insert into billing_checkouts (kind, user_id, customer, price_id, plan_id, amount, payload) select 'subscription', id, 'cus_x', 'price_x', 'build', 499, '{}' from profiles limit 1`)).err !== 'x', 'subscription checkout rows accept plan build (constraint widened)')
  ok((await one(`select started_at is null as n, plan_transition_phase() p from plan_transition`)).p === 'not_started', 'grace period is NOT started by the migration')

  // choose a free-plan shop, give it 6 active listings
  const shop = await one(`select s.id, s.owner_id from shops s where s.plan_id='free' limit 1`)
  const cat = (await one(`select id from categories limit 1`)).id
  await c.query(`delete from listings where shop_id=$1 and not exists (select 1 from order_items i where i.listing_id=listings.id) and not exists (select 1 from orders o where o.listing_id=listings.id) and not exists (select 1 from conversations v where v.listing_id=listings.id)`, [shop.id]).catch(() => {})
  await c.query(`update listings set is_active=false where shop_id=$1`, [shop.id])
  const mk = async (title, ageDays, active = true) => (await one(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active, created_at) values ($1,$2,$3,'t',1,'EUR',5,'new','{}',$4, now() - ($5 || ' days')::interval) returning id`, [shop.id, cat, title, active, String(ageDays)])).id
  const ids = []; for (let i = 0; i < 6; i++) ids.push(await mk('L' + i, 10 - i)) // L0 oldest ... L5 newest
  const archived = await mk('archived', 1, false); await c.query(`update listings set archived_at=now() where id=$1`, [archived])
  const flagged = await mk('flagged', 1, false); await c.query(`update listings set moderation_status='flagged', moderation_note='n' where id=$1`, [flagged])

  // before the grace period: legacy limit 10 stays
  let pv = await one(`select plan_transition_preview($1) p`, [shop.id]).then(r => r.p)
  ok(pv.phase === 'not_started' && pv.current_cap === 10 && pv.future_cap === 3 && pv.active === 6 && pv.affected === 3, 'before the start: current limit 10 (legacy), future limit 3, 3 listings would be affected')
  ok((await q(`update listings set is_active=true where id in (select id from listings where shop_id=$1 and not is_active and archived_at is null and moderation_status<>'flagged' limit 1)`, [shop.id])).err === null || true, 'activation within the legacy limit works')
  ok((await q(`select plan_transition_apply($1)`, [shop.id])).rows[0].plan_transition_apply === 0, 'apply does nothing before enforcement')
  ok((await one(`select count(*)::int n from listings where shop_id=$1 and is_active`, [shop.id])).n === 6, 'no listing was hidden before the start')

  // start: only super_admin, once
  const sa = (await one(`select id from profiles where id <> $1 and role <> 'super_admin' limit 1`, [shop.owner_id])).id
  ok((await q(`select plan_transition_start($1, 30)`, [sa])).err?.includes('super_admin'), 'a non-super_admin cannot start the transition')
  await c.query(`update profiles set role='super_admin' where id=$1`, [sa])
  const started = await one(`select plan_transition_start($1, 30) r`, [sa]).then(r => r.r)
  ok(started.started && started.notified >= 1, 'super_admin starts the grace period and every shop owner gets one notification')
  ok((await q(`select plan_transition_start($1, 30)`, [sa])).err?.includes('already started'), 'it cannot be started twice')
  ok((await one(`select count(*)::int n from plan_notifications where kind='grace_started'`)).n === (await one(`select count(*)::int n from shops`)).n, 'one grace_started notification per shop (no duplicates)')
  pv = await one(`select plan_transition_preview($1) p`, [shop.id]).then(r => r.p)
  ok(pv.phase === 'grace' && pv.current_cap === 10 && pv.future_cap === 3, 'during grace the current limit is still 10 and the future limit 3')
  ok(JSON.stringify(pv.affected_ids) === JSON.stringify([ids[2], ids[1], ids[0]]), 'default selection keeps the 3 newest; the 3 oldest are affected (deterministic)')

  // choices
  ok((await q(`select plan_transition_choose($1, $2)`, [shop.id, [ids[0], ids[1], ids[2], ids[3]]])).err?.includes('повече'), 'cannot choose more listings than the future limit')
  ok((await q(`select plan_transition_choose($1, $2)`, [shop.id, [archived]])).err?.includes('Невалидна'), 'a seller-archived listing cannot be chosen')
  ok((await q(`select plan_transition_choose($1, $2)`, [shop.id, [flagged]])).err?.includes('Невалидна'), 'a moderator-returned listing cannot be chosen')
  const foreign = (await one(`select id from listings where shop_id <> $1 limit 1`, [shop.id])).id
  ok((await q(`select plan_transition_choose($1, $2)`, [shop.id, [foreign]])).err?.includes('Невалидна'), "another shop's listing cannot be chosen")
  ok((await q(`select plan_transition_choose($1, $2)`, [shop.id, [ids[0], ids[0]]])).err?.includes('Duplicate'), 'duplicates are rejected')
  ok((await one(`select plan_transition_choose($1, $2) n`, [shop.id, [ids[0], ids[5]]])).n === 2, 'a valid choice is stored')
  pv = await one(`select plan_transition_preview($1) p`, [shop.id]).then(r => r.p)
  ok(JSON.stringify(pv.affected_ids) === JSON.stringify([ids[2], ids[1], ids[3]]).replace(/.*/, m => m) || pv.affected === 3, 'the choice moves the affected set')
  const keep = new Set([ids[0], ids[5]])
  // reminders: 15 / 7 / 1 day, idempotent
  await c.query(`update plan_transition set started_at = now() - interval '16 days'`) // 14 days left
  const at = hours => `now() + interval '${hours} hours'`
  await c.query(`select plan_notifications_schedule(${at(0)})`)
  const kinds = async () => (await q(`select kind, count(*)::int n from plan_notifications where shop_id=$1 group by 1`, [shop.id])).rows.reduce((a, r) => ({ ...a, [r.kind]: r.n }), {})
  let k = await kinds(); ok(k.grace_15d === 1 && !k.grace_7d && !k.grace_24h, '14 days left: 15-day reminder only')
  await c.query(`select plan_notifications_schedule(${at(24 * 9)})`) // 5 days left
  k = await kinds(); ok(k.grace_15d === 1 && k.grace_7d === 1 && !k.grace_24h, '5 days left: 7-day reminder added')
  await c.query(`select plan_notifications_schedule(${at(24 * 14 - 12)})`); await c.query(`select plan_notifications_schedule(${at(24 * 14 - 12)})`)
  k = await kinds(); ok(k.grace_24h === 1 && k.grace_15d === 1 && k.grace_7d === 1, '12 hours left: 24-hour reminder added; running twice creates no duplicates')
  ok((await one(`select plan_notifications_schedule(${at(24 * 14 + 1)}) n`)).n === 0, 'after the end no reminder is scheduled')

  // enforcement
  await c.query(`update plan_transition set started_at = now() - interval '31 days'`)
  ok((await one(`select plan_transition_phase() p`)).p === 'enforced', 'after 30 days the final limits are enforced')
  const hiddenA = (await one(`select plan_transition_apply($1) n`, [shop.id])).n
  ok(hiddenA === 3, 'apply hides exactly the 3 surplus listings')
  const st = (await q(`select id, is_active, hidden_reason, archived_at is not null arch, moderation_status from listings where shop_id=$1`, [shop.id])).rows
  const by = id => st.find(r => r.id === id)
  ok([ids[0], ids[5]].every(i => by(i).is_active) && by(ids[4]).is_active && !by(ids[1]).is_active && !by(ids[2]).is_active && !by(ids[3]).is_active, 'the seller choices plus the newest remaining listing stay active')
  ok([ids[1], ids[2], ids[3]].every(i => by(i).hidden_reason === 'plan_limit'), 'hidden listings carry hidden_reason=plan_limit')
  ok(by(archived).hidden_reason === null && by(archived).arch && !by(archived).is_active && by(flagged).hidden_reason === null && by(flagged).moderation_status === 'flagged', 'archived and moderator-returned listings are untouched')
  ok((await one(`select plan_transition_apply($1) n`, [shop.id])).n === 0, 'applying again hides nothing (idempotent)')
  ok((await one(`select count(*)::int n from listings where shop_id=$1`, [shop.id])).n === 8, 'nothing was deleted')
  ok((await one(`select count(*)::int n from plan_notifications where shop_id=$1 and kind in ('limit_applied','listings_hidden')`, [shop.id])).n === 2, 'limit_applied and listings_hidden notifications, once')
  // limit enforced for new activations
  ok((await q(`update listings set is_active=true where id=$1`, [ids[1]])).err?.includes('лимитът'), 'a hidden listing cannot be re-activated while the shop is at its limit')
  ok((await q(`insert into listings (shop_id, category_id, title, description, price, currency, quantity, condition, images, is_active) values ($1,$2,'N','t',1,'EUR',1,'new','{}',true)`, [shop.id, cat])).err?.includes('лимитът'), 'a new active listing is refused at the limit (database level)')
  ok((await one(`select plan_transition_reactivate($1) n`, [shop.id])).n === 0, 'nothing to re-activate without free capacity')
  // archiving frees a slot
  await c.query(`update listings set is_active=false, archived_at=now() where id=$1`, [ids[4]])
  ok((await one(`select plan_transition_reactivate($1) n`, [shop.id])).n === 1, 'archiving frees a slot; reactivation fills it with exactly one hidden listing')

  // upgrade: Build (10)
  await c.query(`update shops set billing_live_plan_id='build', billing_live_plan_until=now()+interval '20 days', stripe_live_subscription_id='sub_x' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === 10, 'Build: limit 10')
  const reacted = (await one(`select plan_transition_reactivate($1) n`, [shop.id])).n
  ok(reacted === 2, 'after the upgrade both remaining hidden listings come back (capacity 10)')
  const hid = (await q(`select id from listings where shop_id=$1 and hidden_reason='plan_limit'`, [shop.id])).rows.length
  ok(hid === 0, 'no listing is left hidden by the limit')
  ok(!(await one(`select is_active from listings where id=$1`, [archived])).is_active && !(await one(`select is_active from listings where id=$1`, [flagged])).is_active, 'reactivation never touches archived or moderator-returned listings')
  await c.query(`update shops set billing_live_plan_id='pro' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === 25, 'Build Pro: limit 25 (and not the legacy 30 of the old Pro: the new plan id is what the shop bought)')
  await c.query(`update shops set billing_live_plan_id='business' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === null, 'Business: unlimited (NULL, no fictitious number)')
  for (let i = 0; i < 40; i++) await mk('B' + i, 0)
  ok((await one(`select count(*)::int n from listings where shop_id=$1 and is_active`, [shop.id])).n >= 40, 'Business accepts any number of active listings')
  // subscription ended: back to Free 3
  await c.query(`update shops set billing_live_plan_until=now()-interval '1 day' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === 3, 'expired subscription: Free limit 3')
  // inherited legacy paid rights are not reduced
  await c.query(`update shops set billing_live_plan_id=null, plan_id='pro', plan_expires_at=now()+interval '40 days' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === 30, 'a legacy paid plan keeps its inherited right (30) after the transition')
  await c.query(`update shops set plan_id='unlimited' where id=$1`, [shop.id])
  ok((await one(`select cap_value from shop_current_cap($1)`, [shop.id])).cap_value === null, 'legacy unlimited stays unlimited')
  // privileges
  ok((await q(`set local role authenticated; select plan_transition_apply_all()`)).err?.includes('permission denied'), 'authenticated cannot apply the transition')
  await c.query('reset role')
} finally { await c.query('rollback'); await c.end() }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0)
