import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('central contract selection excludes fixtures and preserves delivery gates', async () => {
  const db = new PGlite()
  const q = async (sql, args = []) => (await db.query(sql,args)).rows
  const migration = async name => readFile(new URL('../supabase/production/'+name,import.meta.url),'utf8')
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      set printingbg.test='yes';
      create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
      create table profiles(id uuid primary key, role text, is_deactivated boolean);
      create table plans(id text primary key,name text,price_monthly numeric,max_listings integer);
      create table billing_live_offers(id text primary key,amount integer,max_listings integer);
      create table shops(id uuid primary key,owner_id uuid,plan_id text,plan_expires_at timestamptz,plan_starts_at timestamptz,
        billing_live_plan_until timestamptz,stripe_live_subscription_id text,billing_live_plan_id text);
      create table listings(id uuid primary key,shop_id uuid,is_active boolean,is_request_order boolean,
        created_at timestamptz,hidden_reason text,hidden_at timestamptz);
      create table plan_transition(singleton boolean primary key,started_at timestamptz);
      insert into plan_transition values(true,null);
      create table plan_transition_choices(shop_id uuid,listing_id uuid,primary key(shop_id,listing_id));
      create table plan_notifications(id uuid primary key default gen_random_uuid(),shop_id uuid,user_id uuid,kind text,
        dedupe_key text unique,payload jsonb,email_state text default 'pending',constraint plan_notifications_kind_check check(kind is not null));
      create table email_budget_ledger(id uuid primary key default gen_random_uuid(),idem_key text,state text,
        provider_message_id text,delivery_state text,delivery_at timestamptz,created_at timestamptz default now());
      create table email_provider_events(provider_message_id text,event_type text);
      insert into plans values('free','Free',0,10);
      insert into billing_live_offers values('free',0,3);
      create function shop_future_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
        language sql stable as $$ select 3,true from shops where id=p_shop $$;
      create function shop_current_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
        language sql stable as $$ select 10,true from shops where id=p_shop $$;
      create function plan_notify(p_shop uuid,p_kind text,p_key text,p_payload jsonb default '{}') returns boolean
        language plpgsql as $$ begin return false; end $$;
    `)
    await db.exec(await migration('005m-01-delivery-confirmed-plan-transition.sql'))
    await db.exec(await migration('005n-01-individual-notice-period.sql'))
    await db.exec(await migration('005o-01-central-email-management.sql'))
    const checks=await q("select admin_email_address_eligible('a@fixture.invalid') bad,admin_email_address_eligible('a@example.com') reserved,admin_email_address_eligible('a@real-shop.bg') good")
    assert.deepEqual(checks[0],{bad:false,reserved:false,good:true})
    const [ids]=await q('select gen_random_uuid() admin,gen_random_uuid() a,gen_random_uuid() b,gen_random_uuid() c,gen_random_uuid() sa,gen_random_uuid() sb,gen_random_uuid() sc')
    await q("insert into profiles values($1,'super_admin',false)",[ids.admin])
    await q("insert into auth.users values($1,'a@real-shop.bg',now(),null),($2,'b@fixture.invalid',now(),null),($3,'c@real-shop.bg',now(),null)",[ids.a,ids.b,ids.c])
    await q("insert into shops(id,owner_id,plan_id) values($1,$2,'free'),($3,$4,'free'),($5,$6,'free')",[ids.sa,ids.a,ids.sb,ids.b,ids.sc,ids.c])
    const audience=await q('select * from plan_notice_audience()')
    assert.equal(audience.length,2)
    assert.ok(!audience.some(r=>r.shop_id===ids.sb))
    const row=audience.find(r=>r.shop_id===ids.sa)
    const payload={...row,subject:'Synthetic',html:'<p>Synthetic</p>',body_text:'Synthetic'}
    const [{id}]=await q("select admin_create_contract_email($1,'Intro',current_date,current_date+31,$2::jsonb,'Subject','{{start}} {{end}}') id",[ids.admin,JSON.stringify([payload])])
    assert.equal((await q('select count(*)::int n from plan_notifications'))[0].n,0)
    await assert.rejects(q("select admin_create_contract_email($1,'Intro',current_date,current_date+31,$2::jsonb,'Subject','{{start}} {{end}}')",[ids.admin,JSON.stringify([{...payload,shop_id:ids.sb,owner_id:ids.b}])]))
    assert.equal((await q('select plan_notice_approve($1,$2) ok',[ids.admin,id]))[0].ok,true)
    await q("update auth.users set email='a@fixture.invalid' where id=$1",[ids.a])
    await assert.rejects(q('select plan_notice_queue($1,$2)',[ids.admin,id]))
    await q("update auth.users set email='a@real-shop.bg' where id=$1",[ids.a])
    assert.equal((await q('select plan_notice_queue($1,$2) n',[ids.admin,id]))[0].n,1)
    assert.equal((await q('select plan_notice_valid(id) ok from plan_notice_recipients where version_id=$1',[id]))[0].ok,false)
  } finally { await db.close() }
})
