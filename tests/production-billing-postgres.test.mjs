import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const file = name => new URL('../supabase/' + name, import.meta.url)
const baseline = ['001_initial', '003_stripe_billing', '005_stripe_connect', '007_requests',
  '011_order_phone', '012_order_items', '013_plan_starts_at', '015_credits_and_promotions']
const files = baseline.map(name => file('migrations/' + name + '.sql'))

test('Production additions on a populated synthetic PostgreSQL baseline', {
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
  for (const f of files) {
    await db.exec(readFileSync(f, 'utf8').replace(/^create extension .*$/gmi, ''))
  }
  const { id: seller } = await one("insert into auth.users(email) values('seller@fixture.invalid') returning id")
  const { id: buyer } = await one("insert into auth.users(email) values('buyer@fixture.invalid') returning id")
  const { id: shop } = await one(`insert into shops(owner_id,name,slug,plan_id,stripe_connect_account_id,stripe_subscription_id)
    values($1,'Legacy','legacy','pro','acct_legacymerchant','sub_legacy') returning id`,[seller])
  const { id: listing } = await one("insert into listings(shop_id,title,price,quantity,currency) values($1,'Widget',25,2,'EUR') returning id",[shop])
  const { id: historic } = await one(`insert into orders(shop_id,buyer_id,listing_id,listing_title,listing_price,quantity,total_amount,
    payment_method,stripe_payment_intent_id,status) values($1,$2,$3,'Historic',25,1,25,'card','pi_legacy','new') returning id`,[shop,buyer,listing])
  const existing = await one(`select (select jsonb_agg(to_jsonb(p) order by p.id) from plans p) as plans,
    (select count(*) from profiles) as profiles, (select count(*) from orders) as orders,
    (select array_agg(id order by id) from listings where is_active) as listings`)
  const files004c = ['01-live-billing','02-stock-and-notifications','03-email-and-finance','04-legacy-card-continuity'].map(part =>
    readFileSync(file('production/004c-' + part + '.sql'),'utf8'))
  await assert.rejects(db.exec(files004c[0]), /Expected verified Production/)
  await db.exec(`rollback; set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
    set printingbg.live_account='acct_fixture'; set printingbg.legacy_account='acct_fixture';`)
  await assert.rejects(db.exec(files004c[0]), /Expected verified Production/)
  await db.exec("rollback; set printingbg.legacy_account='acct_legacy';")
  for (const sql of files004c) await db.exec(sql)

  assert.deepEqual(await one(`select (select jsonb_agg(to_jsonb(p) order by p.id) from plans p) as plans,
    (select count(*) from profiles) as profiles, (select count(*) from orders) as orders,
    (select array_agg(id order by id) from listings where is_active) as listings`), existing)
  assert.deepEqual(await one(`select stripe_connect_account_id,stripe_subscription_id,stripe_live_connect_account_id from shops`),
    { stripe_connect_account_id:'acct_legacymerchant',stripe_subscription_id:'sub_legacy',stripe_live_connect_account_id:null })
  assert.equal((await one('select count(*)::int as n from order_notifications')).n,0)
  assert.equal((await one('select count(*)::int as n from billing_live_offers where approved')).n,0)
  assert.equal((await one("select has_table_privilege('authenticated','billing_checkouts','select') as ok")).ok,false)
  assert.equal((await one("select has_function_privilege('anon','claim_order_emails(integer)','execute') as ok")).ok,false)

  await one("update shops set stripe_live_connect_account_id='acct_livefixture' where id=$1",[shop])
  const draft = { listing_id:listing, title:'Widget', unit:2500, quantity:1, needs_invoice:false }
  const insert = `insert into billing_checkouts(user_id,shop_id,kind,account_id,amount,fee,payload,session_id,attempt)
    values($1,$2,'order_payment','acct_livefixture',2500,250,$3,$4,gen_random_uuid()) returning id`
  await assert.rejects(one(insert,[buyer,shop,draft,'cs_test_fixture']),/billing_checkouts_session_id_check/)
  const session = 'cs_live_fixture'
  const { id: ref } = await one(insert,[buyer,shop,draft,session])
  await db.exec('set role service_role')
  const paid = { session, action:'pay', intent:'pi_fixture', charge:'ch_fixture', currency:'eur', amount:2500, fee:250 }
  const apply = (account,event,snapshot) =>
    one("select apply_billing_event($1,$2,'test',20,$3,$4)",[account,event,ref,snapshot])
  await assert.rejects(apply('acct_legacymerchant','wrong',paid), /Invalid billing binding/)
  await assert.rejects(apply('acct_livefixture','evt_wrong_intent',{ ...paid,intent:'pi_legacy' }),/already belongs to legacy/)
  await apply('acct_livefixture','evt_paid',paid)
  await apply('acct_livefixture','evt_paid',paid)
  assert.equal((await one('select quantity from listings where id=$1',[listing])).quantity,1)
  assert.equal((await one("select count(*)::int as n from orders where stripe_v2_order and status='new'")).n,1)
  assert.equal((await one('select count(*)::int as n from order_notifications')).n,2)
  assert.equal((await one('select stripe_v2_order from orders where id=$1',[historic])).stripe_v2_order,false)
  await apply('acct_livefixture','evt_refund',{ ...paid, action:'observe', refunded:500, object_id:'ch_fixture' })
  assert.equal((await one("select snapshot->>'refunded' as refund from billing_objects")).refund,'500')
  assert.equal(Number((await one('select * from confirmed_card_turnover($1,$2)',[shop,seller])).total),2500)
  const { id: subRef } = await one(`insert into billing_checkouts(user_id,shop_id,kind,customer,plan_id,price_id,amount,payload,session_id)
    values($1,$2,'subscription','cus_fixture','business','price_fixture',2490,'{}','cs_live_subscription') returning id`,[seller,shop])
  const sub = { session:'cs_live_subscription',action:'activate',currency:'eur',amount:2490,price:'price_fixture',
    subscription:'sub_livefixture',customer:'cus_fixture',status:'active',until:Math.ceil(Date.now()/1000)+86400 }
  await one("select apply_billing_event('acct_fixture','evt_sub','test',21,$1,$2)",[subRef,sub])
  assert.equal((await one('select max_listings from live_listing_cap($1)',[shop])).max_listings,null)
  await one("select apply_billing_event('acct_fixture','evt_cancel','test',22,$1,$2)",[subRef,{...sub,action:'cancel'}])
  assert.deepEqual(await one("select plan_id, stripe_subscription_id, stripe_live_subscription_id from shops"),
    { plan_id:'pro',stripe_subscription_id:'sub_legacy',stripe_live_subscription_id:null })
  assert.equal((await one('select is_active from listings where id=$1',[listing])).is_active,true)
  const order = { shop_id:shop,buyer_id:buyer,listing_id:listing,listing_title:'Widget',listing_price:25,
    quantity:1,total_amount:25,payment_method:'cod',needs_invoice:false }
  const legacyOrder = { ...order, platform_fee:2.5,seller_amount:22.5 }
  const receive = (intent) => one('select apply_legacy_card_order($1,$2) as id',[intent,legacyOrder])
  assert.ok((await receive('pi_backlog')).id)
  assert.equal((await receive('pi_backlog')).id,null)
  assert.equal((await receive('pi_legacy')).id,null)
  assert.equal((await receive('pi_fixture')).id,null)
  assert.equal((await one('select quantity from listings where id=$1',[listing])).quantity,1)
  assert.equal((await one('select count(*)::int as n from order_notifications')).n,2)
  const item = { listing_id:listing,listing_title:'Widget',listing_price:25,quantity:1 }
  const offline = '11111111-1111-4111-8111-111111111111'
  const makeOffline = (hash = 'a'.repeat(64)) => one(
    'select id from create_offline_order_once($1,$2,$3,$4)',[order,JSON.stringify([item]),offline,hash])
  assert.deepEqual(await makeOffline(),await makeOffline())
  assert.equal((await one('select quantity from listings where id=$1',[listing])).quantity,0)
  await assert.rejects(makeOffline('b'.repeat(64)),/Attempt belongs to another request/)
  assert.equal((await one("select count(*)::int as n from orders where offline_attempt is not null")).n,1)
  await db.exec('reset role')
  await db.exec(`grant usage on schema public to authenticated;
    grant insert on shops to authenticated;
    create or replace function auth.uid() returns uuid language sql as $$select '${buyer}'::uuid$$;
    set role authenticated;`)
  try {
    await assert.rejects(one("insert into shops(owner_id,name,slug,stripe_live_connect_account_id) values($1,'Bypass','no','acct_fake')",[buyer]),
      /Protected Live shop billing/)
    assert.equal((await one('select count(*)::int as n from live_listing_cap($1)',[shop])).n,0)
  } finally { await db.exec('reset role') }

  await t.test('deployed security offline writer and future billing triggers have one stock debit', async () => {
    await db.exec(readFileSync(file('production/004c-13-authoritative-offline-order.sql'), 'utf8'))
    await db.exec('grant usage on schema public to service_role; grant select on public.shops,public.request_offers,public.requests to service_role; grant select,update on public.listings to service_role; grant select,insert on public.orders,public.order_items to service_role;')
    const { id: combinedListing } = await one(
      "insert into listings(shop_id,title,price,quantity,currency) values($1,'Combined test',25,2,'EUR') returning id",
      [shop])
    const combinedDraft = { listing_id: combinedListing, title: 'Combined test', unit: 2500, quantity: 1 }
    await one(insert, [buyer, shop, combinedDraft, 'cs_live_combined_hold'])
    const combinedOrder = { ...order, listing_id: combinedListing }
    const combinedItem = { listing_id: combinedListing, listing_title: 'Combined test', listing_price: 25 }
    const place = (quantity, attempt) => one('select order_id,created from place_verified_offline_order($1,$2,$3,$4)',
      [combinedOrder, JSON.stringify([{ ...combinedItem, quantity }]), attempt, 'c'.repeat(64)])
    const attempt = '22222222-2222-4222-8222-222222222222'
    await db.exec('set role service_role')
    try {
      await assert.rejects(place(2, attempt), /Quantity includes active Checkout reservations/)
      assert.equal((await one('select quantity from listings where id=$1', [combinedListing])).quantity, 2)
      const created = await place(1, attempt)
      const replay = await place(1, attempt)
      assert.equal(created.created, true)
      assert.deepEqual(replay, { order_id: created.order_id, created: false })
      assert.equal((await one('select quantity from listings where id=$1', [combinedListing])).quantity, 1)
      assert.equal((await one('select billing_stock_managed as managed from orders where id=$1', [created.order_id])).managed, false)
      assert.equal((await one('select count(*)::int as n from order_items where order_id=$1', [created.order_id])).n, 1)
    } finally { await db.exec('reset role') }
    assert.equal(Number((await one('select billing_stock_held($1) as held', [combinedListing])).held), 1)
  })
})
