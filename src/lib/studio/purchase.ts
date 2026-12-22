import 'server-only'
import type Stripe from 'stripe'
import { billing,type BillingContext } from '@/lib/stripe'
import { check,objectId } from '@/lib/billing/policy'
import { createAdminClient } from '@/lib/supabase/admin'
import { meshy,ProviderRejected } from './providers'
import { imageInput } from './generation'
import { parseMeshyOptions } from './meshy-options'
import { validStudioPrompt } from './prompt'

export const studioPaymentsEnabled=()=>process.env.STUDIO_BILLING_ENABLED==='true' &&
  process.env.MESHY_STUDIO_GENERATION_ENABLED==='true' && process.env.STUDIO_PRICING_APPROVED==='true' &&
  process.env.STUDIO_PROVIDER_TERMS_CONFIRMED==='true' && Boolean(process.env.MESHY_API_KEY)
// New public purchases require separate confirmation of the provider agreement. Existing paid work still dispatches.
export const studioPublicCheckoutEnabled=()=>studioPaymentsEnabled() && process.env.STUDIO_PUBLIC_WHITE_LABEL_APPROVED==='true'
export const TIERS=['standard','premium','ultra'] as const
export { MESHY_FORMATS as FORMATS } from './meshy-options'
export function estimatedCredits(texture:boolean,resolution:string,textureResolution='2k'){
  return 20+(texture?10+(textureResolution==='8k'?5:0):0)+(resolution==='standard'?0:5)
}
export async function publicTiers(administrative=false){
  if(administrative ? !(process.env.MESHY_STUDIO_GENERATION_ENABLED==='true' && process.env.STUDIO_PROVIDER_TERMS_CONFIRMED==='true' && process.env.MESHY_API_KEY) : !studioPublicCheckoutEnabled())return []
  const a=createAdminClient()
  const [{data:cfg},{data:tiers,error}]=await Promise.all([
    a.from('studio_provider_settings').select('enabled,budget_cents,daily_cents,monthly_cents,user_daily_limit,max_concurrent,allowed_models,allowed_modes,credit_unit_cost_micros').eq('provider','meshy').maybeSingle(),
    a.from('studio_price_tiers').select('tier,label,price_cents,model,cost_cents,max_credits,texture,resolution,texture_resolution').eq('enabled',true)
  ])
  if(error||!cfg?.enabled||!cfg.budget_cents||!cfg.daily_cents||!cfg.monthly_cents||!cfg.user_daily_limit||!cfg.max_concurrent
    ||!cfg.credit_unit_cost_micros)return []
  return (tiers??[]).filter(t=>(administrative||t.price_cents>0)&&t.cost_cents>0&&
    t.max_credits>=estimatedCredits(t.texture,t.resolution,t.texture_resolution)&&cfg.allowed_models.includes(t.model)&&
    (!administrative||t.max_credits*cfg.credit_unit_cost_micros<=t.cost_cents*10000))
    .sort((a,b)=>TIERS.indexOf(a.tier)-TIERS.indexOf(b.tier))
    .map(t=>({id:t.tier as typeof TIERS[number],label:t.label,price:t.price_cents as number|null,
      resolution:t.resolution as string,texture:t.texture as boolean,textureResolution:t.texture?t.texture_resolution:null,pbr:t.texture as boolean}))
}

export async function beginStudioCheckout(owner:string,project:string,key:string,tier:string,formats:string[]){
  check(studioPublicCheckoutEnabled(),409,'Услугата не е активирана.')
  const ctx=await billing()
  const {data:input,error:inputError}=await ctx.admin.from('studio_projects').select('mode,description,state,archived_at,moderation')
    .eq('id',project).eq('owner_id',owner).maybeSingle()
  check(!inputError&&input&&!input.archived_at&&input.moderation!=='rejected'&&
    (input.mode==='text'?validStudioPrompt(input.description):input.mode==='image'&&input.state==='ready'),400,'Провери описанието или изображението.')
  const a=ctx.admin
  const {data:cfg,error:configError}=await a.from('studio_provider_settings').select('credit_unit_cost_micros').eq('provider','meshy').maybeSingle()
  check(!configError&&cfg?.credit_unit_cost_micros,409,'Покупката временно е недостъпна.')
  const {data:raw,error}=await a.rpc('studio_purchase_reserve',{p_owner:owner,p_project:project,p_key:key,p_tier:tier,p_formats:formats})
  const p=Array.isArray(raw)?raw[0]:raw
  check(!error&&p?.id,409,'Покупката е недостъпна или бюджетът е изчерпан.')
  check(p.state==='checkout_pending',409,'Покупката вече се обработва.')
  if(p.session_id){
    const previous=await ctx.stripe.checkout.sessions.retrieve(p.session_id)
    check(previous.livemode===Boolean(ctx.live)&&previous.status==='open'&&previous.url&&previous.client_reference_id===p.id&&
      previous.metadata?.studio_purchase_ref===p.id&&previous.amount_total===p.price_cents&&previous.currency==='eur',409)
    return {url:previous.url,id:p.id}
  }
  const expires=Math.floor(Date.parse(p.created_at)/1000)+45*60
  check(expires>=Math.floor(Date.now()/1000)+30*60,409,'Резервацията изтича. Изчакай проверката ѝ.')
  const metadata={studio_purchase_ref:p.id}
  const session=await ctx.stripe.checkout.sessions.create({
    mode:'payment',payment_method_types:['card'],adaptive_pricing:{enabled:false},expires_at:expires,
    client_reference_id:p.id,metadata,payment_intent_data:{metadata},
    line_items:[{price_data:{currency:'eur',unit_amount:p.price_cents,product_data:{name:'3DPrintingBG AI Studio · '+p.label}},quantity:1}],
    success_url:ctx.base+'/studio?purchase='+p.id,cancel_url:ctx.base+'/studio?cancelPurchase='+p.id
  },{idempotencyKey:'studio-checkout-'+p.id})
  check(session.livemode===Boolean(ctx.live)&&session.mode==='payment'&&session.amount_total===p.price_cents&&
    session.currency==='eur'&&session.metadata?.studio_purchase_ref===p.id&&session.url,503)
  const {error:e}=await a.from('studio_purchases').update({session_id:session.id,updated_at:new Date().toISOString()})
    .eq('id',p.id).eq('state','checkout_pending').or('session_id.is.null,session_id.eq.'+session.id)
  check(!e,503)
  return {url:session.url,id:p.id}
}

type Purchase={id:string;owner_id:string;project_id:string;price_cents:number;session_id:string|null;payment_intent_id:string|null;
  charge_id:string|null;operation_id:string|null;options:unknown;state:string;refund_id:string|null}
async function purchase(ctx:BillingContext,id:string):Promise<Purchase|null>{
  const {data,error}=await ctx.admin.from('studio_purchases').select('*').eq('id',id).maybeSingle()
  check(!error,503)
  return data as Purchase|null
}
async function markFailure(ctx:BillingContext,p:Purchase,code:string,review=false,providerError?:ProviderRejected){
  if(p.operation_id&&!review)await ctx.admin.from('studio_operations').update({state:'failed',...providerError?.failure}).eq('id',p.operation_id).eq('state','running').throwOnError()
  await ctx.admin.from('studio_purchases').update({state:review?'review':'failed',failure_code:code,updated_at:new Date().toISOString()})
    .eq('id',p.id).eq('state','dispatching').throwOnError()
}
export async function dispatchStudioPurchase(ctx:BillingContext,id:string){
  if(!studioPaymentsEnabled())return
  const p=await purchase(ctx,id)
  if(!p||p.state!=='paid'||!p.operation_id)return
  const {data:cfg,error:ce}=await ctx.admin.from('studio_provider_settings').select('enabled,credit_unit_cost_micros').eq('provider','meshy').maybeSingle()
  if(ce||!cfg?.enabled||!cfg.credit_unit_cost_micros)return
  const options=parseMeshyOptions(p.options)
  if(!options)return
  // Validate inputs before claiming; no provider request has been made yet.
  const {data:project,error:pe}=await ctx.admin.from('studio_projects').select('mode,description,path,ext,state,moderation,archived_at')
    .eq('id',p.project_id).eq('owner_id',p.owner_id).maybeSingle()
  const {data:claimed,error}=await ctx.admin.rpc('studio_purchase_claim',{p_id:id})
  if(error||!claimed)return
  let input:Parameters<typeof meshy.create>[0]
  try{
    await ctx.admin.from('studio_operations').update({credit_unit_cost_micros:cfg.credit_unit_cost_micros})
      .eq('id',p.operation_id).eq('state','running').is('credit_unit_cost_micros',null).throwOnError()
    if(pe||!project||project.archived_at||project.moderation==='rejected')throw new Error()
    if(project.mode==='text'&&validStudioPrompt(project.description))input={kind:'text',prompt:project.description}
    else if(project.mode==='image'&&project.state==='ready'&&project.path&&project.ext)input=await imageInput(project.path,project.ext)
    else throw new Error()
  }catch{await markFailure(ctx,p,'input_unavailable');return}
  try{
    const task=await meshy.create(input,{paidAndReserved:true},options)
    const {error:e}=await ctx.admin.from('studio_operations').update({provider_task:task.id,provider_status:task.status,provider_progress:task.progress})
      .eq('id',p.operation_id).eq('state','running')
    if(e)throw new Error()
    await ctx.admin.from('studio_purchases').update({state:'running',updated_at:new Date().toISOString()}).eq('id',id).eq('state','dispatching').throwOnError()
  }catch(e){
    // A timeout may already have incurred cost. Never repeat the provider POST.
    await markFailure(ctx,p,e instanceof ProviderRejected?'provider_rejected':'dispatch_uncertain',!(e instanceof ProviderRejected),e instanceof ProviderRejected?e:undefined)
  }
}

async function creditDraft(ctx:BillingContext,id:string){
  const {error}=await ctx.admin.rpc('studio_credit_draft',{p_id:id})
  check(!error,503)
}
export async function handleStudioEvent(ctx:BillingContext,event:Stripe.Event):Promise<boolean>{
  if(event.account)return false
  if(event.type==='charge.refunded'||event.type==='charge.updated'||event.type.startsWith('charge.dispute.')){
    const obj=event.data.object as unknown as {id:string;charge?:string|{id:string};metadata?:Record<string,string>}
    const chargeId=event.type.startsWith('charge.dispute.')?objectId(obj.charge):obj.id
    if(!chargeId)return false
    if(!event.type.startsWith('charge.dispute.')&&!obj.metadata?.studio_purchase_ref)return false
    const charge=await ctx.stripe.charges.retrieve(chargeId,{expand:['balance_transaction']})
    const id=charge.metadata?.studio_purchase_ref
    if(!id)return false
    const p=await purchase(ctx,id)
    check(p&&p.payment_intent_id&&charge.id===chargeId&&charge.livemode===Boolean(ctx.live)&&objectId(charge.payment_intent)===p.payment_intent_id&&
      charge.currency==='eur'&&charge.amount===p.price_cents&&charge.amount_refunded<=p.price_cents,503)
    const bt=charge.balance_transaction
    const fee=bt&&typeof bt!=='string'&&bt.currency==='eur'?bt.fee:null
    const patch:Record<string,unknown>={updated_at:new Date().toISOString()}
    if(fee!==null){patch.stripe_fee_cents=fee;patch.balance_transaction_id=objectId(bt)}
    if(charge.amount_refunded>0){
      patch.refunded_cents=charge.amount_refunded
      patch.state=charge.amount_refunded===p.price_cents?'refunded':'review'
    }
    if(event.type.startsWith('charge.dispute.')){
      const dispute=await ctx.stripe.disputes.retrieve(obj.id)
      check(dispute.livemode===Boolean(ctx.live)&&objectId(dispute.charge)===chargeId&&dispute.currency==='eur',503)
      patch.dispute_id=dispute.id;patch.dispute_status=dispute.status
    }
    await ctx.admin.from('studio_purchases').update(patch).eq('id',p.id).throwOnError()
    return true
  }
  if(!['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed','refund.created','refund.updated','refund.failed'].includes(event.type))return false
  const obj=event.data.object as unknown as {id:string;metadata?:Record<string,string>}
  const id=obj.metadata?.studio_purchase_ref
  if(!id)return false
  check(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)&&!event.account&&event.livemode===Boolean(ctx.live),503)
  const p=await purchase(ctx,id)
  check(p,503)
  if(event.type.startsWith('checkout.session.')){
    const session=await ctx.stripe.checkout.sessions.retrieve(obj.id,{expand:['payment_intent.latest_charge.balance_transaction']})
    check(session.livemode===Boolean(ctx.live)&&session.mode==='payment'&&session.client_reference_id===id&&
      session.metadata?.studio_purchase_ref===id&&session.currency==='eur'&&session.amount_total===p.price_cents&&
      (!p.session_id||p.session_id===session.id),503)
    if(session.status==='expired'){
      if(session.payment_status!=='paid')await ctx.admin.from('studio_purchases').update({state:'expired',session_id:session.id,updated_at:new Date().toISOString()})
        .eq('id',id).eq('state','checkout_pending').throwOnError()
      return true
    }
    if(session.payment_status!=='paid'||session.status!=='complete')return true
    const pi=session.payment_intent
    check(pi&&typeof pi!=='string'&&pi.livemode===Boolean(ctx.live)&&pi.status==='succeeded'&&
      pi.currency==='eur'&&pi.amount===p.price_cents&&pi.amount_received===p.price_cents&&
      pi.metadata.studio_purchase_ref===id&&!pi.transfer_data&&!pi.application_fee_amount,503)
    const charge=pi.latest_charge
    check(charge&&typeof charge!=='string'&&charge.paid&&charge.livemode===Boolean(ctx.live)&&charge.currency==='eur'&&
      charge.amount===p.price_cents,503)
    const bt=charge.balance_transaction
    const fee=bt&&typeof bt!=='string'&&bt.currency==='eur'?bt.fee:null
    const {error}=await ctx.admin.rpc('studio_purchase_confirm',{p_id:id,p_session:session.id,p_intent:pi.id,p_charge:charge.id,
      p_amount:p.price_cents,p_fee:fee,p_balance:objectId(bt)??null})
    check(!error,503)
    await dispatchStudioPurchase(ctx,id)
    return true
  }
  if(event.type==='refund.updated'||event.type==='refund.created'||event.type==='refund.failed'){
    const refund=await ctx.stripe.refunds.retrieve(obj.id)
    check(refund.metadata?.studio_purchase_ref===id&&objectId(refund.payment_intent)===p.payment_intent_id&&
      refund.currency==='eur'&&refund.amount===p.price_cents,503)
    const state=refund.status==='succeeded'?'refunded':refund.status==='failed'||refund.status==='canceled'?'review':'refund_pending'
    await ctx.admin.from('studio_purchases').update({state,refund_id:refund.id,refund_status:refund.status,
      refunded_cents:refund.status==='succeeded'?refund.amount:0,updated_at:new Date().toISOString()}).eq('id',id).throwOnError()
    if(refund.status==='succeeded')await creditDraft(ctx,id)
    return true
  }
  return false
}

export async function refundStudioPurchase(id:string){
  check(process.env.STUDIO_REFUNDS_ENABLED==='true',409,'Възстановяванията са изключени.')
  const ctx=await billing(),p=await purchase(ctx,id)
  check(p&&['failed','paid'].includes(p.state)&&p.payment_intent_id&&p.charge_id,409,'Само непредоставена услуга подлежи на възстановяване.')
  const {data:claimed,error}=await ctx.admin.from('studio_purchases').update({state:'refund_pending',updated_at:new Date().toISOString()})
    .eq('id',id).eq('state',p.state).select('id').maybeSingle()
  check(!error&&claimed,409)
  if(p.state==='paid'&&p.operation_id)await ctx.admin.from('studio_operations').update({state:'failed'})
    .eq('id',p.operation_id).eq('state','reserved').throwOnError()
  try{
    const pi=await ctx.stripe.paymentIntents.retrieve(p.payment_intent_id)
    check(pi.livemode===Boolean(ctx.live)&&pi.status==='succeeded'&&pi.currency==='eur'&&pi.amount_received===p.price_cents&&
      pi.metadata.studio_purchase_ref===id&&objectId(pi.latest_charge)===p.charge_id,503)
    const charge=await ctx.stripe.charges.retrieve(p.charge_id)
    check(charge.livemode===Boolean(ctx.live)&&objectId(charge.payment_intent)===pi.id&&charge.amount_refunded===0,409)
    const r=await ctx.stripe.refunds.create({payment_intent:pi.id,amount:p.price_cents,metadata:{studio_purchase_ref:id}},
      {idempotencyKey:'studio-refund-'+id})
    await ctx.admin.from('studio_purchases').update({refund_id:r.id,refund_status:r.status,
      state:r.status==='succeeded'?'refunded':r.status==='failed'||r.status==='canceled'?'review':'refund_pending',refunded_cents:r.status==='succeeded'?r.amount:0})
      .eq('id',id).throwOnError()
    if(r.status==='succeeded')await creditDraft(ctx,id)
  }catch{
    await ctx.admin.from('studio_purchases').update({state:'review',failure_code:'refund_uncertain'}).eq('id',id).eq('state','refund_pending')
    throw new Error('Възстановяването изисква сверяване.')
  }
}
export async function purchaseViews(owner:string){
  const {data,error}=await createAdminClient().from('studio_purchases').select('id,project_id,label,price_cents,state,refund_status,operation_id,created_at')
    .eq('owner_id',owner).order('created_at',{ascending:false}).limit(50)
  if(error)return []
  return (data??[]).map(p=>({id:p.id,project:p.project_id,label:p.label,price:p.price_cents,state:p.state,
    refund:p.refund_status,operation:p.operation_id,created:p.created_at}))
}
export async function reconcileStudioPurchaseStates(){
  const a=createAdminClient()
  const {data}=await a.from('studio_purchases').select('id,operation_id,max_credits').eq('state','running').not('operation_id','is',null).limit(50)
  for(const p of data??[]){
    const {data:o}=await a.from('studio_operations').select('state,consumed_credits').eq('id',p.operation_id).maybeSingle()
    if(o&&['succeeded','failed'].includes(o.state))await a.from('studio_purchases').update({
      state:o.state==='succeeded'?'fulfilled':'failed',failure_code:o.consumed_credits>p.max_credits?'credit_limit_exceeded':o.state==='failed'?'provider_failed':null,updated_at:new Date().toISOString()
    }).eq('id',p.id).eq('state','running')
  }
}

/** Only release a hold after Stripe confirms that the session cannot be paid. */
export async function cancelStudioCheckout(owner:string,id:string){
  const ctx=await billing(),p=await purchase(ctx,id)
  check(p&&p.owner_id===owner&&p.state==='checkout_pending'&&p.session_id,409)
  let session=await ctx.stripe.checkout.sessions.retrieve(p.session_id)
  check(session.livemode===Boolean(ctx.live)&&session.metadata?.studio_purchase_ref===id&&session.client_reference_id===id,503)
  if(session.status==='open')session=await ctx.stripe.checkout.sessions.expire(session.id)
  check(session.status==='expired'&&session.payment_status!=='paid',409,'Плащането вече се обработва.')
  await ctx.admin.from('studio_purchases').update({state:'expired',updated_at:new Date().toISOString()})
    .eq('id',id).eq('state','checkout_pending').throwOnError()
}
export async function resumePaidStudio(){
  if(!studioPaymentsEnabled())return
  const a=createAdminClient()
  const {data:pending}=await a.from('studio_purchases').select('id').eq('state','paid').limit(3)
  await a.from('studio_purchases').update({state:'review',failure_code:'checkout_unbound',updated_at:new Date().toISOString()})
    .eq('state','checkout_pending').is('session_id',null).lt('created_at',new Date(Date.now()-46*60000).toISOString())
  const {data:expired}=await a.from('studio_purchases').select('id,owner_id,session_id').eq('state','checkout_pending')
    .not('session_id','is',null).lt('created_at',new Date(Date.now()-46*60000).toISOString()).limit(10)
  if(!pending?.length&&!expired?.length)return
  const ctx=await billing()
  for(const p of pending??[])await dispatchStudioPurchase(ctx,p.id).catch(()=>undefined)
  for(const p of expired??[]){
    // Never mark a complete session paid here. Only a signed webhook can do that.
    try{
      const s=await ctx.stripe.checkout.sessions.retrieve(p.session_id)
      if(s.livemode===Boolean(ctx.live)&&s.status==='expired'&&s.payment_status!=='paid'&&s.metadata?.studio_purchase_ref===p.id)
        await a.from('studio_purchases').update({state:'expired',updated_at:new Date().toISOString()}).eq('id',p.id).eq('state','checkout_pending')
    }catch{/* retry on next run */}
  }
}
