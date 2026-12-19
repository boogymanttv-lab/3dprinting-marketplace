import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('administrative privileges preserve base rights and restrict mutations', async () => {
  const db=new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create table public.profiles(id uuid primary key, role text, is_deactivated boolean);
      create table public.shops(id uuid primary key,owner_id uuid,plan_id text,plan_expires_at timestamptz,
        plan_starts_at timestamptz,billing_live_plan_until timestamptz,stripe_live_subscription_id text,billing_live_plan_id text);
      create table public.plans(id text primary key,max_listings integer);
      create table public.billing_live_offers(id text primary key,max_listings integer,amount integer);
      create table public.studio_operations(id uuid primary key default gen_random_uuid(),owner_id uuid,project_id uuid,
        provider text,request_key uuid,state text,provider_status text,consumed_credits integer,cost_cents integer,reserved_cents integer,actual_cost_micros bigint,
        generation_options jsonb,administrative boolean,credit_unit_cost_micros integer,created_at timestamptz default now());
      create table public.studio_provider_settings(provider text,enabled boolean,budget_cents integer,daily_cents integer,
        monthly_cents integer,credit_unit_cost_micros integer,allowed_modes text[],allowed_models text[],user_daily_limit integer,max_concurrent integer);
      create table public.studio_price_tiers(tier text,enabled boolean,cost_cents integer,max_credits integer,texture boolean,
        texture_resolution text,resolution text,model text,price_cents integer);
      create table public.studio_projects(id uuid primary key,owner_id uuid,archived_at timestamptz,moderation text,
        mode text,description text,state text,ext text);
      create table public.studio_purchases(owner_id uuid,request_key uuid,state text,reserved_cents integer,created_at timestamptz,operation_id uuid);
      create table public.ad_campaigns(id uuid,shop_id uuid,owner_id uuid,status text,slot text,updated_at timestamptz,starts_at timestamptz,ends_at timestamptz);
      create table public.ad_placements(key text,enabled boolean,capacity integer,price_published boolean,price_per_day_cents integer);
      create function public.plan_notice_phase(uuid) returns text language sql as $$select 'legacy'::text$$;
      create function public.shop_future_cap(uuid) returns table(cap_value integer,shop_exists boolean) language sql as $$select 3,true$$;
      create function public.ad_max_concurrent(text,timestamptz,timestamptz,uuid,timestamptz) returns integer language sql as $$select 0$$;
      set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
      set check_function_bodies=on;
    `)
    const sql=await readFile('supabase/production/013-01-admin-control-center.sql','utf8')
    await db.exec(sql)
    await db.exec(`
      insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
      insert into profiles values ('00000000-0000-4000-8000-000000000001','super_admin',false),('00000000-0000-4000-8000-000000000002','user',false);
      insert into plans values ('free',3),('build',10),('pro',25),('business',null);
      insert into billing_live_offers values ('free',3,0),('build',10,499),('pro',25,990),('business',null,2490);
      insert into shops(id,owner_id,plan_id) values ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','free');
    `)
    const actor='00000000-0000-4000-8000-000000000001'
    const owner='00000000-0000-4000-8000-000000000002'
    const shop='00000000-0000-4000-8000-000000000003'
    const grant=async (who,kind,config)=>db.query(
      'select admin_privilege_manage($1,$2,$3,$4,$5::jsonb,now(),null,$6,null,false) id',
      [who,owner,shop,kind,JSON.stringify(config),'Тестова причина'])
    await assert.rejects(grant(owner,'plan',{plan:'business'}))
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,3)
    const id=(await grant(actor,'plan',{plan:'pro'})).rows[0].id
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,25)
    await db.query('select admin_privilege_manage($1,$2,$3,$4,$5::jsonb,now(),null,$6,$7,false)',
      [actor,owner,shop,'plan',JSON.stringify({plan:'business'}),'Удължаване',id])
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,null)
    await grant(actor,'commission',{bps:750})
    assert.equal((await db.query('select admin_shop_commission($1) bps',[shop])).rows[0].bps,750)
    await db.query('select admin_privilege_manage($1,$2,$3,$4,$5::jsonb,now(),null,$6,$7,true)',
      [actor,owner,shop,'plan','{}','Отнемане',id])
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,3)
    assert.equal((await db.query('select count(*)::int n from admin_privilege_history')).rows[0].n,4)
    await grant(actor,'ai',{count:1,daily:1,monthly:1,budget_cents:100,tiers:['standard']})
    await db.exec(`
      insert into studio_provider_settings values ('meshy',true,1000,1000,1000,3000,array['text'],array['meshy-7.5'],10,10);
      insert into studio_price_tiers values ('standard',true,50,40,true,'2k','standard','meshy-7.5',199);
      insert into studio_projects values ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002',null,'approved','text','Synthetic model','draft',null);
    `)
    const project='00000000-0000-4000-8000-000000000004'
    const key='00000000-0000-4000-8000-000000000005'
    const reserve=async(k)=> (await db.query('select studio_privilege_reserve($1,$2,$3,$4,$5::text[]) r',[owner,project,k,'standard',['glb']])).rows[0].r
    const reservation=await reserve(key)
    assert.equal(reservation.created,true)
    assert.equal((await reserve(key)).id,reservation.id)
    assert.equal((await reserve(key)).created,false)
    await assert.rejects(reserve('00000000-0000-4000-8000-000000000006'))
    assert.equal((await db.query('select studio_privilege_claim($1,$2) claimed',[reservation.id,owner])).rows[0].claimed,true)
    assert.equal((await db.query('select studio_privilege_claim($1,$2) claimed',[reservation.id,owner])).rows[0].claimed,false)
    await db.query("update studio_operations set state='failed',provider_status='FAILED',consumed_credits=0 where id=$1",[reservation.id])
    assert.equal((await db.query('select admin_privilege_ai_usage(admin_privilege_id)::int n from studio_operations where id=$1',[reservation.id])).rows[0].n,0)
    assert.equal((await reserve('00000000-0000-4000-8000-000000000006')).created,true)
    await db.exec(`
      insert into ad_placements values ('home_listings',true,1,true,49);
      insert into ad_campaigns(id,shop_id,owner_id,status,slot) values
        ('00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000003',null,'draft','home_listings');
    `)
    const campaign='00000000-0000-4000-8000-000000000007'
    const ad=(await db.query("select admin_privilege_manage($1,$2,$3,'ad',$4::jsonb,now(),now()+interval '1 day','Тестова реклама',null,false) id",
      [actor,owner,shop,JSON.stringify({campaign})])).rows[0].id
    assert.equal((await db.query('select status from ad_campaigns where id=$1',[campaign])).rows[0].status,'active')
    assert.equal((await db.query("select (config->>'nominal_cents')::int n from admin_privileges where id=$1",[ad])).rows[0].n,49)
    await db.query("select admin_privilege_manage($1,$2,$3,'ad',$4::jsonb,now(),now()+interval '1 day','Отнемане', $5,true)",
      [actor,owner,shop,JSON.stringify({campaign}),ad])
    assert.equal((await db.query('select status from ad_campaigns where id=$1',[campaign])).rows[0].status,'paused')
    const rights=(await db.query("select has_table_privilege('authenticated','admin_privileges','insert') writable, has_function_privilege('authenticated','admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean)','execute') executable")).rows[0]
    assert.equal(rights.writable,false);assert.equal(rights.executable,false)
  } finally { await db.close() }
})
