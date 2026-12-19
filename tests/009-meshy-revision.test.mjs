import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { timingSafeEqual } from 'node:crypto'
import vm from 'node:vm'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
import { cubeGlb } from './fixtures/studio-cube.mjs'
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')
async function load(p,env={},fetch=()=>{throw Error('Network forbidden')}){
  const source=await read(p), options=ts.transpileModule(await read('src/lib/studio/meshy-options.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
  const opt={exports:{}};vm.runInNewContext(options,{exports:opt.exports})
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const mod={exports:{}}
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>n==='./meshy-options'?opt.exports:n==='node:crypto'?{timingSafeEqual}:{},
    process:{env},fetch,Buffer,URL,AbortSignal,Uint8Array,Number,Error,Promise,setTimeout,TextDecoder,DataView})
  return mod.exports
}
test('Meshy v2 request settings, ownership guard and no charged retries',async()=>{
  const calls=[]
  const p=await load('src/lib/studio/providers.ts',{MESHY_API_KEY:'synthetic',MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_BILLING_ENABLED:'true',STUDIO_PRICING_APPROVED:'true',STUDIO_PROVIDER_TERMS_CONFIRMED:'true'},async(url,init)=>{
    calls.push({url,init})
    return {ok:true,json:async()=>({id:'task-1',status:'PENDING',progress:0})}
  })
  const o={model:'meshy-7.5',texture:true,resolution:'standard',formats:['glb','stl']}
  await p.meshy.create({kind:'text',prompt:'A cube'},{paidAndReserved:true},o)
  await p.meshy.create({kind:'image',imageDataUri:'data:image/png;base64,AAAA'},{paidAndReserved:true},o)
  assert.ok(calls[0].url.endsWith('/v2/text-to-3d'));assert.ok(calls[1].url.endsWith('/v2/image-to-3d'))
  const body=JSON.parse(calls[0].init.body)
  assert.equal(body.texture_model,'meshy-7');assert.equal(body.enable_pbr,true);assert.deepEqual(body.target_formats,['glb','stl'])
  assert.equal(body.mode,undefined)
  await p.meshy.get('task-1');assert.ok(calls[2].url.endsWith('/v2/tasks/task-1'))
  assert.equal(p.verifyMeshySecret('x','y'),false);assert.equal(p.verifyMeshySecret('abc','abc'),true)
  await assert.rejects(p.downloadMeshyAsset('https://127.0.0.1/private'))
  await assert.rejects(p.meshy.create({kind:'text',prompt:'x'},{paidAndReserved:false},o))
  let attempts=0
  const bad=await load('src/lib/studio/providers.ts',{MESHY_API_KEY:'synthetic',MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_BILLING_ENABLED:'true',STUDIO_PRICING_APPROVED:'true',STUDIO_PROVIDER_TERMS_CONFIRMED:'true'},async()=>{attempts++;return {ok:false,status:503}})
  await assert.rejects(bad.meshy.create({kind:'text',prompt:'x'},{paidAndReserved:true},o));assert.equal(attempts,1)
  const off=await load('src/lib/studio/providers.ts',{},()=>{throw Error('network')})
  await assert.rejects(off.meshy.create({kind:'text',prompt:'x'},{paidAndReserved:true},o))
})
test('GLB fixture is valid and external resources are rejected',async()=>{
  const {validateGlb}=await load('src/lib/studio/glb.ts')
  const b=cubeGlb(),buf=b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
  assert.doesNotThrow(()=>validateGlb(buf))
  assert.throws(()=>validateGlb(new ArrayBuffer(8)))
  const json=Buffer.from(JSON.stringify({asset:{version:'2.0'},images:[{uri:'https://evil.example/x.png'}]}))
  const out=Buffer.alloc(20+json.length);out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8)
  out.writeUInt32LE(json.length,12);out.writeUInt32LE(0x4e4f534a,16);json.copy(out,20)
  assert.throws(()=>validateGlb(out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength)))
})
test('revision SQL enforces ownership, budget, concurrency and idempotency',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as 'select null::uuid';
      create schema storage; create table storage.objects(bucket_id text,name text);
      alter table storage.objects enable row level security;
      create table public.request_files(id uuid primary key default gen_random_uuid(),request_id uuid,owner_id uuid,kind text,ext text,name text,bytes integer,path text unique,state text default 'pending');
      create function public.request_file_register(uuid,uuid,text,text,text,integer,text) returns uuid language plpgsql as $$
        declare k uuid; begin insert into public.request_files(request_id,owner_id,kind,ext,name,bytes,path) values($1,$2,$3,$4,$5,$6,$7) returning id into k;return k;end $$;
      set "printingbg.supabase_project_ref"='gyzjiwuaczfjrkztwjzm';
    `)
    await db.exec(await read('supabase/production/009-01-ai-studio.sql'))
    await db.exec(await read('supabase/production/009-02-meshy-studio-revision.sql'))
    const q=async(s,p=[])=>db.query(s,p)
    const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',key='00000000-0000-4000-8000-000000000003'
    await q('insert into auth.users values($1),($2)',[owner,other])
    const project=(await q("select (studio_allocate($1,'Cube','A cube','text','{}',null,0)).id as id",[owner])).rows[0].id
    const opts=JSON.stringify({model:'meshy-7.5',texture:true,resolution:'standard',formats:['glb']})
    const reserve=(u,k=key)=>q('select studio_reserve_generation($1,$2,$3,$4::jsonb) as r',[u,project,k,opts])
    await assert.rejects(reserve(owner))
    await q("update studio_provider_settings set enabled=true,budget_cents=30,daily_cents=20,monthly_cents=30,provider_cost_cents=10,user_daily_limit=2,max_concurrent=1")
    await assert.rejects(reserve(other))
    const first=(await reserve(owner)).rows[0].r
    assert.equal(first.created,true);assert.equal((await reserve(owner)).rows[0].r.id,first.id)
    await assert.rejects(reserve(owner,'00000000-0000-4000-8000-000000000004'))
    await assert.rejects(q('select studio_archive_generation_project($1,$2)',[owner,project]))
    await q("update studio_operations set state='failed' where id=$1",[first.id])
    const second=(await reserve(owner,'00000000-0000-4000-8000-000000000004')).rows[0].r
    await q("update studio_operations set state='succeeded' where id=$1",[second.id])
    await assert.rejects(reserve(owner,'00000000-0000-4000-8000-000000000005'))
    await assert.rejects(q('select studio_archive_generation_project($1,$2)',[other,project]))
    await q('select studio_archive_generation_project($1,$2)',[owner,project])
    const priv=(await q("select has_function_privilege('authenticated','public.studio_reserve_generation(uuid,uuid,uuid,jsonb)','execute') as p")).rows[0].p
    assert.equal(priv,false)
    const summary=(await q('select studio_usage_summary() as s')).rows[0].s
    assert.equal(summary.reserved_cents,20)
  }finally{await db.close()}
})
