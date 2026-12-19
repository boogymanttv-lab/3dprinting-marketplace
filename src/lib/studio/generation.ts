import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { meshy,downloadMeshyAsset,AssetTooLarge,type GenerationInput,type ProviderTask } from './providers'
import { parseMeshyOptions,type MeshyOptions } from './meshy-options'
import { STUDIO_GLB_LIMIT,STUDIO_GLB_PART_BYTES,validateGlb } from './glb'

export const generationEnabled = () => process.env.MESHY_STUDIO_GENERATION_ENABLED==='true' && process.env.STUDIO_PROVIDER_TERMS_CONFIRMED==='true' && Boolean(process.env.MESHY_API_KEY)

const bucket='request-files'
export async function imageInput(path:string,ext:string):Promise<GenerationInput>{
  const admin=createAdminClient()
  const {data,error}=await admin.storage.from(bucket).download(path)
  if(error||!data||data.size>20*1024*1024)throw new Error('Invalid image')
  const bytes=Buffer.from(await data.arrayBuffer())
  const {default:sharp}=await import('sharp')
  const image=sharp(bytes,{limitInputPixels:40000000,failOn:'error'})
  const meta=await image.metadata()
  const format=ext==='jpg'?'jpeg':ext
  if(!['png','jpeg','webp'].includes(format)||meta.format!==format||!meta.width||!meta.height||meta.width<32||meta.height<32||meta.pages&&meta.pages>1)throw new Error('Invalid image')
  const normalized=await image.rotate().resize({width:2048,height:2048,fit:'inside',withoutEnlargement:true})
    .toFormat(meta.hasAlpha?'png':'jpeg',meta.hasAlpha?{}:{quality:90}).toBuffer()
  if(normalized.length>5*1024*1024)throw new Error('Invalid image')
  return {kind:'image',imageDataUri:'data:image/'+(meta.hasAlpha?'png':'jpeg')+';base64,'+normalized.toString('base64')}
}

async function persistAsset(admin:ReturnType<typeof createAdminClient>,url:string,path:string,limit:number){
  const bytes=await downloadMeshyAsset(url,limit)
  const glb=path.endsWith('.glb')
  if(glb)validateGlb(bytes.buffer)
  const partSize=glb?STUDIO_GLB_PART_BYTES:bytes.length
  const parts:string[]=[]
  for(let offset=0;offset<bytes.length;offset+=partSize){
    const target=(!glb||bytes.length<=STUDIO_GLB_PART_BYTES)?path:path+'.part-'+parts.length
    const data=bytes.subarray(offset,offset+partSize)
    const {error}=await admin.storage.from(bucket).upload(target,Buffer.from(data),{contentType:'application/octet-stream',upsert:true})
    if(error)throw new Error('storage')
    parts.push(target)
  }
  if(!parts.length)throw new Error('empty asset')
  return {bytes:bytes.length,parts}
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
  await applyTask(op.id,op.owner_id,t,parseMeshyOptions(op.generation_options))
}
async function applyTask(id:string,owner:string,t:ProviderTask,options:MeshyOptions|null){
  const admin=createAdminClient()
  if(!options)throw new Error('options')
  const {data:costOp}=await admin.from('studio_operations').select('credit_unit_cost_micros,result_sizes,result_unavailable').eq('id',id).maybeSingle()
  const credits=Number.isSafeInteger(t.consumed_credits)&&Number(t.consumed_credits)>=0?Number(t.consumed_credits):null
  const cost=credits!==null&&costOp?.credit_unit_cost_micros?credits*costOp.credit_unit_cost_micros:null
  const costPatch=cost!==null?{actual_cost_micros:cost}:{}
  if(t.status==='FAILED'||t.status==='CANCELED'){
    const {error}=await admin.from('studio_operations').update({state:'failed',provider_status:t.status,provider_progress:t.progress,consumed_credits:credits,...costPatch})
      .eq('id',id).eq('state','running').eq('result_claimed',false).or('provider_status.is.null,provider_status.neq.SUCCEEDED')
    if(error)throw new Error('update')
    return
  }
  if(t.status!=='SUCCEEDED'){
    let update=admin.from('studio_operations').update({provider_status:t.status,provider_progress:t.progress,consumed_credits:credits,...costPatch})
      .eq('id',id).eq('state','running').eq('result_claimed',false).or('provider_status.is.null,provider_status.neq.SUCCEEDED')
    if(t.status==='PENDING')update=update.or('provider_status.is.null,provider_status.eq.PENDING')
    const {error}=await update
    if(error)throw new Error('update')
    return
  }
  const {data:claim,error}=await admin.from('studio_operations').update({result_claimed:true,result_claimed_at:new Date().toISOString(),provider_status:'SUCCEEDED',provider_progress:100,consumed_credits:credits,...costPatch}).eq('id',id)
    .eq('state','running').is('deleted_at',null).or('result_claimed.eq.false,result_claimed_at.lt.'+new Date(Date.now()-300000).toISOString()).select('id,result_files').maybeSingle()
  if(error)throw new Error('claim')
  if(!claim)return
  try{
    const files:Record<string,string>={...((claim.result_files??{}) as Record<string,string>)}
    const sizes:Record<string,number>={...((costOp?.result_sizes??{}) as Record<string,number>)}
    const unavailable:string[]=Array.isArray(costOp?.result_unavailable)?costOp.result_unavailable as string[]:[]
    const assets:{name:string;url:string;path:string;limit:number}[]=[]
    for(const format of options.formats){
      const url=t.output?.model_urls?.[format]
      if(!url){if(format==='glb')throw new Error('Missing model');continue}
      assets.push({name:format,url,path:'studio/generated/'+owner+'/'+id+'/model.'+format,limit:format==='glb'?STUDIO_GLB_LIMIT:25*1024*1024})
    }
    const textures=t.output?.texture_urls??[]
    for(let i=0;i<Math.min(textures.length,8);i++)for(const key of ['base_color','metallic','roughness','normal','metallic_roughness','emission']){
      const url=textures[i]?.[key];if(!url)continue
      const name='texture_'+i+'_'+key
      assets.push({name,url,path:'studio/generated/'+owner+'/'+id+'/'+name+'.png',limit:8*1024*1024})
    }
    // Bound each invocation. Checkpoints make retries and cron recovery safe.
    const pending=assets.filter(asset=>!files[asset.name]&&!unavailable.includes(asset.name))
    for(const asset of pending.slice(0,pending[0]?.name==='glb'?1:2)){
      try{
        const saved=await persistAsset(admin,asset.url,asset.path,asset.limit)
        sizes[asset.name]=saved.bytes
        files[asset.name]=saved.parts[0]
        if(saved.parts.length>1)saved.parts.forEach((path,index)=>{files[asset.name+'.part.'+index]=path})
      }catch(e){
        if(!(e instanceof AssetTooLarge))throw e
        if(asset.name==='glb'){
          await admin.from('studio_operations').update({state:'failed',provider_status:'SUCCEEDED',provider_progress:100,consumed_credits:credits,result_unavailable:[...unavailable,'glb'],...costPatch})
            .eq('id',id).eq('state','running').throwOnError()
          return
        }
        unavailable.push(asset.name)
      }
      const {error:e}=await admin.from('studio_operations').update({result_files:files,result_sizes:sizes,result_unavailable:unavailable})
        .eq('id',id).eq('state','running').eq('result_claimed',true)
      if(e)throw new Error('checkpoint')
    }
    const complete=assets.every(asset=>Boolean(files[asset.name])||unavailable.includes(asset.name))
    const update=complete
      ? {state:'succeeded',provider_status:'SUCCEEDED',provider_progress:100,consumed_credits:credits,result_path:files.glb,result_files:files,result_sizes:sizes,result_unavailable:unavailable,...costPatch}
      : {provider_status:'SUCCEEDED',provider_progress:100,consumed_credits:credits,result_files:files,result_sizes:sizes,result_unavailable:unavailable,...costPatch,result_claimed:false,result_claimed_at:null}
    const {error:e}=await admin.from('studio_operations').update(update).eq('id',id).eq('state','running')
    if(e)throw new Error('update')
  }catch{
    await admin.from('studio_operations').update({result_claimed:false}).eq('id',id).eq('state','running')
    throw new Error('Result processing failed')
  }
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
export async function generationView(owner:string,id?:string){
  const admin=createAdminClient()
  let q=admin.from('studio_operations').select('id,project_id,state,provider_status,provider_progress,result_files,result_sizes,result_unavailable,consumed_credits,created_at,generation_options,administrative,result_claimed,result_claimed_at')
    .eq('owner_id',owner).not('generation_options','is',null).is('deleted_at',null)
  if(id)q=q.eq('id',id)
  const {data,error}=await q.order('created_at',{ascending:false}).limit(id?1:50)
  if(error)throw new Error('unavailable')
  return (data??[]).map(o=>({id:o.id,project:o.project_id,state:o.state,status:o.provider_status,progress:o.provider_progress,
    stage:recoverableStudioResult(o)?'retry':o.state==='succeeded'?'ready':o.state==='failed'?'failed':o.provider_status==='SUCCEEDED'?(o.result_claimed&&Date.now()-Date.parse(o.result_claimed_at)<300000?'saving':o.result_claimed_at||!Object.keys(o.result_files??{}).length?'retry':'preparing'):o.state==='reserved'||o.provider_status==='PENDING'?'queued':'generating',
    recoverable:recoverableStudioResult(o),files:o.state==='succeeded'?Object.keys(o.result_files??{}).filter(name=>!name.includes('.part.')):[],sizes:o.result_sizes??{},partial:Boolean(o.result_unavailable?.length),created:o.created_at}))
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
