import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('administrative privileges preserve base rights and restrict mutations', async () => {
  const db=new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
      create table public.profiles(id uuid primary key, role text, is_deactivated boolean,full_name text,created_at timestamptz default now());
      create table public.shops(id uuid primary key,owner_id uuid,name text,plan_id text,plan_expires_at timestamptz,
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
      create function public.ad_max_concurrent(text,timestamptz,timestamptz,uuid,timestamptz) returns integer language sql as $$
        select count(*)::int from public.ad_campaigns where slot=$1 and id is distinct from $4
        and status in ('scheduled','active','paused') and starts_at<$3 and ends_at>$2
      $$;
      set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
      set check_function_bodies=on;
    `)
    const sql=await readFile('supabase/production/013-01-admin-control-center.sql','utf8')
    await db.exec(sql)
    await db.exec(`
      insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
      insert into profiles(id,role,is_deactivated) values ('00000000-0000-4000-8000-000000000001','super_admin',false),('00000000-0000-4000-8000-000000000002','user',false);
      insert into plans values ('free',3),('build',10),('pro',50),('business',null);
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
    await db.query("update shops set stripe_live_subscription_id='synthetic',billing_live_plan_id='business',billing_live_plan_until=now()+interval '1 day' where id=$1",[shop])
    await grant(actor,'plan',{plan:'build'})
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,null)
    await db.query("update shops set stripe_live_subscription_id=null,plan_id='pro' where id=$1",[shop])
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,50)
    await db.query("update shops set plan_id='free' where id=$1",[shop])
    await db.query("update admin_privileges set starts_at=now()-interval '2 days',ends_at=now()-interval '1 day' where kind='plan' and revoked_at is null")
    assert.equal((await db.query('select cap_value from shop_current_cap($1)',[shop])).rows[0].cap_value,3)
    await grant(actor,'ai',{count:1,daily:1,monthly:1,budget_cents:100,tiers:['standard']})
    await db.exec(`
      insert into studio_provider_settings values ('meshy',true,1000,1000,1000,3000,array['text'],array['meshy-7.5'],10,10);
      insert into studio_price_tiers values ('standard',true,50,40,true,'2k','standard','meshy-7.5',199);
      insert into studio_projects values ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000002',null,'approved','text','Synthetic model','draft',null);
    `)
    const project='00000000-0000-4000-8000-000000000004'
    const key='00000000-0000-4000-8000-000000000005'
    const reserve=async(k)=> (await db.query('select studio_privilege_reserve($1,$2,$3,$4,$5::text[]) r',[owner,project,k,'standard',['glb','obj','fbx','stl','usdz','3mf']])).rows[0].r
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
    const secondCampaign='00000000-0000-4000-8000-000000000008'
    await db.query("insert into ad_campaigns(id,shop_id,status,slot) values($1,$2,'draft','home_listings')",[secondCampaign,shop])
    await assert.rejects(db.query("select admin_privilege_manage($1,$2,$3,'ad',$4::jsonb,now(),now()+interval '1 day','Капацитет',null,false)",
      [actor,owner,shop,JSON.stringify({campaign:secondCampaign})]),/capacity/)
    await db.query("select admin_privilege_manage($1,$2,$3,'ad',$4::jsonb,now(),now()+interval '1 day','Отнемане', $5,true)",
      [actor,owner,shop,JSON.stringify({campaign}),ad])
    assert.equal((await db.query('select status from ad_campaigns where id=$1',[campaign])).rows[0].status,'paused')
    const directory=async (offset)=> (await db.query("select admin_user_directory($1,'','','','',$2) result",[actor,offset])).rows[0].result
    await db.exec("insert into auth.users(id,email) select gen_random_uuid(),'fixture-' || n || '@example.invalid' from generate_series(1,30) n")
    assert.equal((await directory(0)).total,32)
    assert.equal((await directory(0)).rows.length,30)
    assert.equal((await directory(30)).rows.length,2)
    await assert.rejects(db.query("select admin_user_directory($1,'','','','',0)",[owner]))
    const migration=await readFile('supabase/production/013-04-ai-privilege-global-limits.sql','utf8')
    await db.exec(migration)
    const legacy=(await db.query("select config from admin_privileges where kind='ai' and revoked_at is null")).rows[0].config
    assert.equal(legacy.daily,1)
    await db.query("update admin_privileges set revoked_at=now() where kind='ai'")
    const global=(await grant(actor,'ai',{limit_mode:'global_only',tiers:['standard']})).rows[0].id
    const config=(await db.query('select config from admin_privileges where id=$1',[global])).rows[0].config
    assert.equal(config.daily,null)
    assert.equal(config.budget_cents,null)
    assert.equal(config.limit_mode,'global_only')
    const key2='00000000-0000-4000-8000-000000000009'
    const key3='00000000-0000-4000-8000-000000000010'
    const key4='00000000-0000-4000-8000-000000000011'
    assert.equal((await reserve(key2)).created,true)
    assert.equal((await reserve(key3)).created,true)
    await db.query("update studio_provider_settings set daily_cents=100")
    await assert.rejects(reserve(key4),/studio_budget/)
    await assert.rejects(db.query('select studio_privilege_reserve($1,$2,$3,$4,$5::text[])',
      [owner,project,key4,'ultra',['glb']]),/studio_privilege/)
    await assert.rejects(grant(owner,'ai',{limit_mode:'global_only',tiers:['standard']}),/forbidden/)
    await db.exec(await readFile('supabase/production/013-05-ai-privilege-generation-count.sql','utf8'))
    await db.query("update admin_privileges set revoked_at=now() where kind='ai' and revoked_at is null")
    await db.query("update studio_provider_settings set daily_cents=100000")
    await assert.rejects(grant(actor,'ai',{limit_mode:'count_limited',count:0,tiers:['standard']}),/ai/)
    const limited=(await grant(actor,'ai',{limit_mode:'count_limited',count:1,tiers:['standard']})).rows[0].id
    const limitedConfig=(await db.query('select config from admin_privileges where id=$1',[limited])).rows[0].config
    assert.equal(limitedConfig.count,1)
    assert.equal(limitedConfig.daily,undefined)
    assert.equal((await reserve(key4)).created,true)
    assert.equal((await reserve(key4)).created,false)
    await assert.rejects(reserve('00000000-0000-4000-8000-000000000012'),/studio_privilege_limit/)
    await db.query("update studio_operations set state='failed',provider_status='FAILED',consumed_credits=0 where admin_privilege_id=$1",[limited])
    assert.equal((await reserve('00000000-0000-4000-8000-000000000012')).created,true)
    const rights=(await db.query("select has_table_privilege('authenticated','admin_privileges','insert') writable, has_function_privilege('authenticated','admin_privilege_manage(uuid,uuid,uuid,text,jsonb,timestamptz,timestamptz,text,uuid,boolean)','execute') executable")).rows[0]
    assert.equal(rights.writable,false);assert.equal(rights.executable,false)
  } finally { await db.close() }
})
