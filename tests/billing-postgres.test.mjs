import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const file = name => new URL('../supabase/' + name, import.meta.url)
const schema = readFileSync(file('sandbox/004b.sql'), 'utf8').replace(/^\uFEFF/, '')
const baseline = ['001_initial', '003_stripe_billing', '005_stripe_connect', '007_requests',
  '011_order_phone', '012_order_items', '013_plan_starts_at', '015_credits_and_promotions']
const files = baseline.map(name => file('migrations/' + name + '.sql'))

test('Sandbox billing transactions on PostgreSQL', {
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
  await assert.rejects(db.exec(schema), /Expected empty Sandbox/)
  await db.exec("rollback; set printingbg.sandbox_account='acct_fixture';")
  await db.exec(schema)
  const { id: user } = await one("insert into auth.users(email) values('fixture.invalid') returning id")
  await t.test('authenticated clients cannot claim paid shops, card orders or webhook access', async () => {
    await db.exec(`grant usage on schema public to authenticated;
      grant insert on shops to authenticated;
      create or replace function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
      set role authenticated;`)
    try {
      await assert.rejects(one("insert into shops(owner_id,name,slug,plan_id) values($1,'Bypass','bad','business')",[user]),/Protected plan/)
      await assert.rejects(one("insert into orders(payment_method) values('card')"), /permission denied/)
      await assert.rejects(one("select apply_billing_event('a','evt','type',1,null,'{}')"),/permission denied/)
    } finally { await db.exec('reset role') }
  })
  const { id: shop } = await one("insert into shops(owner_id,name,slug,stripe_connect_account_id) values($1,'Maker','maker','acct_shop') returning id", [user])
  const listing = "insert into listings(shop_id,title,price) values($1,'widget',1.25) returning id"
  const { id } = await one(listing, [shop])
  await t.test('3 Free slots and transactional reactivation limits, no hiding on downgrade', async () => {
    await one(listing, [shop])
    await one(listing, [shop])
    await assert.rejects(one(listing, [shop]), /лимит/)
    await db.exec("update shops set plan_id='business'")
    const extra = await one(listing, [shop])
    await db.exec("update shops set plan_id='free'")
    assert.equal((await one('select count(*)::int as n from listings where is_active')).n, 4)
    await one("update listings set is_active=false where id=$1", [extra.id])
    await assert.rejects(one("update listings set is_active=true where id=$1", [extra.id]), /лимит/)
    assert.equal((await one("select max_listings from plans where id='pro'")).max_listings,25)
    assert.equal((await one("select max_listings from plans where id='business'")).max_listings,null)
    assert.equal((await one('select min(fee_bps) as fee from plans')).fee,1000)
    assert.equal((await one("select has_table_privilege('authenticated','billing_checkouts','select') as ok")).ok,false)
  })
  const apply = (ref, event, data, account = 'acct_fixture', created = 10) =>
    db.query("select apply_billing_event($1,$2,'test',$3,$4,$5)", [account,event,created,ref,{ currency:'eur', ...data }])
  await t.test('replay, scope, rollback, credits and cumulative refund snapshots', async () => {
    const { id: ref } = await one(`insert into billing_checkouts(user_id,shop_id,kind,account_id,amount,fee,payload,session_id)
      values($1,$2,'order_payment','acct_shop',250,25,$3,'cs_order') returning id`,
    [user,shop,{unit:125,quantity:2,listing_id:id,title:'widget',needs_invoice:false}])
    const paid = { session:'cs_order', amount:250, fee:25, intent:'pi_fixture', charge:'ch_fixture', action:'pay' }
    await assert.rejects(apply(ref,'e1',paid), /Invalid billing/)
    await assert.rejects(apply(ref,'e1',{...paid, fee:1},'acct_shop'), /Unverified/)
    await apply(ref,'e0',{...paid,action:'observe'},'acct_shop')
    assert.equal((await one('select count(*)::int as n from orders')).n,0)
    for (const event of ['e1','e1','e2']) await apply(ref,event,paid,'acct_shop')
    assert.equal((await one('select count(*)::int as n from order_items')).n,1)
    assert.equal(Number((await one('select platform_fee from orders')).platform_fee),0.25)
    for (const n of [100,250,10]) await apply(ref,'r'+n,{...paid,action:'observe',object_id:'ch_fixture',refunded:n},'acct_shop',n)
    assert.equal((await one('select snapshot from billing_objects')).snapshot.refunded,250)
    const credit = await one(`insert into billing_checkouts(user_id,shop_id,kind,amount,payload,session_id)
      values($1,$2,'credits_topup',500,'{"credits":500}','cs_credit') returning id`,[user,shop])
    for (const e of ['top1','top2']) await apply(credit.id,e,{...paid,amount:500,fee:0,session:'cs_credit',intent:'pi_credit',charge:'ch_credit'})
    assert.equal((await one('select balance from credit_balances')).balance,500)
  })
  await t.test('paid creation, unique reservation, renewal failure, recovery and termination', async () => {
    const { id: owner } = await one("insert into auth.users(email) values('owner.invalid') returning id")
    const create = `insert into billing_checkouts(user_id,kind,plan_id,amount,payload,session_id,price_id,customer)
      values($1,'subscription','pro',990,'{"name":"Sample","slug":"sample"}',$2,'price_test','cus_test') returning id`
    const { id: ref } = await one(create,[owner,'cs_sub'])
    await assert.rejects(one(create,[owner,'cs_sub2']),/duplicate key/)
    await assert.rejects(one("insert into shops(owner_id,name,slug) values($1,'Conflict','x')",[owner]),/Pending checkout/)
    const until = Math.ceil(Date.now()/1000)+3600
    const data = { session:'cs_sub', subscription:'sub_test', customer:'cus_test', price:'price_test',amount:990, action:'activate', until }
    const plan = () => one("select plan_id,extract(epoch from plan_expires_at)::int as until from shops where owner_id=$1",[owner])
    await apply(ref,'s1',data)
    assert.equal((await plan()).plan_id,'pro')
    await assert.rejects(one("update shops set plan_id='free' where owner_id=$1",[owner]),/Active subscription/)
    await apply(ref,'s2',{...data,action:'delinquent',until:until+100})
    assert.equal((await plan()).until,until)
    await apply(ref,'s3',{...data,until:until+200})
    assert.equal((await plan()).until,until+200)
    await apply(ref,'s4',{...data,action:'cancel'})
    await apply(ref,'s5',data)
    assert.equal((await plan()).plan_id,'free')
  })
  await t.test('stock reservations block the last unit, expire once and consume paid stock once', async () => {
    await db.exec(readFileSync(file('sandbox/004b-stock.sql'), 'utf8'))
    await db.exec(readFileSync(file('sandbox/004b-order-experience.sql'), 'utf8'))
    const stocked = await one("insert into listings(shop_id,title,price,quantity,is_active) values($1,'last unit',1.25,1,false) returning id",[shop])
    await one("update shops set plan_id='business' where id=$1",[shop])
    await one("update listings set is_active=true where id=$1",[stocked.id])
    const sql = `insert into billing_checkouts(user_id,shop_id,kind,account_id,amount,fee,payload,session_id)
      values($1,$2,'order_payment','acct_shop',125,13,$3,$4) returning id`
    const reserve = session => one(sql,[user,shop,{unit:125,quantity:1,listing_id:stocked.id,title:'last unit',needs_invoice:false},session])
    const first = await reserve('cs_last_1')
    await assert.rejects(reserve('cs_last_2'),/Stock or price unavailable/)
    await assert.rejects(one('update listings set quantity=0 where id=$1',[stocked.id]),/active Checkout reservations/)
    const event = {session:'cs_last_1',amount:125,fee:13,intent:'pi_last_1',charge:'ch_last_1'}
    await apply(first.id,'expire_stock',{...event,action:'expired'},'acct_shop')
    await apply(first.id,'expire_stock',{...event,action:'expired'},'acct_shop')
    assert.equal((await one('select quantity from listings where id=$1',[stocked.id])).quantity,1)
    const second = await reserve('cs_last_2')
    await assert.rejects(apply(first.id,'late_stock',{...event,action:'pay'},'acct_shop'),/requires reconciliation/)
    for(const id of ['pay_stock','pay_stock','pay_stock_2']){
      await apply(second.id,id,{...event,session:'cs_last_2',intent:'pi_last_2',charge:'ch_last_2',action:'pay'},'acct_shop')
    }
    assert.equal((await one('select quantity from listings where id=$1',[stocked.id])).quantity,0)
    assert.equal((await one("select count(*)::int as n from orders where stripe_payment_intent_id='pi_last_2'")).n,1)
    await assert.rejects(reserve('cs_last_3'),/Stock or price unavailable/)
    const card = await one("select id from orders where stripe_payment_intent_id='pi_last_2'")
    assert.equal((await one('select count(*)::int as n from order_notifications where order_id=$1',[card.id])).n,2)
    assert.equal((await one("select has_column_privilege('authenticated','public.order_notifications','recipient_id','UPDATE') as can")).can,false)
    await db.exec(readFileSync(file('sandbox/004b-email-outbox.sql'),'utf8'))
    const queued=(await db.query('select * from claim_order_emails(20)')).rows
    const notification=queued.find(row=>row.order_id===card.id&&row.audience==='buyer')
    assert.ok(notification)
    assert.equal(notification.payload.orderId,card.id)
    assert.equal((await one('select count(*)::int as n from claim_order_emails(20)')).n,0)
    const finish='select finish_order_email($1,$2,$3,$4) as ok'
    assert.equal((await one(finish,[card.id,'buyer','97ae1673-533b-4847-a5c6-7dc7cf01f00f','test_sent'])).ok,false)
    assert.equal((await one(finish,[card.id,'buyer',notification.lease,'retry'])).ok,true)
    await one("update order_notifications set email_next_attempt_at=now() where order_id=$1 and audience='buyer'",[card.id])
    const retry=await one('select * from claim_order_emails(1)')
    assert.notEqual(retry.lease,notification.lease)
    assert.deepEqual(retry.payload,notification.payload)
    assert.equal((await one(finish,[card.id,'buyer',retry.lease,'test_sent'])).ok,true)
    assert.equal((await one("select email_state from order_notifications where order_id=$1 and audience='buyer'",[card.id])).email_state,'test_sent')
    const turnover=await one('select * from confirmed_card_turnover($1,$2)',[shop,user])
    assert.equal(Number(turnover.total),375)
    const offline = await one("insert into listings(shop_id,title,price,quantity) values($1,'offline',1.25,1) returning id",[shop])
    const args = [{shop_id:shop,buyer_id:user,listing_id:offline.id,listing_title:'offline',listing_price:1.25,
      quantity:1,total_amount:1.25,payment_method:'cod'},
    JSON.stringify([{listing_id:offline.id,listing_title:'offline',listing_price:1.25,quantity:1}]),
    '594247a9-8151-43b6-9e80-345e2aa35066','1'.repeat(64)]
    const rpc = 'select (create_offline_order_once($1,$2,$3,$4)).id'
    const original = await one(rpc,args)
    assert.equal((await one(rpc,args)).id,original.id)
    assert.equal((await one('select quantity from listings where id=$1',[offline.id])).quantity,0)
    await assert.rejects(one(rpc,[...args.slice(0,3),'2'.repeat(64)]),/another request/)

  })

})
