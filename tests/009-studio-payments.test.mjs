import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'
import Stripe from 'stripe'
import { PGlite } from '@electric-sql/pglite'
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')
function compile(source,modules={},env={}){
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
  const mod={exports:{}}
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>modules[n]??{},process:{env},Buffer,URL,Date,Number,Error,Promise,console,setTimeout})
  return mod.exports
}
test('paid reservations bind server prices, ownership, limits and a single dispatch',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as 'select null::uuid';
      create table public.billing_documents(id uuid primary key default gen_random_uuid(),shop_id uuid not null,
        doc_type text not null,status text not null default 'draft',gross_cents integer not null default 0,
        related_document_id uuid references public.billing_documents(id),period_start date not null,period_end date not null);
      create schema storage; create table storage.objects(bucket_id text,name text);
      alter table storage.objects enable row level security;
      create table public.request_files(id uuid primary key default gen_random_uuid(),request_id uuid,owner_id uuid,kind text,ext text,name text,bytes integer,path text unique,state text default 'pending');
      create function public.request_file_register(uuid,uuid,text,text,text,integer,text) returns uuid language plpgsql as $$
        declare k uuid; begin insert into public.request_files(request_id,owner_id,kind,ext,name,bytes,path) values($1,$2,$3,$4,$5,$6,$7) returning id into k;return k;end $$;
      set "printingbg.supabase_project_ref"='gyzjiwuaczfjrkztwjzm';
    `)
    for(const f of ['009-01-ai-studio.sql','009-02-meshy-studio-revision.sql','009-03-studio-platform-payments.sql'])
      await db.exec(await read('supabase/production/'+f))
    const q=(s,p=[])=>db.query(s,p)
    const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',key='00000000-0000-4000-8000-000000000003'
    await q('insert into auth.users values($1),($2)',[owner,other])
    const project=(await q("select (studio_allocate($1,'Cube','A cube','text','{}',null,0)).id as id",[owner])).rows[0].id
    const reserve=(u=owner,k=key,formats=['glb'])=>q('select * from studio_purchase_reserve($1,$2,$3,$4,$5)',[u,project,k,'standard',formats])
    await assert.rejects(reserve())
    await q("update studio_provider_settings set enabled=true,budget_cents=60,daily_cents=60,monthly_cents=60,user_daily_limit=3,max_concurrent=1")
    await q("update studio_price_tiers set enabled=true,price_cents=149,cost_cents=50,max_credits=35 where tier='standard'")
    await assert.rejects(reserve(other))
    await assert.rejects(reserve(owner,key,['glb','bad']))
    const p=(await reserve()).rows[0]
    assert.equal(p.price_cents,149);assert.equal(p.reserved_cents,50);assert.equal(p.options.model,'meshy-7.5')
    assert.equal((await reserve()).rows[0].id,p.id)
    await assert.rejects(reserve(owner,'00000000-0000-4000-8000-000000000004'))
    await assert.rejects(q('select studio_purchase_confirm($1,$2,$3,$4,$5,$6,$7)',[p.id,'cs_test_x','pi_x','ch_x',150,null,null]))
    const confirm=()=>q('select studio_purchase_confirm($1,$2,$3,$4,$5,$6,$7) as id',[p.id,'cs_test_x','pi_x','ch_x',149,30,'txn_x'])
    const op=(await confirm()).rows[0].id
    assert.equal((await confirm()).rows[0].id,op)
    const draft=(await q('select id,status from billing_documents where studio_purchase_id=$1',[p.id])).rows[0]
    assert.equal(draft.status,'draft')
    await assert.rejects(q("update billing_documents set status='issued',gross_cents=149 where id=$1",[draft.id]))
    assert.equal((await q('select studio_purchase_claim($1) as v',[p.id])).rows[0].v,true)
    assert.equal((await q('select studio_purchase_claim($1) as v',[p.id])).rows[0].v,false)
    assert.equal((await q("select state from studio_operations where id=$1",[op])).rows[0].state,'running')
    assert.equal((await q("select has_function_privilege('authenticated','public.studio_purchase_confirm(uuid,text,text,text,integer,integer,text)','execute') as v")).rows[0].v,false)
    assert.equal((await q("select has_table_privilege('authenticated','public.studio_purchases','select') as v")).rows[0].v,false)
    await q("update studio_purchases set state='expired' where id=$1",[p.id])
    assert.equal((await confirm()).rows[0].id,op)
    const second=(await reserve(owner,'00000000-0000-4000-8000-000000000005')).rows[0]
    await q("update studio_purchases set state='expired' where id=$1",[second.id])
    assert.equal((await q('select studio_purchase_confirm($1,$2,$3,$4,$5,$6,$7) as id',[second.id,'cs_test_y','pi_y','ch_y',149,null,null])).rows[0].id,null)
    assert.equal((await q('select state from studio_purchases where id=$1',[second.id])).rows[0].state,'review')
  }finally{await db.close()}
})
test('Stripe signatures reject tampering and connected-account events',async()=>{
  const policy={BillingError:class extends Error{},check:(v)=>{if(!v)throw Error('rejected')},
    stripeEnv:(e,n)=>e['PRINTINGBG_SANDBOX_'+n],liveSnapshotVersion:'test'}
  const {verifyEvent}=compile(await read('src/lib/billing/webhook.ts'),{'stripe':Stripe,'./policy':policy})
  const env={STRIPE_MODE:'sandbox',PRINTINGBG_SANDBOX_WEBHOOK_SECRET:'whsec_platform',PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET:'whsec_connected'}
  const raw=JSON.stringify({id:'evt_fixture',object:'event',livemode:false,type:'checkout.session.completed',data:{object:{}}})
  const sig=Stripe.webhooks.generateTestHeaderString({payload:raw,secret:'whsec_platform'})
  assert.equal(verifyEvent(raw,sig,false,env).id,'evt_fixture')
  assert.throws(()=>verifyEvent(raw+' ',sig,false,env))
  assert.throws(()=>verifyEvent(raw,sig,true,env))
})
test('white label and disabled public free generation',async()=>{
  const ui=await read('src/components/studio/StudioApp.tsx')
  assert.ok(ui.includes('3DPrintingBG AI Studio'))
  assert.doesNotMatch(ui,/Meshy|meshy-|доставчически кредити/)
  assert.match(await read('src/app/api/studio/generations/route.ts'),/status|405/)
  assert.match(await read('src/lib/studio/purchase.ts'),/STUDIO_PROVIDER_TERMS_CONFIRMED/)
})
