import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { planReleaseEnabled } from '../src/lib/plans/notice-release-policy.mjs'
import { noticeDates, renderTransitionNotice } from '../src/lib/plans/transition-notice.mjs'

function statements(sql) {
  const out=[]; let start=0, quote=false, dollar=false, comment=false
  for(let i=0;i<sql.length;i++){
    const c=sql[i], next=sql[i+1]
    if(comment){if(c==='\n')comment=false; continue}
    if(!quote&&!dollar&&c==='-'&&next==='-'){comment=true;i++;continue}
    if(!quote&&c==='$'&&next==='$'){dollar=!dollar;i++;continue}
    if(!dollar&&c==="'"){if(quote&&next==="'"){i++;continue} quote=!quote;continue}
    if(!quote&&!dollar&&c===';'){out.push(sql.slice(start,i+1));start=i+1}
  }
  if(sql.slice(start).trim())out.push(sql.slice(start))
  return out
}

test('31-day notices require full individual delivery windows and explicit release', async () => {
  const db = new PGlite()
  const q = async (sql, args = []) => (await db.query(sql, args)).rows
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      set printingbg.test='yes';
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
        dedupe_key text unique,payload jsonb,email_state text default 'pending',
        constraint plan_notifications_kind_check check(kind is not null));
      create table email_budget_ledger(id uuid primary key default gen_random_uuid(),idem_key text,state text,
        provider_message_id text,delivery_state text,delivery_at timestamptz,created_at timestamptz default now());
      create table email_provider_events(provider_message_id text,event_type text);
      insert into plans values('free','Free',0,10),('business','Business',24.90,null);
      insert into billing_live_offers values('free',0,3),('business',2490,null);
      create function shop_future_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
        language sql stable as $$ select case when s.plan_id='free' then 3 else null end,true from shops s where s.id=p_shop $$;
      create function shop_current_cap(p_shop uuid) returns table(cap_value integer,shop_exists boolean)
        language sql stable as $$ select 10,true from shops where id=p_shop $$;
      create function plan_notify(p_shop uuid,p_kind text,p_key text,p_payload jsonb default '{}') returns boolean
        language plpgsql as $$ begin
          insert into plan_notifications(shop_id,user_id,kind,dedupe_key,payload)
            select id,owner_id,p_kind,p_key,p_payload from shops where id=p_shop on conflict do nothing;
          return found; end $$;
    `)
    const migration=await readFile(new URL('../supabase/production/005m-01-delivery-confirmed-plan-transition.sql', import.meta.url),'utf8')
    for(const [i,statement] of statements(migration).entries()){
      try { await db.exec(statement) } catch(e) { throw new Error('Statement '+i+' '+statement.trim().slice(0,100)+' '+e.message) }
    }
    const next=await readFile(new URL('../supabase/production/005n-01-individual-notice-period.sql',import.meta.url),'utf8')
    for(const [i,statement] of statements(next).entries()) {
      try { await db.exec(statement) } catch(e) { throw new Error('005n statement '+i+' '+statement.trim().slice(0,100)+' '+e.message) }
    }
    const [ids]=await q("select gen_random_uuid() admin,gen_random_uuid() owner,gen_random_uuid() shop")
    await q("insert into profiles values($1,'super_admin',false)",[ids.admin])
    await q("insert into shops(id,owner_id,plan_id) values($1,$2,'free')",[ids.shop,ids.owner])
    await q("insert into listings(id,shop_id,is_active,is_request_order,created_at) select gen_random_uuid(),$1,true,false,now()-i*interval '1 day' from generate_series(1,5) i",[ids.shop])
    const audience=await q('select * from plan_notice_audience()')
    const rows=audience.map(r=>({...r,subject:'Synthetic',html:'<p>Synthetic</p>',body_text:'Synthetic'}))
    const [{id}]=await q("select plan_notice_create($1,'Intro',(now() at time zone 'Europe/Sofia')::date,$2::jsonb) id",[ids.admin,JSON.stringify(rows)])
    assert.equal((await q('select end_on-start_on n from plan_notice_versions where id=$1',[id]))[0].n,31)
    assert.equal((await q('select plan_notice_approve($1,$2) ok',[ids.admin,id]))[0].ok,true)
    assert.equal((await q('select plan_notice_queue($1,$2) n',[ids.admin,id]))[0].n,1)
    const [rec]=await q('select id,notification_id from plan_notice_recipients where shop_id=$1',[ids.shop])
    assert.equal((await q('select plan_notice_valid($1) ok',[rec.id]))[0].ok,false)
    await q("update plan_notifications set email_state='sent' where id=$1",[rec.notification_id])
    await q("insert into email_budget_ledger(idem_key,state,provider_message_id,delivery_state,delivery_at) values($1,'sent','synthetic','delivered',now())",['plan-notification/'+rec.notification_id])
    await q("update plan_notice_versions set start_on=(now() at time zone 'Europe/Sofia')::date-40,end_on=(now() at time zone 'Europe/Sofia')::date-9 where id=$1",[id])
    await q("update email_budget_ledger set delivery_at=now()-interval '29 days'")
    const [window]=await q("select ends_at>now() future, ends_at-starts_at >= interval '720 hours' full from plan_notice_window($1)",[rec.id])
    assert.ok(window.future && window.full)
    assert.equal((await q('select plan_notice_phase($1) p',[ids.shop]))[0].p,'grace')
    assert.equal((await q('select plan_notice_apply_available() a'))[0].a.hidden,0)
    await q("update email_budget_ledger set delivery_at=now()-interval '31 days'")
    assert.equal((await q('select plan_notice_phase($1) p',[ids.shop]))[0].p,'awaiting_availability')
    assert.equal((await q('select plan_transition_apply_all() a'))[0].a.hidden,0)
    assert.equal((await q('select plan_transition_apply($1) n',[ids.shop]))[0].n,0)
    // The test explicitly simulates the verified server release.
    assert.equal((await q('select plan_notice_apply_available() a'))[0].a.hidden,2)
    assert.equal((await q('select plan_notice_phase($1) p',[ids.shop]))[0].p,'enforced')
    await q("insert into email_provider_events values('synthetic','email.bounced')")
    assert.equal((await q('select plan_notice_valid($1) ok',[rec.id]))[0].ok,false)
    assert.equal((await q('select plan_notice_apply_available() a'))[0].a.hidden,0)
    assert.equal((await q('select count(*)::int n from listings where shop_id=$1',[ids.shop]))[0].n,5)
  } finally { await db.close() }
})

test('approved dates and purchase readiness fail closed', () => {
  const dates=noticeDates('2026-12-18')
  assert.equal(dates.end,'2027-01-18')
  const mail=renderTransitionNotice({startDate:dates.startLabel,endDate:dates.endLabel})
  assert.match(mail.html,/31-дневен/)
  assert.match(mail.html,/30 пълни дни/)
  const ready={STRIPE_MODE:'live',PRINTINGBG_BILLING_LIFECYCLE:'true',PRINTINGBG_PLAN_TRANSITION:'true',
    PRINTINGBG_PLAN_ENFORCEMENT_READY:'true',PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS:'true',PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS:'true'}
  assert.equal(planReleaseEnabled(ready),true)
  for(const key of Object.keys(ready)) assert.equal(planReleaseEnabled({...ready,[key]:undefined}),false,key)
})
