import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const actor='10000000-0000-4000-8000-000000000001'
const subject='10000000-0000-4000-8000-000000000002'
const system='10000000-0000-4000-8000-000000000003'
const shop='10000000-0000-4000-8000-000000000004'

test('closure blocks old tokens and preserves synthetic trading and billing records',async()=>{
  const db=new PGlite()
  try {
    await db.exec(`
      create role authenticator;create role anon;create role authenticated;create role service_role;
      create schema auth;create schema storage;
      create table auth.users(id uuid primary key, role text,raw_app_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
      create table auth.sessions(user_id uuid references auth.users(id));
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.objects(id uuid);
      alter table storage.objects enable row level security;
      create table profiles(id uuid primary key,role text,is_deactivated boolean,admin_suspended boolean,
        email text,full_name text,phone text,city text,avatar_url text,deactivated_at timestamptz,lifecycle_shop_paused boolean);
      create table shops(id uuid primary key,owner_id uuid references auth.users(id),is_active boolean,name text,slug text,description text,
        logo_url text,banner_url text,city text,phone text,website text,company_name text,eik text,vat_number text,company_address text,
        stripe_subscription_id text,stripe_live_subscription_id text);
      create table listings(id uuid primary key default gen_random_uuid(),shop_id uuid references shops(id),is_active boolean,hidden_reason text,hidden_at timestamptz);
      create table orders(id uuid primary key default gen_random_uuid(),buyer_id uuid references profiles(id),shop_id uuid references shops(id),status text);
      create table billing_subscriptions(user_id uuid references profiles(id),shop_id uuid references shops(id),subscription text,status text,ended_at timestamptz);
      create table ad_campaigns(owner_id uuid references auth.users(id),shop_id uuid references shops(id),status text,updated_at timestamptz);
      create table studio_operations(owner_id uuid references auth.users(id));
      create table studio_purchases(owner_id uuid references auth.users(id),state text,amount int);
      create table billing_checkouts(user_id uuid references auth.users(id),shop_id uuid references shops(id),state text);
      create table commission_charges(shop_id uuid references shops(id),reconcile_needed boolean);
      create table admin_privileges(id uuid primary key default gen_random_uuid(),owner_id uuid,revoked_at timestamptz,revoked_by uuid);
      create table admin_privilege_history(privilege_id uuid,actor uuid,action text,reason text,old_value jsonb,new_value jsonb);
      create table requests(id uuid primary key default gen_random_uuid(),buyer_id uuid,status text);
      create table request_ops(request_id uuid references requests(id),moderation text,closed_reason text,updated_at timestamptz);
      create table marketing_campaign_recipients(user_id uuid,state text,lease_token uuid,lease_until timestamptz,first_attempt_at timestamptz);
      create table addresses(user_id uuid);create table favorites(user_id uuid);
      create table saved_searches(user_id uuid);create table shop_follows(user_id uuid);
      create table growth_referral_codes(user_id uuid);create table growth_referrals(referred_id uuid,referrer_id uuid);
      create table consent_records(subject_id uuid,purpose text,decision text,text_version text,source text);
      create table audit_events(actor uuid,action text,outcome text);
      create function public.marketing_opted_in(uuid) returns boolean language sql as $$select true$$;
      create function public.audit_record(uuid,text,text,text,text,text,jsonb) returns bigint language sql as $$
        insert into public.audit_events values ($1,$3,$6) returning 1::bigint $$;
      set printingbg.supabase_project_ref='gyzjiwuaczfjrkztwjzm';
    `)
    await db.exec(await readFile('supabase/production/013-02-admin-account-closure.sql','utf8'))
    await db.exec('alter role authenticator reset pgrst.db_pre_request')
    await db.exec(await readFile('supabase/production/013-03-account-closure-public-hook.sql','utf8'))
    await db.exec('set role anon; select admin_account_token_check(); reset role')
    await db.exec('set role service_role; select admin_account_token_check(); reset role')
    await db.exec(`
      insert into auth.users(id,role,raw_app_meta_data) values ('${actor}','authenticated','{}'),('${subject}','authenticated','{}'),
        ('${system}','authenticated','{"system_account":true}');
      insert into auth.sessions values ('${subject}');
      insert into profiles(id,role,is_deactivated,admin_suspended) values
        ('${actor}','super_admin',false,false),('${subject}','user',false,false),('${system}','user',false,false);
      insert into shops(id,owner_id,is_active,name,slug) values ('${shop}','${subject}',true,'Fixture shop','fixture-shop');
      insert into listings(shop_id,is_active) values ('${shop}',true);
      insert into orders(buyer_id,shop_id,status) values ('${subject}','${shop}','new'),('${actor}','${shop}','completed');
      insert into billing_subscriptions values ('${subject}','${shop}','sub_fixture','active',null);
      insert into billing_checkouts values ('${subject}','${shop}','pending');
      insert into ad_campaigns values ('${subject}','${shop}','active',now());
      insert into studio_operations values ('${subject}');
      insert into studio_purchases values ('${subject}','paid',149);
      insert into admin_privileges(owner_id) values ('${subject}');
      insert into requests(buyer_id,status) values ('${subject}','open'),('${subject}','assigned');
      insert into request_ops(request_id,moderation) select id,'visible' from requests;
      insert into marketing_campaign_recipients(user_id,state) values ('${subject}','pending');
      insert into addresses values ('${subject}');
    `)
    const invoke=(sql,args=[])=>db.query(sql,args)
    const close=(by,id)=>invoke("select admin_account_close_begin($1,$2,'Synthetic audit reason') closed",[by,id])
    const preview=(await invoke('select admin_account_closure_preview($1) data',[subject])).rows[0].data
    assert.deepEqual([preview.shops,preview.listings,preview.open_orders,preview.closed_orders,preview.subscriptions,preview.ads,preview.ai],[1,1,1,1,1,1,1])
    await assert.rejects(close(subject,actor),/denied/i)
    await assert.rejects(close(actor,actor),/denied/i)
    await assert.rejects(close(actor,system),/protected/i)
    assert.equal((await close(actor,subject)).rows[0].closed,true)
    assert.equal((await close(actor,subject)).rows[0].closed,false)
    const result=(await invoke(`select
      (select count(*)=0 from auth.sessions) revoked,
      (select banned_until>now() from auth.users where id=$1) banned,
      (select not is_active from shops where id=$2) shop_hidden,
      (select not is_active from listings where shop_id=$2) listing_hidden,
      (select count(*)=2 and bool_or(status='new') from orders) orders_intact,
      (select amount=149 from studio_purchases) purchase_intact,
      (select status='active' from billing_subscriptions) subscription_intact,
      (select status='paused' from ad_campaigns) ad_paused,
      (select revoked_at is not null from admin_privileges) privilege_revoked,
      (select count(*)=1 from studio_operations) studio_intact,
      (select count(*)=0 from addresses) personal_address_removed,
      (select count(*)=1 from requests where status='assigned') assigned_request_intact,
      (select count(*)=1 from request_ops where moderation='hidden') open_request_hidden,
      (select state='skipped' from marketing_campaign_recipients) marketing_stopped`,[subject,shop])).rows[0]
    assert(Object.values(result).every(Boolean),JSON.stringify(result))
    await invoke("select set_config('request.jwt.claim.sub',$1,false)",[subject])
    await db.exec('set role authenticated')
    assert.equal((await invoke('select admin_account_token_allowed() allowed')).rows[0].allowed,false)
    await assert.rejects(invoke('select admin_account_token_check()'),/closed/i)
    await assert.rejects(close(actor,subject),/permission denied/i)
    await db.exec('reset role')
    await db.exec('update shops set is_active=true; update ad_campaigns set status=\'active\'')
    assert.equal((await invoke("select (select not is_active from shops) hidden,(select status='paused' from ad_campaigns) paused")).rows[0].paused,true)
    await assert.rejects(invoke("insert into studio_purchases values ($1,'checkout_pending',149)",[subject]),/closed/i)
    await assert.rejects(invoke("select admin_account_close_step($1,$2,'auth',true)",[actor,subject]),/not confirmed/i)
    await invoke('update auth.users set deleted_at=now() where id=$1',[subject])
    assert.equal((await invoke("select admin_account_close_step($1,$2,'auth',true) finished",[actor,subject])).rows[0].finished,false)
    await invoke("select admin_account_close_step($1,$2,'billing',false)",[actor,subject])
    await invoke("select admin_account_close_step($1,$2,'billing',true)",[actor,subject])
    assert.equal((await invoke("select admin_account_close_step($1,$2,'storage',true) finished",[actor,subject])).rows[0].finished,true)
  } finally { await db.close() }
})

test('renewal cleanup verifies billing identity, uses stable keys and allows safe retries',async()=>{
  const [{default:ts},{runInNewContext}]=await Promise.all([import('typescript'),import('node:vm')])
  const text=await readFile('src/lib/admin/account-closure.ts','utf8')
  const transpiled=ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  let cancelled=false
  let mode=true
  let customer='cus_fixture'
  const mutations=[]
  const stripe={
    checkout:{sessions:{
      retrieve:async()=>({livemode:mode,mode:'subscription',customer,metadata:{printingbg_ref:'binding'},status:'complete',subscription:'sub_fixture'}),
    }},
    subscriptions:{
      retrieve:async()=>({id:'sub_fixture',customer,livemode:mode,status:'active',schedule:null,cancel_at_period_end:cancelled}),
      update:async(id,params,options)=>{mutations.push({id,...params,...options});cancelled=true;return {cancel_at_period_end:true}},
    },
  }
  const modules={'server-only':{},'@/lib/stripe':{billing:async()=>({stripe,live:true})}}
  const exports={}
  runInNewContext(transpiled,{exports,require:name=>modules[name]})
  const rows={
    shops:[{stripe_live_subscription_id:'sub_fixture',stripe_live_customer_id:'cus_fixture'}],
    billing_subscriptions:[],
    billing_checkouts:[{id:'binding',customer:'cus_fixture',session_id:'cs_fixture'}],
  }
  const db={from:table=>{
    const query={select:()=>query,eq:()=>query,is:()=>query,order:()=>query,range:()=>query,throwOnError:async()=>({data:rows[table]})}
    return query
  }}
  customer='cus_wrong'
  assert.equal(await exports.stopAccountRenewals(db,subject),false)
  customer='cus_fixture'
  mode=false
  assert.equal(await exports.stopAccountRenewals(db,subject),false)
  assert.equal(mutations.length,0)
  mode=true
  assert.equal(await exports.stopAccountRenewals(db,subject),true)
  assert.equal(await exports.stopAccountRenewals(db,subject),true)
  assert.equal(mutations.length,1)
  assert.equal(mutations[0].idempotencyKey,'account-closure-stop-renewal-sub_fixture')
  assert.equal(mutations[0].proration_behavior,'none')
})

test('closure endpoint rejects cross-origin, ordinary users and missing confirmation',async()=>{
  const [{default:ts},{runInNewContext}]=await Promise.all([import('typescript'),import('node:vm')])
  const text=await readFile('src/app/api/admin/users/[id]/delete/route.ts','utf8')
  const transpiled=ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  let role='user'
  let nextLevel='aal1'
  const modules={
    'next/server':{NextResponse:{json:(body,options)=>({body,status:options.status})}},
    '@/lib/admin-auth':{getCurrentUserAndRole:async()=>({role,user:{id:actor}})},
    '@/lib/supabase/server':{createClient:async()=>({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{nextLevel,currentLevel:'aal1'}})}}})},
    '@/lib/supabase/admin':{createAdminClient:()=>assert.fail('Denied request accessed DB')},
    '@/lib/cache-sync':{},'@/lib/admin/account-closure':{},
  }
  const exports={}
  runInNewContext(transpiled,{exports,URL,require:name=>modules[name]})
  const url='https://www.example.test/api/admin/users/'+subject+'/delete'
  const post=(origin,body={})=>exports.POST(new Request(url,{method:'POST',headers:{origin},body:JSON.stringify(body)}),
    {params:Promise.resolve({id:subject})})
  assert.equal((await post('https://other.example.test')).status,403)
  assert.equal((await post('https://www.example.test')).status,403)
  role='super_admin'
  nextLevel='aal2'
  assert.equal((await post('https://www.example.test')).status,403)
  nextLevel='aal1'
  assert.equal((await post('https://www.example.test',{confirmation:'DELETE',reason:'Synthetic reason'})).status,400)
})
