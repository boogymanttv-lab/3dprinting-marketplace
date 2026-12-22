import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import sharp from 'sharp'
import { PGlite } from '@electric-sql/pglite'
const require=createRequire(import.meta.url)
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')
const prompt=compile(await read('src/lib/studio/prompt.ts'))
const errors=compile(await read('src/lib/studio/errors.ts'))
function compile(source,modules={},env={},globals={}){
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
  const mod={exports:{}}
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>n==='./prompt'?prompt:n==='./errors'?errors:n in modules?modules[n]:require(n),
    process:{env},Buffer,URL,Number,Error,Promise,Uint8Array,AbortSignal,setTimeout,...globals})
  return mod.exports
}
test('admin reservations require server role, configured costs and shared budgets',async()=>{
  const db=new PGlite()
  try{
    await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create table public.profiles(id uuid primary key,role text,is_deactivated boolean); create function auth.uid() returns uuid language sql stable as 'select null::uuid'; create table public.billing_documents(id uuid primary key default gen_random_uuid(),shop_id uuid not null,doc_type text not null,status text not null default 'draft',gross_cents integer not null default 0,related_document_id uuid references public.billing_documents(id),period_start date not null,period_end date not null); create schema storage; create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security; create table public.request_files(id uuid primary key default gen_random_uuid(),request_id uuid,owner_id uuid,kind text,ext text,name text,bytes integer,path text unique,state text default 'pending'); create function public.request_file_register(uuid,uuid,text,text,text,integer,text) returns uuid language plpgsql as $$ declare k uuid; begin insert into public.request_files(request_id,owner_id,kind,ext,name,bytes,path) values($1,$2,$3,$4,$5,$6,$7) returning id into k;return k;end $$; set \"printingbg.supabase_project_ref\"='gyzjiwuaczfjrkztwjzm';")
    for(const f of ['009-01-ai-studio.sql','009-02-meshy-studio-revision.sql','009-03-studio-platform-payments.sql','009-04-studio-admin-generation.sql','009-05-studio-conversion-reservations.sql'])
      await db.exec(await read('supabase/production/'+f))
    const q=(s,p=[])=>db.query(s,p)
    const a='00000000-0000-4000-8000-000000000001',u='00000000-0000-4000-8000-000000000002',k='00000000-0000-4000-8000-000000000003',k2='00000000-0000-4000-8000-000000000004'
    await q('insert into auth.users values($1),($2)',[a,u])
    await q("insert into profiles values($1,'super_admin',false),($2,'user',false)",[a,u])
    const project=(await q("select (studio_allocate($1,'Cube','A cube','text','{}',null,0)).id id",[a])).rows[0].id
    const reserve=(owner=a,key=k)=>q('select studio_admin_reserve($1,$2,$3,$4,$5) v',[owner,project,key,'standard',['glb','obj','fbx','stl','usdz','3mf']])
    await assert.rejects(reserve(u))
    await q("update studio_provider_settings set enabled=true,budget_cents=60,daily_cents=60,monthly_cents=60,user_daily_limit=3,max_concurrent=1")
    await q("update studio_price_tiers set enabled=true,price_cents=149,cost_cents=50,max_credits=35 where tier='standard'")
    await assert.rejects(reserve()) // no verified unit cost
    await q('update studio_provider_settings set credit_unit_cost_micros=10000')
    const r=(await reserve()).rows[0].v
    assert.equal(r.created,true);assert.equal((await reserve()).rows[0].v.id,r.id)
    assert.equal((await q('select price_cents,administrative,credit_unit_cost_micros from studio_operations where id=$1',[r.id])).rows[0].price_cents,null)
    assert.equal((await q('select count(*)::int n from studio_purchases')).rows[0].n,0)
    await assert.rejects(reserve(a,k2))
    await assert.rejects(q('select studio_purchase_reserve($1,$2,$3,$4,$5)',[a,project,k2,'standard',['glb']]))
    assert.equal((await q('select studio_admin_claim($1,$2) v',[r.id,u])).rows[0].v,false)
    assert.equal((await q('select studio_admin_claim($1,$2) v',[r.id,a])).rows[0].v,true)
    assert.equal((await q('select studio_admin_claim($1,$2) v',[r.id,a])).rows[0].v,false)
    assert.equal((await q("select has_function_privilege('authenticated','public.studio_admin_reserve(uuid,uuid,uuid,text,text[])','execute') v")).rows[0].v,false)
    await q("update studio_operations set state='succeeded',provider_task='original',result_sizes=jsonb_build_object('provider_expires_at',9999999999999::bigint) where id=$1",[r.id])
    const blend=(owner,key)=>q('select studio_reserve_blend($1,$2,$3) id',[owner,r.id,key])
    await assert.rejects(blend(u,k2))
    const conversion=(await blend(a,k2)).rows[0].id
    assert.equal((await blend(a,k2)).rows[0].id,conversion)
    assert.equal((await blend(a,'00000000-0000-4000-8000-000000000005')).rows[0].id,conversion)
    assert.equal((await q('select reserved_credits from studio_conversion_reservations where operation_id=$1',[conversion])).rows[0].reserved_credits,1)
    assert.equal((await q("select has_function_privilege('authenticated','public.studio_reserve_blend(uuid,uuid,uuid)','execute') v")).rows[0].v,false)
    await q("update studio_operations set result_sizes=jsonb_build_object('provider_expires_at',1) where id=$1",[r.id])
    await assert.rejects(blend(a,k2))
    await q("update profiles set is_deactivated=true where id=$1",[a])
    await assert.rejects(reserve())
    await q("select studio_allocate($1,'Image','','image','{}','png',20971520)",[u])
    await assert.rejects(q("select studio_allocate($1,'Image','','image','{}','png',20971521)",[u]))
    await assert.rejects(q("select studio_allocate($1,'Other','','upload','{}','png',5242881)",[u]))
  }finally{await db.close()}
})
function crc32(buf){
  let c=0xffffffff
  for(const x of buf){c^=x;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0)}
  return (c^0xffffffff)>>>0
}
function chunk(size){
  const data=Buffer.alloc(size,65);data.write('Comment\0')
  const type=Buffer.from('tEXt'),out=Buffer.alloc(size+12)
  out.writeUInt32BE(size,0);type.copy(out,4);data.copy(out,8)
  out.writeUInt32BE(crc32(out.subarray(4,8+size)),8+size);return out
}
test('valid 20 MiB PNG decodes, oversize and disguised content fail',async()=>{
  const {validateStudioImage,STUDIO_IMAGE_LIMIT}=compile(await read('src/lib/studio/image-validation.ts'),{sharp})
  const png=await sharp({create:{width:64,height:64,channels:3,background:'white'}}).png().toBuffer()
  const pieces=[];let remaining=STUDIO_IMAGE_LIMIT-png.length
  while(remaining>1024*1024+12){const c=chunk(1024*1024);pieces.push(c);remaining-=c.length}
  pieces.push(chunk(remaining-12))
  const exact=Buffer.concat([png.subarray(0,-12),...pieces,png.subarray(-12)])
  assert.equal(exact.length,STUDIO_IMAGE_LIMIT)
  assert.ok((await validateStudioImage(exact,'png')).bytes.length>0)
  await assert.rejects(validateStudioImage(Buffer.concat([exact,Buffer.from([0])]),'png'))
  await assert.rejects(validateStudioImage(png,'jpg'))
  await assert.rejects(validateStudioImage(Buffer.alloc(100),'png'))
})
test('admin provider requires generation and terms, paid path still requires billing',async()=>{
  const options=compile(await read('src/lib/studio/meshy-options.ts'))
  const calls=[]
  const env={MESHY_API_KEY:'synthetic',MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_PROVIDER_TERMS_CONFIRMED:'true'}
  const {meshy}=compile(await read('src/lib/studio/providers.ts'),{'./meshy-options':options,'server-only':{}},env,
    {fetch:async(url,init)=>{calls.push({url,init});return {ok:true,json:async()=>({result:'task-1'})}}})
  await assert.rejects(meshy.create({kind:'text',prompt:'cube'},{paidAndReserved:true}))
  const t=await meshy.create({kind:'image',imageDataUri:'data:image/png;base64,AAAA'},{adminAndReserved:true},
    {...options.DEFAULT_MESHY_OPTIONS,formats:[...options.MESHY_FORMATS]})
  assert.equal(t.id,'task-1');assert.equal(t.status,'PENDING')
  assert.ok(calls[0].url.endsWith('/openapi/v2/image-to-3d'))
  assert.equal(JSON.parse(calls[0].init.body).target_formats.length,6)
  env.MESHY_STUDIO_GENERATION_ENABLED='false'
  await assert.rejects(meshy.create({kind:'text',prompt:'cube'},{adminAndReserved:true}))
  assert.equal(calls.length,1)
})

test('20 MiB direct upload uses signed chunks and rejects untrusted locations',async()=>{
  const calls=[]
  let badLocation=false
  class Xhr {
    headers={}
    open(method,url){this.method=method;this.url=url}
    setRequestHeader(k,v){this.headers[k]=v}
    getResponseHeader(){return String(this.next)}
    upload={}
    send(chunk){this.next=Number(this.headers['Upload-Offset'])+chunk.size;this.status=204
      calls.push({method:this.method,url:this.url,headers:this.headers,size:chunk.size});this.onload()}
  }
  const fetch=async(url,init)=>{
    calls.push({method:init.method,url:String(url),headers:init.headers})
    return {ok:true,headers:{get:()=>badLocation?'https://evil.example/upload':'https://abc.storage.supabase.co/storage/v1/upload/resumable/sign/id'}}
  }
  const {uploadStudioImage}=compile(await read('src/lib/studio/resumable-upload.ts'),{},
    {NEXT_PUBLIC_SUPABASE_URL:'https://abc.supabase.co'},{fetch,XMLHttpRequest:Xhr,btoa,Math})
  const file={size:20*1024*1024,type:'image/png',slice:(a,b)=>({size:b-a})}
  const progress=[]
  await uploadStudioImage('studio/owner/id.png','synthetic',file,p=>progress.push(p))
  assert.equal(calls[0].method,'POST');assert.equal(calls[0].headers['x-signature'],'synthetic')
  assert.deepEqual(calls.slice(1).map(c=>c.size),[6291456,6291456,6291456,2097152])
  assert.equal(progress.at(-1),100)
  await assert.rejects(uploadStudioImage('x','synthetic',{...file,size:file.size+1},()=>{}))
  badLocation=true
  await assert.rejects(uploadStudioImage('x','synthetic',file,()=>{}))
})
test('tiers use configured values and canonical ordering',async()=>{
  const cfg={enabled:true,budget_cents:500,daily_cents:500,monthly_cents:500,user_daily_limit:3,max_concurrent:2,
    allowed_models:['meshy-7.5'],credit_unit_cost_micros:10000}
  const tier=(id,price)=>({tier:id,label:id,price_cents:price,model:'meshy-7.5',cost_cents:50,max_credits:40,
    texture:true,resolution:'4k',texture_resolution:'8k'})
  const rows=[tier('ultra',700),tier('standard',100),tier('premium',300)]
  const admin={from:name=>({select:()=>({eq:()=>name==='studio_provider_settings'?{maybeSingle:async()=>({data:cfg})}:Promise.resolve({data:rows})})})}
  const {publicTiers}=compile(await read('src/lib/studio/purchase.ts'),{'server-only':{},'@/lib/supabase/admin':{createAdminClient:()=>admin},
    '@/lib/stripe':{},'@/lib/billing/policy':{},'./providers':{},'./generation':{},'./meshy-options':{}},
    {MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_PROVIDER_TERMS_CONFIRMED:'true',MESHY_API_KEY:'synthetic'})
  const tiers=await publicTiers(true)
  assert.equal(Array.from(tiers,x=>x.id).join(','),'standard,premium,ultra')
  assert.equal(tiers[1].price,300);assert.equal(tiers[1].resolution,'4k');assert.equal(tiers[1].pbr,true)
  assert.equal((await publicTiers(false)).length,0)
})

test('stored formats can be downloaded repeatedly only by their owner',async()=>{
  const id='00000000-0000-4000-8000-000000000003',owner='00000000-0000-4000-8000-000000000001'
  const formats=['glb','obj','fbx','stl','usdz','3mf'],signed=[]
  const result_files=Object.fromEntries(formats.map(f=>[f,'studio/generated/'+owner+'/'+id+'/model.'+f]))
  let loggedIn=true,selectedOwner=owner,result_sizes={}
  const query={select(){return this},eq(key,v){if(key==='owner_id')selectedOwner=v;return this},is(){return this},
    async maybeSingle(){return {data:selectedOwner===owner?{result_files,result_sizes}:null}}}
  const admin={from:()=>query,storage:{from:()=>({createSignedUrl:async(path,ttl,opts)=>{
    signed.push({path,ttl,opts});return {data:{signedUrl:'https://example.test/file'}}
  },createSignedUrls:async paths=>({data:paths.map(path=>({path,signedUrl:'https://example.test/part'}))})})}}
  const {GET}=compile(await read('src/app/api/studio/generations/[id]/file/route.ts'),{'@/lib/studio/asset-stream':{},'@/lib/studio/obj-bundle':{},'@/lib/studio/providers':{meshy:{}},'@/lib/studio/glb':compile(await read('src/lib/studio/glb.ts')),'@/lib/studio/server':{
    studioContext:async()=>loggedIn?{user:{id:owner},admin}:null,UUID:/^[0-9a-f-]{36}$/,
    reply:(body,status=200)=>({body,status})
  }})
  for(const name of formats)for(let i=0;i<2;i++){
    const r=await GET({url:'https://example.test/api?download=1&name='+name},{params:Promise.resolve({id})})
    assert.equal(r.status,200);assert.equal(signed.at(-1).opts.download,'model.'+name)
  }
  assert.equal((await GET({url:'https://example.test/api?name=exe'},{params:Promise.resolve({id})})).status,404)
  const base=result_files.glb
  result_files.glb=result_files['glb.part.0']=base+'.part-0'
  result_files['glb.part.1']=base+'.part-1'
  result_sizes={glb:22*1024*1024}
  const multipart=()=>GET({url:'https://example.test/api?name=glb'},{params:Promise.resolve({id})})
  assert.equal((await multipart()).body.parts.length,2)
  result_files['glb.part.1']='studio/generated/another-owner/private.glb.part-1'
  assert.equal((await multipart()).status,503)
  loggedIn=false
  assert.equal((await GET({url:'https://example.test/api?name=glb'},{params:Promise.resolve({id})})).status,401)
})
test('admin endpoint rejects ordinary users and disabled generation before provider access',async()=>{
  let superAdmin=false
  let grants=[]
  const {adminGenerate}=compile(await read('src/lib/studio/admin-generation.ts'),{
    'server-only':{},'./server':{studioContext:async()=>({isSuperAdmin:superAdmin,user:{id:'fixture'},admin:{rpc:async()=>({data:grants,error:null})}}),reply:(body,status)=>({body,status})},
    './generation':{generationEnabled:()=>false},'./providers':{},'./meshy-options':{},'./purchase':{},'./image-storage':{StudioImageError:Error}
  })
  assert.equal((await adminGenerate({})).status,403)
  grants=[{id:'fixture-grant'}]
  assert.equal((await adminGenerate({})).status,409)
  grants=[]
  superAdmin=true
  assert.equal((await adminGenerate({})).status,409)
})

test('provider asset size is bounded before download',async()=>{
  const options=compile(await read('src/lib/studio/meshy-options.ts'))
  const provider=compile(await read('src/lib/studio/providers.ts'),{'server-only':{},'./meshy-options':options},{},{
    fetch:async()=>({ok:true,headers:{get:()=> '100'},body:{cancel:async()=>{}}})
  })
  await assert.rejects(provider.downloadMeshyAsset('https://assets.meshy.ai/test',10),provider.AssetTooLarge)
})
