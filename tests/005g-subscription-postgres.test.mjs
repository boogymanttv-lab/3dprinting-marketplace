import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Mission 005G: the Production billing functions (004c-01) together with the 005g catalog, limit and transition SQL, on a synthetic PostgreSQL
// baseline. It drives apply_billing_event exactly as the webhook does and checks what each plan really entitles: initial subscription, renewal,
// failed payment and recovery, cancel at period end, expiry, duplicate and late events, no change of entitlement from a redirect, the final
// limits, the grace period (not started by the migration) and the protected hidden-state marker.
const file = name => new URL('../supabase/' + name, import.meta.url)
const baseline = ['001_initial', '003_stripe_billing', '004_admin_and_lifecycle', '005_stripe_connect', '007_requests',
  '011_order_phone', '012_order_items', '013_plan_starts_at', '015_credits_and_promotions']
const files = baseline.map(name => file('migrations/' + name + '.sql'))

test('005G subscription entitlements on a Production-faithful PostgreSQL baseline', {
  skip: files.every(f => existsSync(f)) ? false : 'requires the project’s private baseline migrations',
}, async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const one = async (q, args) => (await db.query(q, args)).rows[0]
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create table auth.users(id uuid primary key default gen_random_uuid(),email text, raw_user_meta_data jsonb);
    create function uuid_generate_v4() returns uuid language sql as $$select gen_random_uuid()$$;`)
  for (const f of files) await db.exec(readFileSync(f, 'utf8').replace(/^create extension .*$/gmi, ''))
  // Production's state before 005G: legacy plan limits and one free shop with 6 active listings
  await db.exec("update plans set max_listings=10 where id='free'; update plans set max_listings=30 where id='pro'; update plans set max_listings=60 where id='business'")
  await db.exec(`set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm'; set printingbg.live_account='acct_fixture';`)
  const prod = n => readFileSync(file('production/' + n + '.sql'), 'utf8')
  for (const n of ['004c-01-live-billing', '004c-02-stock-and-notifications', '004c-03-email-and-finance', '004c-17-protect-listing-entitlements', '005e-03-protect-listing-moderation',
    '005f-01-listing-archive', '005g-01-plan-catalog', '005g-02-listing-states-and-limits', '005g-03-plan-notification-delivery']) {
    try { await db.exec(prod(n)) } catch (e) { throw new Error(n + ': ' + e.message) }
  }

  // PostgREST embeds (`shop:shops!inner(...)`) break with PGRST201 if a new junction-like table (primary key made of foreign keys to both
  // listings and shops) appears: the 005g tables must not create one.
  const junctions = await db.query(`select c.conrelid::regclass::text t from pg_constraint c
    where c.contype='p' and exists (select 1 from pg_constraint f where f.conrelid=c.conrelid and f.contype='f' and f.confrelid='public.listings'::regclass and f.conkey <@ c.conkey)
      and exists (select 1 from pg_constraint f where f.conrelid=c.conrelid and f.contype='f' and f.confrelid='public.shops'::regclass and f.conkey <@ c.conkey)`)
  assert.deepEqual(junctions.rows, [], 'no many-to-many path between listings and shops was introduced')

  const { id: seller } = await one("insert into auth.users(email) values('seller@fixture.invalid') returning id")
  const { id: other } = await one("insert into auth.users(email) values('other@fixture.invalid') returning id")
  const { id: shop } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,'S','s','free') returning id", [seller])
  const { id: shop2 } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,'S2','s2','free') returning id", [other])
  const mk = async (sid, n, ageDays, active = true) => (await one(
    `insert into listings(shop_id,title,price,quantity,currency,is_active,created_at) values($1,$2,5,3,'EUR',$3,now()-($4||' days')::interval) returning id`,
    [sid, n, active, String(ageDays)])).id
  const ids = []; for (let i = 0; i < 6; i++) ids.push(await mk(shop, 'L' + i, 10 - i))
  const cap = async sid => (await one('select cap_value from shop_current_cap($1)', [sid])).cap_value
  const future = async sid => (await one('select cap_value from shop_future_cap($1)', [sid])).cap_value
  const active = async sid => (await one('select count(*)::int n from listings where shop_id=$1 and is_active', [sid])).n

  // --- compatibility with the CURRENT public code (it writes listings directly as the seller, knows nothing about 005G)
  const { id: shop3 } = await one("insert into shops(owner_id,name,slug,plan_id) values($1,'Old code','oldcode','free') returning id", [(await one("insert into auth.users(email) values('old@fixture.invalid') returning id")).id])
  const oldOwner = (await one('select owner_id o from shops where id=$1', [shop3])).o
  await db.exec(`grant usage on schema public to authenticated; grant select,insert,update,delete on listings to authenticated; grant select on shops, profiles, plans to authenticated;
    create or replace function auth.uid() returns uuid language sql as $$select '${oldOwner}'::uuid$$; set role authenticated;`)
  try {
    const mine = []
    for (let i = 0; i < 10; i++) mine.push((await one("insert into listings(shop_id,title,price,quantity,currency,is_active) values($1,$2,5,3,'EUR',true) returning id", [shop3, 'O' + i])).id)
    await assert.rejects(one("insert into listings(shop_id,title,price,quantity,currency,is_active) values($1,'O10',5,3,'EUR',true)", [shop3]), /лимит/)
    await one("update listings set title='edited', price=6 where id=$1", [mine[0]])
    assert.equal((await one('select title t from listings where id=$1', [mine[0]])).t, 'edited', 'editing an active listing at the limit works')
    await one("update listings set is_active=false, archived_at=now() where id=$1", [mine[1]])
    assert.equal((await one('select count(*)::int n from listings where shop_id=$1 and is_active', [shop3])).n, 9, 'archiving frees a slot')
    await one("insert into listings(shop_id,title,price,quantity,currency,is_active) values($1,'O-new',5,3,'EUR',true)", [shop3])
    await assert.rejects(one("update listings set is_active=true, archived_at=null where id=$1", [mine[1]]), /лимит/)
    await one("update listings set is_active=false where id=$1", [mine[2]])
    await one("update listings set is_active=true, archived_at=null where id=$1", [mine[1]])
    assert.equal((await one('select count(*)::int n from listings where shop_id=$1 and is_active', [shop3])).n, 10, 'restore within the limit works')
    await one("delete from listings where id=$1", [mine[3]])
    await assert.rejects(one("update listings set moderation_status='flagged' where id=$1", [mine[4]]), /Protected listing moderation/)
    await assert.rejects(one("update listings set is_request_order=true where id=$1", [mine[4]]), /Protected listing entitlements/)
  } finally { await db.exec('reset role') }

  // --- the catalog and the migration's promises
  assert.deepEqual((await db.query('select id,amount,max_listings,approved from billing_live_offers order by amount')).rows,
    [{ id: 'free', amount: 0, max_listings: 3, approved: false }, { id: 'build', amount: 499, max_listings: 10, approved: false },
     { id: 'pro', amount: 990, max_listings: 25, approved: false }, { id: 'business', amount: 2490, max_listings: null, approved: false }])
  assert.equal((await one('select plan_transition_phase() p')).p, 'not_started')
  assert.equal(await cap(shop), 10, 'before the transition every shop keeps its present limit')
  assert.equal(await future(shop), 3)
  assert.equal(await active(shop), 6, 'applying the SQL hid nothing')

  // --- subscription checkouts for the three paid plans
  const session = () => 'cs_live_' + Math.random().toString(36).slice(2)
  const checkout = async (plan, price, amount, sid = shop, user = seller, customer = 'cus_1') => {
    const s = session()
    const { id } = await one(`insert into billing_checkouts(user_id,shop_id,kind,customer,plan_id,price_id,amount,payload,session_id)
      values($1,$2,'subscription',$3,$4,$5,$6,'{}',$7) returning id`, [user, sid, customer, plan, price, amount, s])
    return { id, s, plan, price, amount, customer }
  }
  const until = days => Math.ceil(Date.now() / 1000) + days * 86400
  let evt = 0
  const send = (c, sub, over, created = ++evt + 100) => one('select apply_billing_event($1,$2,$3,$4,$5,$6)',
    ['acct_fixture', over.event ?? 'evt_' + Math.random().toString(36).slice(2), 'test', created, c.id,
      { session: c.s, action: 'activate', currency: 'eur', amount: c.amount, price: c.price, subscription: sub, customer: c.customer, status: 'active', until: until(30), ...over }])

  // the redirect after Checkout is not an event: a pending checkout entitles nothing
  const pending = await checkout('build', 'price_build', 499)
  assert.equal(await cap(shop), 10)
  assert.equal((await one('select billing_live_plan_id p from shops where id=$1', [shop])).p, null, 'a pending checkout changes no entitlement')
  assert.equal((await one('select state from billing_checkouts where id=$1', [pending.id])).state, 'pending')
  await send(pending, 'sub_build', { action: 'observe' })
  assert.equal((await one('select billing_live_plan_id p from shops where id=$1', [shop])).p, null, 'an observed event changes no entitlement')

  // a delinquent first invoice does not entitle either
  await send(pending, 'sub_build', { action: 'delinquent', status: 'incomplete' })
  assert.equal((await one('select billing_live_plan_id p from shops where id=$1', [shop])).p, null)

  // initial payment confirmed: Build is active
  await send(pending, 'sub_build', {}, 200)
  assert.deepEqual(await one('select billing_live_plan_id p, stripe_live_subscription_id s from shops where id=$1', [shop]), { p: 'build', s: 'sub_build' })
  assert.equal(await cap(shop), 10, 'Build = 10; the legacy 10 is not lowered')
  assert.equal(await future(shop), 10)

  // duplicate event: nothing changes and nothing breaks
  await send(pending, 'sub_build', { event: 'evt_dup', until: until(30) }, 201)
  const before = await one('select billing_live_plan_until u from shops where id=$1', [shop])
  await send(pending, 'sub_build', { event: 'evt_dup', until: until(60) }, 201)
  assert.deepEqual(await one('select billing_live_plan_until u from shops where id=$1', [shop]), before, 'the same event id is applied once')

  // renewal extends the term, never shortens it (a late older invoice cannot move it back)
  await send(pending, 'sub_build', { until: until(60) }, 300)
  const renewed = await one('select billing_live_plan_until u from shops where id=$1', [shop])
  await send(pending, 'sub_build', { until: until(35) }, 250)
  assert.deepEqual(await one('select billing_live_plan_until u from shops where id=$1', [shop]), renewed, 'a late, older event cannot shorten the paid term')

  // failed renewal: delinquent keeps the paid term (no instant loss), recovery activates again
  await send(pending, 'sub_build', { action: 'delinquent', status: 'past_due' }, 400)
  assert.deepEqual(await one('select billing_live_plan_until u from shops where id=$1', [shop]), renewed)
  assert.equal((await one('select billing_status s from billing_checkouts where id=$1', [pending.id])).s, 'past_due')
  await send(pending, 'sub_build', { until: until(90) }, 500)
  assert.equal((await one('select billing_status s from billing_checkouts where id=$1', [pending.id])).s, 'active', 'recovery after a failed payment')

  // a second subscription on a shop with an active one is refused (no double billing); upgrade = cancel at period end, then buy the higher plan
  const rival = await checkout('pro', 'price_pro', 990, shop, seller, 'cus_1').catch(e => e)
  assert.ok(rival instanceof Error, 'a user cannot hold two pending/paid subscription checkouts')

  // cancel: the subscription ends, rights fall back (Free final limit applies once enforced; legacy 10 before)
  await send(pending, 'sub_build', { action: 'cancel', status: 'canceled' }, 600)
  assert.deepEqual(await one('select billing_live_plan_id p, stripe_live_subscription_id s, billing_live_plan_until u from shops where id=$1', [shop]).then(r => [r.s, r.u]), [null, null])
  assert.equal((await one('select state from billing_checkouts where id=$1', [pending.id])).state, 'canceled')

  // Build Pro and Business after the previous one ended
  const pro = await checkout('pro', 'price_pro', 990)
  await send(pro, 'sub_pro', {}, 700)
  assert.equal(await cap(shop), 25, 'Build Pro = 25')
  await send(pro, 'sub_pro', { action: 'cancel', status: 'canceled' }, 800)
  const biz = await checkout('business', 'price_biz', 2490)
  await send(biz, 'sub_biz', {}, 900)
  assert.equal(await cap(shop), null, 'Business is unlimited (NULL, no invented number)')
  for (let i = 0; i < 40; i++) await mk(shop, 'B' + i, 1) // 46 active listings: the trigger accepts them all
  assert.equal(await active(shop), 46)

  // expiry: the term has ended without a cancel event; entitlement stops by itself
  await db.exec(`update shops set billing_live_plan_until = now() - interval '1 minute' where id='${shop}'`)
  assert.equal(await cap(shop), 10, 'after expiry the legacy right (10) is back; nothing is deleted')
  assert.equal(await active(shop), 46, 'expiry hides nothing before the transition is enforced')

  // --- the transition: not started by the migration, started only by a super_admin, one grace period
  const { id: admin } = await one("insert into auth.users(email) values('admin@fixture.invalid') returning id")
  await db.exec(`insert into profiles(id,email,role) values('${admin}','admin@fixture.invalid','super_admin') on conflict (id) do update set role='super_admin'`)
  assert.equal((await one('select plan_transition_phase() p')).p, 'not_started')
  await assert.rejects(one('select plan_transition_start($1,30)', [seller]), /super_admin/)
  const started = (await one('select plan_transition_start($1,30) r', [admin])).r
  assert.equal(started.started, true)
  assert.equal((await one('select plan_transition_phase() p')).p, 'grace')
  assert.equal(await cap(shop2), 10, 'during the grace period the present limit stays')
  await assert.rejects(one('select plan_transition_start($1,30)', [admin]), /already started/)
  assert.equal((await one("select count(*)::int n from plan_notifications where kind='grace_started'")).n, (await one('select count(*)::int n from shops')).n, 'one notification per shop')

  // after the end date the final limits apply: shop2 (Free) -> 3, the 6 listings of shop... use shop2 to check hiding
  for (let i = 0; i < 6; i++) await mk(shop2, 'M' + i, 10 - i)
  await db.exec("update plan_transition set started_at = now() - interval '31 days'")
  assert.equal((await one('select plan_transition_phase() p')).p, 'enforced')
  assert.equal(await cap(shop2), 3, 'Free = 3 after the grace period')
  assert.equal((await one('select plan_transition_apply($1) n', [shop2])).n, 3, 'exactly the 3 oldest are hidden')
  assert.equal((await one('select count(*)::int n from listings where shop_id=$1 and hidden_reason=$$plan_limit$$ and not is_active', [shop2])).n, 3)
  assert.equal((await one('select count(*)::int n from listings where shop_id=$1', [shop2])).n, 6, 'nothing deleted')
  assert.equal((await one('select plan_transition_apply($1) n', [shop2])).n, 0, 'idempotent')

  // direct writes cannot exceed the limit, whoever the caller is
  const hidden = (await one('select id from listings where shop_id=$1 and not is_active limit 1', [shop2])).id
  await assert.rejects(one('update listings set is_active=true, hidden_reason=null where id=$1', [hidden]), /лимит/)
  await assert.rejects(mk(shop2, 'extra', 0), /лимит/)

  // the seller's own API (authenticated role) cannot rewrite the hidden-state marker
  await db.exec(`reset role; grant usage on schema public to authenticated; grant select,update on listings to authenticated; grant select on shops, profiles to authenticated;
    create or replace function auth.uid() returns uuid language sql as $$select '${other}'::uuid$$; set role authenticated;`)
  try {
    await assert.rejects(one("update listings set hidden_reason=null where id=$1", [hidden]), /Protected listing state/)
    await assert.rejects(one("update listings set hidden_reason='plan_limit' where id=$1", [(await one('select id from listings where shop_id=$1 and is_active limit 1', [shop2])).id]), /Protected listing state/)
  } finally { await db.exec('reset role') }

  // upgrade after the limit was applied: the seller buys Build and re-activates the hidden ones up to the new limit
  await db.exec(`update shops set billing_live_plan_id='build', stripe_live_subscription_id='sub_x', billing_live_plan_until=now()+interval '20 days' where id='${shop2}'`)
  assert.equal(await cap(shop2), 10)
  assert.equal((await one('select plan_transition_reactivate($1) n', [shop2])).n, 3, 'all three hidden listings return (6 <= 10)')
  assert.equal(await active(shop2), 6)
})
