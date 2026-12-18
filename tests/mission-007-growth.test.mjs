import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('growth migrations, RLS, referrals, views and communication queues', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth,public to anon,authenticated,service_role;
      create table auth.users(id uuid primary key, email text, created_at timestamptz default now(), email_confirmed_at timestamptz default now(), deleted_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table public.shops(id uuid primary key, owner_id uuid, is_active boolean, created_at timestamptz default now());
      create table public.categories(id uuid primary key, slug text);
      create table public.listings(id uuid primary key, shop_id uuid, category_id uuid, title text, is_active boolean,
        is_request_order boolean, view_count integer, created_at timestamptz);
      create table public.orders(id uuid, buyer_id uuid, shop_id uuid, created_at timestamptz, completed_at timestamptz, status text, payment_method text);
      create table public.requests(id uuid, buyer_id uuid, created_at timestamptz, accepted_offer_id uuid);
      create table public.request_offers(id uuid, request_id uuid, shop_id uuid, status text, created_at timestamptz);
      create table public.billing_documents(doc_type text, status text, currency text, net_cents integer, issued_at timestamptz);
      create table public.commission_charges(currency text, charge_cents integer, refunded_cents integer, commission_cents integer, credited_cents integer, created_at timestamptz);
      create table public.ad_campaigns(id uuid, shop_id uuid);
      create table public.ad_daily_stats(campaign_id uuid, day date, impressions integer, clicks integer);
      create table public.test_queue(id uuid primary key default gen_random_uuid(), payload jsonb);
      create table public.email_direct_queue(id uuid primary key, state text, source text, next_attempt_at timestamptz, claimed_until timestamptz, created_at timestamptz, priority text, payload jsonb, attempts integer);
      create function public.email_direct_enqueue(text,text,jsonb,timestamptz) returns uuid language sql as $$
        insert into public.test_queue(payload) values($3) returning id $$;
    `)
    for (const file of ['007-01-growth.sql','007-02-growth-metrics.sql','007-03-consented-growth-views.sql','007-04-communications.sql','007-05-seller-growth.sql','007-06-service-queue-worker.sql']) {
      await db.exec(await readFile(new URL('../supabase/production/'+file, import.meta.url), 'utf8'))
    }
    const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222',
      shop='33333333-3333-4333-8333-333333333333', listing='44444444-4444-4444-8444-444444444444'
    await db.exec(`insert into auth.users(id,email) values ('${a}','a@example.invalid'),('${b}','b@example.invalid');
      insert into shops(id,owner_id,is_active) values('${shop}','${a}',true);
      insert into listings values('${listing}','${shop}',null,'PLA sample',true,false,0,now());`)
    const value = async sql => (await db.query(sql)).rows[0].v
    await db.exec(`select set_config('request.jwt.claim.sub','${a}',false); set role authenticated;`)
    const ref=await value('select growth_my_referral() v')
    assert.match(ref.code,/^[a-f0-9]{32}$/)
    assert.equal(await value(`select growth_claim_referral('${ref.code}') v`),false)
    await db.exec(`select set_config('request.jwt.claim.sub','${b}',false);`)
    assert.equal(await value(`select growth_claim_referral('${ref.code}') v`),true)
    assert.equal(await value(`select growth_claim_referral('${ref.code}') v`),false)
    await db.exec(`insert into shop_follows(user_id,shop_id,notifications_enabled) values ('${b}','${shop}',true);
      insert into saved_searches(user_id,query,category,notifications_enabled) values ('${b}','PLA','',true);`)
    await assert.rejects(db.exec(`insert into saved_searches(user_id,query) values ('${a}','other')`))
    await assert.rejects(db.query('select * from growth_referrals'))
    assert.equal((await db.query('select * from growth_recommendations()')).rows.length,1)
    await db.exec('reset role')
    assert.equal(await value(`select growth_record_view('${shop}','${listing}') v`),true)
    assert.equal(await value(`select growth_record_view('${shop}',null) v`),true)
    assert.equal(await value(`select view_count v from listings where id='${listing}'`),1)
    assert.equal((await value('select growth_admin_metrics(7) v'))['0'].registrations,2)
    assert.equal((await value(`select growth_seller_metrics('${shop}',7) v`)).listing_views,1)
    await assert.rejects(db.query('select growth_admin_metrics(8)'))
    const key='55555555-5555-4555-8555-555555555555'
    const call=`select admin_queue_service_notice('${key}','${a}','security_incident','Required security notice','all','{}','Notice','Body','<p>Body</p>') v`
    assert.equal((await value(call)).count,2)
    assert.equal((await value(call)).count,2)
    assert.equal(await value('select count(*)::int v from test_queue'),2)
    const noticeId=(await db.query('select id from service_notices')).rows[0].id
    await db.exec(`insert into email_direct_queue values ('66666666-6666-4666-8666-666666666666','pending','required_service_notice',now(),null,now(),'high','{}',0),('77777777-7777-4777-8777-777777777777','pending','other',now(),null,now(),'high','{}',0);
      update service_notice_recipients set queue_id='66666666-6666-4666-8666-666666666666' where notice_id='${noticeId}' and user_id='${a}';`)
    const claimed=await db.query('select * from growth_service_claim(10)')
    assert.equal(claimed.rows.length,1); assert.equal(claimed.rows[0].source,'required_service_notice')
    await db.exec('set role anon')
    await assert.rejects(db.query('select growth_my_referral()'))
    await assert.rejects(db.query('select * from platform_announcements'))
    await assert.rejects(db.query('select growth_admin_metrics(7)'))
    await assert.rejects(db.query('select * from growth_service_claim(1)'))
  } finally { await db.close() }
})
