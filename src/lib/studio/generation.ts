import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { meshy,type GenerationInput,type ProviderTask } from './providers'
import { parseMeshyOptions,type MeshyOptions } from './meshy-options'
import { studioUsage } from './finance'
import { loadStudioImage } from './image-storage'
import { providerFailure,failureCategory,failureFinance } from './errors'

export const generationEnabled = () => process.env.MESHY_STUDIO_GENERATION_ENABLED==='true' && process.env.STUDIO_PROVIDER_TERMS_CONFIRMED==='true' && Boolean(process.env.MESHY_API_KEY)

export async function imageInput(path:string,ext:string):Promise<GenerationInput>{
  const image=await loadStudioImage(path,ext)
  return {kind:'image',imageDataUri:'data:image/'+image.format+';base64,'+image.bytes.toString('base64')}
}

// Only provider-fetched task data is trusted. The claim prevents duplicate
// downloads and terminal states cannot be overwritten by out-of-order events.
export function recoverableStudioResult(o:{state:string;administrative?:boolean;provider_status?:string|null;provider_progress?:number|null;result_unavailable?:string[]|null}){
  return o.state==='failed'&&o.administrative===true&&o.provider_status==='SUCCEEDED'&&o.provider_progress!=null&&o.provider_progress<100&&o.result_unavailable?.includes('glb')===true
}

export async function syncGeneration(id:string,owner?:string,force=false):Promise<void>{
  const admin=createAdminClient()
  let query=admin.from('studio_operations').select('id,owner_id,state,provider_task,generation_options,last_checked_at,deleted_at,administrative,provider_status,provider_progress,result_unavailable')
    .eq('id',id).in('state',['running','failed']).is('deleted_at',null)
  if(owner)query=query.eq('owner_id',owner)
  const {data:op,error}=await query.maybeSingle()
  if(error||!op||!op.provider_task||!op.generation_options)return
  if(recoverableStudioResult(op)){
    const {data:reopened,error:reopenError}=await admin.from('studio_operations').update({state:'running',result_claimed:false,result_claimed_at:null,result_unavailable:op.result_unavailable.filter((asset:string)=>asset!=='glb')})
      .eq('id',id).eq('owner_id',op.owner_id).eq('state','failed').eq('administrative',true).eq('provider_status','SUCCEEDED').is('deleted_at',null).select('id').maybeSingle()
    if(reopenError||!reopened)return
  }else if(op.state!=='running')return
  const cutoff=new Date(Date.now()-5000).toISOString()
  if(!force){
    const {data:claim,error:ce}=await admin.from('studio_operations').update({last_checked_at:new Date().toISOString()})
      .eq('id',id).eq('state','running').or('last_checked_at.is.null,last_checked_at.lt.'+cutoff).select('id').maybeSingle()
    if(ce||!claim)return
  }
  const t=await meshy.get(op.provider_task)
  if(t.id!==op.provider_task)throw new Error('Task mismatch')
  await applyTask(op.id,op.owner_id,t,parseMeshyOptions(op.generation_options))
}
async function applyTask(id:string,owner:string,t:ProviderTask,options:MeshyOptions|null){
  const admin=createAdminClient()
  if(!options)throw new Error('options')
  const {data:costOp}=await admin.from('studio_operations').select('credit_unit_cost_micros,actual_cost_micros,consumed_credits').eq('id',id).maybeSingle().throwOnError()
  const usage=studioUsage(t,costOp?.credit_unit_cost_micros)
  const costPatch=costOp?.actual_cost_micros == null &&
    (costOp?.consumed_credits == null || costOp.consumed_credits === usage.consumed_credits) ? usage : {}
  if(t.status==='FAILED'||t.status==='CANCELED'){
    const {error}=await admin.from('studio_operations').update({state:'failed',provider_status:t.status,provider_progress:t.progress,...providerFailure(t.task_error),...costPatch})
      .eq('id',id).eq('state','running').eq('result_claimed',false).or('provider_status.is.null,provider_status.neq.SUCCEEDED')
    if(error)throw new Error('update')
    return
  }
  if(t.status!=='SUCCEEDED'){
    let update=admin.from('studio_operations').update({provider_status:t.status,provider_progress:t.progress})
      .eq('id',id).eq('state','running').eq('result_claimed',false).or('provider_status.is.null,provider_status.neq.SUCCEEDED')
    if(t.status==='PENDING')update=update.or('provider_status.is.null,provider_status.eq.PENDING')
    const {error}=await update
    if(error)throw new Error('update')
    return
  }
  const expires=t.expires_at
  if(!Number.isSafeInteger(expires)||!Number.isSafeInteger(t.finished_at)||!t.output?.model_urls?.glb)throw new Error('Missing result metadata')
  const files:Record<string,string>={}
  for(const [name,url] of Object.entries(t.output.model_urls))if(url&&/^(glb|obj|mtl|stl|3mf|fbx|usdz)$/.test(name))files[name]='provider:'+name
  for(const [i,set] of (t.output?.texture_urls??[]).slice(0,8).entries())for(const [kind,url] of Object.entries(set))
    if(url&&/^(base_color|metallic|roughness|normal|metallic_roughness|emission)$/.test(kind))files['texture_'+i+'_'+kind]='provider:texture_'+i+'_'+kind
  if(files.obj&&!files.mtl)delete files.obj
  const sizes:Record<string,number>={provider_expires_at:expires!,provider_finished_at:t.finished_at!}
  const {error}=await admin.from('studio_operations').update({state:'succeeded',provider_status:'SUCCEEDED',provider_progress:100,...costPatch,result_files:files,result_sizes:sizes,result_unavailable:[],result_path:null,result_claimed:false})
    .eq('id',id).eq('state','running').is('deleted_at',null).eq('result_claimed',false)
  if(error)throw new Error('update')
}
export async function cancelGeneration(id:string,owner:string){
  const admin=createAdminClient()
  const {data:op}=await admin.from('studio_operations').select('provider_task,state,generation_options').eq('id',id).eq('owner_id',owner).maybeSingle()
  if(!op?.provider_task||!op.generation_options||op.state!=='running')throw new Error('not_found')
  const t=await meshy.get(op.provider_task)
  if(t.status!=='PENDING')throw new Error('not_pending')
  // Meshy returns 409 if the task started between GET and DELETE.
  await meshy.cancelPending(op.provider_task)
  const {error}=await admin.from('studio_operations').update({state:'failed',provider_status:'CANCELED',provider_progress:0})
    .eq('id',id).eq('state','running').eq('result_claimed',false).or('provider_status.is.null,provider_status.neq.SUCCEEDED')
  if(error)throw new Error('update')
}
export async function generationView(owner:string,id?:string,before?:string){
  const admin=createAdminClient()
  let q=admin.from('studio_operations').select('id,project_id,state,provider_status,provider_progress,result_files,result_sizes,result_unavailable,consumed_credits,created_at,generation_options,administrative,result_claimed,result_claimed_at,provider_error_code,provider_error_type')
    .eq('owner_id',owner).not('generation_options','is',null).is('deleted_at',null)
  if(id)q=q.eq('id',id)
  else if(before)q=q.lt('created_at',before)
  const {data,error}=await q.order('created_at',{ascending:false}).limit(id?1:50)
  if(error)throw new Error('unavailable')
  const projectIds=[...new Set((data??[]).map(o=>o.project_id).filter(Boolean))]
  const {data:projects}=projectIds.length?await admin.from('studio_projects').select('id,title,mode,settings')
    .eq('owner_id',owner).in('id',projectIds):{data:[]}
  const byId=new Map((projects??[]).map(p=>[p.id,p]))
  const {data:payments,error:paymentError}=projectIds.length?await admin.from('studio_purchases')
    .select('operation_id,state,paid_at,refunded_cents,price_cents,refund_status').eq('owner_id',owner).in('operation_id',(data??[]).map(o=>o.id)):{data:[],error:null}
  const byOperation=new Map((payments??[]).map(p=>[p.operation_id,p]))
  return (data??[]).map(o=>{
    const project=byId.get(o.project_id)
    const options=parseMeshyOptions(o.generation_options)
    const expires=o.result_sizes?.provider_expires_at
    const providerExpired=Number.isSafeInteger(expires)&&expires<=Date.now()
    const files=o.state==='succeeded'?Object.entries(o.result_files??{})
      .filter(([name,path])=>!name.includes('.part.')&&(!providerExpired||!String(path).startsWith('provider:'))).map(([name])=>name):[]
    const hasProvider=files.some(name=>String(o.result_files?.[name]).startsWith('provider:'))
      return {id:o.id,project:o.project_id,state:o.state,status:o.provider_status,progress:o.provider_progress,
        failure:o.state==='failed'&&!recoverableStudioResult(o)?failureCategory(o.provider_error_code,o.provider_error_type):null,
        finance:o.state==='failed'?failureFinance({credits:o.consumed_credits,administrative:o.administrative,purchase:byOperation.get(o.id),purchaseLookupOk:!paymentError}):[],
      tier:o.generation_options?.tier??null,title:project?.title??null,mode:project?.mode??null,
      favorite:project?.settings?.studio_favorite===true,geometry:options?.resolution??null,
      textureResolution:options?.texture?options.textureResolution:null,pbr:options?.texture??false,
      finishedAt:o.result_sizes?.provider_finished_at??null,expiresAt:hasProvider?expires??null:null,
      stage:o.state==='succeeded'&&providerExpired&&!files.length?'expired':recoverableStudioResult(o)?'retry':o.state==='succeeded'?'ready':o.state==='failed'?'failed':o.provider_status==='SUCCEEDED'?(o.result_claimed&&Date.now()-Date.parse(o.result_claimed_at)<300000?'saving':o.result_claimed_at||!Object.keys(o.result_files??{}).length?'retry':'preparing'):o.state==='reserved'||o.provider_status==='PENDING'?'queued':'generating',
      recoverable:recoverableStudioResult(o),files,sizes:o.result_sizes??{},partial:Boolean(o.result_unavailable?.length),created:o.created_at}
  })
}

/** Resume completed provider tasks even when the owner has closed the Studio. */
export async function resumeStudioGenerations(){
  if(!generationEnabled())return
  const admin=createAdminClient()
  const {data,error}=await admin.from('studio_operations').select('id').or('state.eq.running,and(state.eq.failed,administrative.eq.true,provider_status.eq.SUCCEEDED,provider_progress.lt.100,result_unavailable.cs.["glb"])')
    .not('generation_options','is',null).not('provider_task','is',null).is('deleted_at',null)
    .order('last_checked_at',{ascending:true,nullsFirst:true}).limit(3)
  if(error)throw new Error('unavailable')
  await Promise.all((data??[]).map(op=>syncGeneration(op.id).catch(()=>undefined)))
}
