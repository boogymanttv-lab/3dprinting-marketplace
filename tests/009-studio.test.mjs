import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')
async function load(p){
  const js=ts.transpileModule(await read(p),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
  return import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
}
test('STL roundtrip, closed geometry, dimensions and open edges',async()=>{
  const g=await load('src/lib/studio/geometry.ts'), p=await load('src/lib/studio/parametric.ts')
  const t=p.makeShape({shape:'box',width:10,height:20,thickness:3,text:''})
  const a=g.analyzeTriangles(t)
  assert.deepEqual(a.dimensions,{x:10,y:20,z:3})
  assert.equal(a.openEdges,0);assert.equal(a.nonManifoldEdges,0);assert.equal(a.degenerate,0)
  assert.ok(Math.abs(a.volumeMm3-600)<0.01)
  assert.equal(g.analyzeTriangles(g.parseTriangles(g.exportStl(t),'stl')).triangles,a.triangles)
  const open=g.analyzeTriangles(new Float32Array([0,0,0,1,0,0,0,1,0]))
  assert.equal(open.openEdges,3);assert.equal(open.volumeMm3,null)
  assert.throws(()=>g.parseTriangles(new TextEncoder().encode('v 0 0 0\\nf 1 2 3').buffer,'obj'))
  assert.throws(()=>p.makeShape({shape:'box',width:999,height:20,thickness:3,text:''}))
})
test('keychain and raised text remain closed and bounded',async()=>{
  const g=await load('src/lib/studio/geometry.ts'), p=await load('src/lib/studio/parametric.ts')
  const mask=new Uint8Array(5000);mask[2550]=1
  const a=g.analyzeTriangles(p.makeShape({shape:'keychain',width:60,height:25,thickness:3,text:'A'},mask))
  assert.equal(a.openEdges,0);assert.equal(a.nonManifoldEdges,0);assert.ok(a.volumeMm3>0)
})
test('3MF rejects malformed and oversized archives',async()=>{
  const {check3mf}=await load('src/lib/studio/archive.ts')
  assert.throws(()=>check3mf(new ArrayBuffer(16)))
  const b=new ArrayBuffer(68),d=new DataView(b)
  d.setUint32(0,0x02014b50,true);d.setUint32(20,1,true);d.setUint32(24,40*1024*1024,true)
  d.setUint32(46,0x06054b50,true);d.setUint16(56,1,true)
  assert.throws(()=>check3mf(b))
})
test('migration grants, ownership, idempotency and budget gates',async()=>{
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
    const q=(s,p=[])=>db.query(s,p)
    const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',req='00000000-0000-4000-8000-000000000003',key='00000000-0000-4000-8000-000000000004'
    await q('insert into auth.users values($1),($2)',[owner,other])
    const priv=await q("select has_function_privilege('authenticated','public.studio_allocate(uuid,text,text,text,jsonb,text,integer)','execute') as allowed")
    assert.equal(priv.rows[0].allowed,false)
    const p=(await q("select (public.studio_allocate($1,'Model','','upload','{}','stl',134)).*",[owner])).rows[0]
    await q("update studio_projects set state='ready' where id=$1",[p.id])
    await assert.rejects(q('select studio_attach_request($1,$2,$3)',[req,p.id,other]))
    const a=await q('select studio_attach_request($1,$2,$3) as id',[req,p.id,owner])
    const b=await q('select studio_attach_request($1,$2,$3) as id',[req,p.id,owner])
    assert.equal(a.rows[0].id,b.rows[0].id)
    await assert.rejects(q("select studio_reserve_operation($1,$2,$3,'pi_test',100)",[owner,p.id,key]))
    await q("update studio_provider_settings set enabled=true,budget_cents=20,daily_cents=20,monthly_cents=20,price_cents=100,provider_cost_cents=10")
    const r=await q("select studio_reserve_operation($1,$2,$3,'pi_test',100) as id",[owner,p.id,key])
    const again=await q("select studio_reserve_operation($1,$2,$3,'pi_test',100) as id",[owner,p.id,key])
    assert.equal(r.rows[0].id,again.rows[0].id)
    const claim=await q('select studio_claim_operation($1) as first,studio_claim_operation($1) as second',[r.rows[0].id])
    assert.equal(claim.rows[0].first,true);assert.equal(claim.rows[0].second,false)
    await q("select studio_reserve_operation($1,$2,gen_random_uuid(),'pi_test2',100)",[owner,p.id])
    await assert.rejects(q("select studio_reserve_operation($1,$2,gen_random_uuid(),'pi_test3',100)",[owner,p.id]))
    await assert.rejects(q("select studio_reserve_operation($1,$2,$3,'pi_other',100)",[owner,p.id,key]))
  }finally{await db.close()}
})
