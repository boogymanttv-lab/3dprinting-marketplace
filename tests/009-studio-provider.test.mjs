import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import ts from 'typescript'
const src=await readFile(new URL('../src/lib/studio/providers.ts',import.meta.url),'utf8')
const options=await readFile(new URL('../src/lib/studio/meshy-options.ts',import.meta.url),'utf8')
const prompt=await readFile(new URL('../src/lib/studio/prompt.ts',import.meta.url),'utf8')
const errors=await readFile(new URL('../src/lib/studio/errors.ts',import.meta.url),'utf8')
// Supply the real constant-time primitive without importing the server-only marker.
import { timingSafeEqual } from 'node:crypto'
function provider(env,fetch){
  const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const mod={exports:{}},opt={exports:{}},pr={exports:{}},er={exports:{}}
  vm.runInNewContext(ts.transpileModule(errors,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:er.exports})
  vm.runInNewContext(ts.transpileModule(options,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:opt.exports})
  vm.runInNewContext(ts.transpileModule(prompt,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:pr.exports})
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>n==='node:crypto'?{timingSafeEqual}:n==='./meshy-options'?opt.exports:n==='./prompt'?pr.exports:n==='./errors'?er.exports:{},process:{env},fetch,Buffer,URL,AbortSignal,Uint8Array,Number,Error,Promise,setTimeout})
  return mod.exports
}
test('disabled provider cannot create or fetch an untrusted asset',async()=>{
  let calls=0
  const p=provider({},async()=>{calls++;throw Error('network')})
  await assert.rejects(p.meshy.create({kind:'text',prompt:'test'},{paidAndReserved:true}))
  await assert.rejects(p.downloadMeshyAsset('https://127.0.0.1/private'))
  assert.equal(p.verifyMeshySecret('x','y'),false)
  assert.equal(p.verifyMeshySecret('secret','secret'),true)
  assert.equal(calls,0)
})
test('provider create is single attempt; task reads use v2',async()=>{
  const calls=[]
  const p=provider({MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_BILLING_ENABLED:'true',STUDIO_PRICING_APPROVED:'true',STUDIO_PROVIDER_TERMS_CONFIRMED:'true',MESHY_API_KEY:'synthetic'},async(url,options)=>{
    calls.push({url,method:options.method,body:options.body})
    return {ok:false,status:503}
  })
  await assert.rejects(p.meshy.create({kind:'text',prompt:'test'},{paidAndReserved:true}))
  assert.equal(calls.length,1);assert.equal(calls[0].method,'POST')
  assert.ok(calls[0].url.endsWith('/openapi/v2/text-to-3d'))
  assert.equal(JSON.parse(calls[0].body).target_formats[0],'glb')
})
test('successful fixture status is exposed without a paid request',async()=>{
  const p=provider({MESHY_API_KEY:'synthetic'},async()=>({ok:true,json:async()=>({id:'task-1',status:'IN_PROGRESS',progress:42})}))
  const t=await p.meshy.get('task-1')
  assert.equal(t.progress,42);assert.equal(t.status,'IN_PROGRESS')
})
test('prompt boundary rejects oversized and blank input before provider access',async()=>{
  let calls=0
  const p=provider({MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_BILLING_ENABLED:'true',STUDIO_PRICING_APPROVED:'true',
    STUDIO_PROVIDER_TERMS_CONFIRMED:'true',MESHY_API_KEY:'synthetic'},async()=>{
    calls++;return {ok:true,json:async()=>({result:'task-fixture'})}
  })
  for(const prompt of ['', '   ', 'x'.repeat(801)])await assert.rejects(p.meshy.create({kind:'text',prompt},{paidAndReserved:true}))
  assert.equal(calls,0)
  await p.meshy.create({kind:'text',prompt:'x'.repeat(800)},{paidAndReserved:true})
  assert.equal(calls,1)
})
