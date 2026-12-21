import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import ts from 'typescript'
import { readFile } from 'node:fs/promises'
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8')
const prompt=compile(await read('src/lib/studio/prompt.ts'),{}, {})
function compile(source,modules,env){
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const mod={exports:{}}
  vm.runInNewContext(js,{module:mod,exports:mod.exports,require:n=>n==='./prompt'?prompt:modules[n]??{},process:{env},Date,Number,Error,Promise})
  return mod.exports
}
async function fixture(fail=false){
  const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002'
  const p={id,owner_id:owner,project_id:'project',price_cents:149,session_id:'cs_test_fixture',payment_intent_id:null,
    operation_id:null,state:'checkout_pending',options:{model:'meshy-7.5',texture:true,resolution:'standard',formats:['glb']}}
  const op={id:'operation',state:'reserved',credit_unit_cost_micros:null},project={id:'project',owner_id:owner,mode:'text',description:'Cube',moderation:'approved'}
  const calls={provider:0,refund:0,checkout:0,reserve:0,params:null}
  const tables={studio_purchases:p,studio_operations:op,studio_projects:project,studio_provider_settings:{provider:'meshy',enabled:true,credit_unit_cost_micros:18685}}
  class Query{
    constructor(table){this.table=table;this.filters=[]}
    select(){return this} eq(k,v){this.filters.push([k,v]);return this} is(k,v){return this.eq(k,v)}
    update(v){this.patch=v;return this} or(){return this}
    result(){const row=tables[this.table];if(!row||this.filters.some(([k,v])=>row[k]!==v))return {data:null,error:null}
      if(this.patch)Object.assign(row,this.patch)
      return {data:{...row},error:null}}
    async maybeSingle(){return this.result()}
    async throwOnError(){return this.result()}
    then(ok,bad){return Promise.resolve(this.result()).then(ok,bad)}
  }
  const admin={from:t=>new Query(t),rpc:async(name,args)=>{
    if(name==='studio_purchase_reserve'){calls.reserve++;return {data:{...p},error:null}}
    if(name==='studio_credit_draft')return {data:null,error:null}
    if(name==='studio_purchase_confirm'){
      if(!p.operation_id){p.operation_id=op.id;p.state='paid';p.payment_intent_id=args.p_intent;p.charge_id=args.p_charge}
      return {data:op.id,error:null}
    }
    if(name==='studio_purchase_claim'){
      if(p.state!=='paid')return {data:false,error:null}
      p.state='dispatching';op.state='running';return {data:true,error:null}
    }
    throw Error('unexpected RPC '+name)
  }}
  const session={id:'cs_test_fixture',livemode:false,mode:'payment',status:'complete',payment_status:'paid',currency:'eur',
    amount_total:149,client_reference_id:id,metadata:{studio_purchase_ref:id},
    payment_intent:{id:'pi_fixture',livemode:false,status:'succeeded',currency:'eur',amount:149,amount_received:149,
      metadata:{studio_purchase_ref:id},latest_charge:{id:'ch_fixture',paid:true,livemode:false,currency:'eur',amount:149,
        balance_transaction:{id:'txn_fixture',currency:'eur',fee:30}}}}
  const ctx={admin,live:false,base:'http://localhost:3000',stripe:{checkout:{sessions:{retrieve:async()=>session,
      create:async(params,opts)=>{calls.checkout++;calls.params={params,opts};session.status='open';session.url='https://checkout.stripe.test/session';return session}}},
    paymentIntents:{retrieve:async()=>({...session.payment_intent,latest_charge:'ch_fixture'})},
    charges:{retrieve:async()=>({livemode:false,payment_intent:'pi_fixture',amount_refunded:0})},
    refunds:{create:async()=>{calls.refund++;return {id:'re_fixture',status:'succeeded',amount:149}}}}}
  const env={STUDIO_PUBLIC_WHITE_LABEL_APPROVED:'true',STUDIO_BILLING_ENABLED:'true',MESHY_STUDIO_GENERATION_ENABLED:'true',STUDIO_PRICING_APPROVED:'true',
    STUDIO_PROVIDER_TERMS_CONFIRMED:'true',MESHY_API_KEY:'synthetic'}
  const options=compile(await read('src/lib/studio/meshy-options.ts'),{},env)
  const policy={check:(v)=>{if(!v)throw Error('rejected')},objectId:v=>typeof v==='string'?v:v?.id}
  const provider={ProviderRejected:class extends Error{},meshy:{create:async()=>{calls.provider++;if(fail)throw Error('timeout');return {id:'task_fixture',status:'PENDING',progress:0}}}}
  const mod=compile(await read('src/lib/studio/purchase.ts'),{'@/lib/stripe':{billing:async()=>ctx},'@/lib/billing/policy':policy,'./meshy-options':options,
    './providers':provider,'./generation':{imageInput:async()=>({kind:'image'})}},env)
  return {mod,ctx,p,op,session,calls,env,event:{type:'checkout.session.completed',livemode:false,data:{object:{id:session.id,metadata:{studio_purchase_ref:id}}}}}
}
test('verified payment dispatches once; unpaid and mismatched sessions do not',async()=>{
  const f=await fixture()
  f.session.payment_status='unpaid';await f.mod.handleStudioEvent(f.ctx,f.event);assert.equal(f.calls.provider,0)
  f.session.payment_status='paid';f.session.amount_total=150
  await assert.rejects(f.mod.handleStudioEvent(f.ctx,f.event));assert.equal(f.calls.provider,0)
  f.session.amount_total=149;await f.mod.handleStudioEvent(f.ctx,f.event);await f.mod.handleStudioEvent(f.ctx,f.event)
  assert.equal(f.calls.provider,1);assert.equal(f.p.state,'running');assert.equal(f.op.provider_task,'task_fixture')
  assert.equal(f.op.credit_unit_cost_micros,18685)
})

test('invalid prompt cannot reserve, start checkout, or dispatch',async()=>{
  const f=await fixture()
  await f.ctx.admin.from('studio_projects').update({description:'x'.repeat(801)})
  await assert.rejects(f.mod.beginStudioCheckout(f.p.owner_id,f.p.project_id,'key','standard',['glb']))
  assert.equal(f.calls.reserve,0);assert.equal(f.calls.checkout,0);assert.equal(f.calls.provider,0)
  await f.mod.handleStudioEvent(f.ctx,f.event)
  assert.equal(f.calls.provider,0);assert.equal(f.p.state,'failed')
})
test('uncertain provider request is held for review and never retried',async()=>{
  const f=await fixture(true)
  await f.mod.handleStudioEvent(f.ctx,f.event);await f.mod.handleStudioEvent(f.ctx,f.event)
  assert.equal(f.calls.provider,1);assert.equal(f.p.state,'review');assert.equal(f.op.state,'running')
})
test('disabled flags prevent dispatch after verified payment',async()=>{
  const f=await fixture();f.env.STUDIO_BILLING_ENABLED='false'
  await f.mod.handleStudioEvent(f.ctx,f.event)
  assert.equal(f.p.state,'paid');assert.equal(f.calls.provider,0)
})

test('confirmed failure can be fully refunded once, with explicit enablement',async()=>{
  const f=await fixture();f.p.state='failed';f.p.payment_intent_id='pi_fixture';f.p.charge_id='ch_fixture'
  await assert.rejects(f.mod.refundStudioPurchase(f.p.id));assert.equal(f.calls.refund,0)
  f.env.STUDIO_REFUNDS_ENABLED='true';await f.mod.refundStudioPurchase(f.p.id)
  assert.equal(f.p.state,'refunded');assert.equal(f.p.refunded_cents,149);assert.equal(f.calls.refund,1)
  await assert.rejects(f.mod.refundStudioPurchase(f.p.id));assert.equal(f.calls.refund,1)
})

test('Checkout uses the server snapshot and platform charge, and reuses an open session',async()=>{
  const f=await fixture();f.p.session_id=null;f.p.created_at=new Date().toISOString()
  const a=await f.mod.beginStudioCheckout(f.p.owner_id,f.p.project_id,'key','standard',['glb'])
  const b=await f.mod.beginStudioCheckout(f.p.owner_id,f.p.project_id,'key','standard',['glb'])
  assert.equal(a.url,b.url);assert.equal(f.calls.checkout,1)
  assert.equal(f.calls.params.params.line_items[0].price_data.unit_amount,149)
  assert.equal(f.calls.params.params.line_items[0].price_data.currency,'eur')
  assert.equal(f.calls.params.params.payment_intent_data.application_fee_amount,undefined)
  assert.equal(f.calls.params.opts.idempotencyKey,'studio-checkout-'+f.p.id)
})

test('unverified white label blocks new checkout without stranding paid work',async()=>{
  const f=await fixture();delete f.env.STUDIO_PUBLIC_WHITE_LABEL_APPROVED
  await assert.rejects(f.mod.beginStudioCheckout(f.p.owner_id,f.p.project_id,'key','standard',['glb']))
  assert.equal(f.calls.checkout,0)
  await f.mod.handleStudioEvent(f.ctx,f.event)
  assert.equal(f.calls.provider,1)
})
