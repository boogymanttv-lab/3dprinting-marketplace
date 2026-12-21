import { boundedAsset } from '@/lib/studio/asset-stream'
import { meshy } from '@/lib/studio/providers'
import { objBundle,trustedAsset } from '@/lib/studio/obj-bundle'
import { STUDIO_GLB_LIMIT,STUDIO_GLB_PART_BYTES } from '@/lib/studio/glb'
import { studioContext,UUID,reply } from '@/lib/studio/server'
export const maxDuration=60
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  const name=new URL(request.url).searchParams.get('name')??'glb'
  if(!UUID.test(id)||!/^(glb|obj|stl|3mf|fbx|usdz|texture_[0-7]_(base_color|metallic|roughness|normal|metallic_roughness|emission))$/.test(name))return reply({error:'Not found'},404)
  const {data:p}=await c.admin.from('studio_operations').select('result_files,result_sizes,provider_task').eq('id',id).eq('owner_id',c.user.id)
    .eq('state','succeeded').is('deleted_at',null).maybeSingle()
  const path=p?.result_files?.[name]
  if(path==='provider:'+name){
    const expires=p?.result_sizes?.provider_expires_at
    if(!Number.isSafeInteger(expires)||expires<=Date.now()||!p?.provider_task)return reply({error:'Срокът за изтегляне е изтекъл.'},410)
    const params=new URL(request.url).searchParams
    if(!params.has('stream'))return reply({...(name==='obj'&&params.has('download')?{filename:'model-obj.zip'}:{}),url:'/api/studio/generations/'+id+'/file?name='+name+'&stream=1'+(params.has('download')?'&download=1':'')})
    try{
      const task=await meshy.get(p.provider_task)
      const raw=task.output?.model_urls?.[name]
      if(task.status!=='SUCCEEDED'||!task.expires_at||task.expires_at<=Date.now()||!raw)return reply({error:'Файлът е недостъпен.'},410)
      if(name==='obj'&&params.has('download')){
        const body=await objBundle(task,AbortSignal.timeout(55000))
        return new Response(body,{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="model-obj.zip"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
      }
      const url=trustedAsset(raw)
      const response=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(55000)})
      if(!response.ok||!response.body)return reply({error:'Файлът е недостъпен.'},503)
      const headers=new Headers({'Content-Type':name==='glb'?'model/gltf-binary':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
      const length=response.headers.get('content-length');if(length)headers.set('Content-Length',length)
      if(params.has('download'))headers.set('Content-Disposition','attachment; filename="model.'+name+'"')
      return new Response(boundedAsset(response),{headers})
    }catch{return reply({error:'Файлът временно е недостъпен.'},503)}
  }
  if(typeof path!=='string'||!path.startsWith('studio/generated/'+c.user.id+'/'+id+'/'))return reply({error:'Not found'},404)
  if(name==='glb'&&p?.result_files?.['glb.part.0']){
    const bytes=p.result_sizes?.glb
    if(!Number.isSafeInteger(bytes)||bytes<=STUDIO_GLB_PART_BYTES||bytes>STUDIO_GLB_LIMIT)return reply({error:'Файлът е недостъпен.'},503)
    const count=Math.ceil(bytes/STUDIO_GLB_PART_BYTES)
    const base=path.slice(0,-'.part-0'.length)
    const parts=Array.from({length:count},(_,index)=>p.result_files['glb.part.'+index])
    if(!path.endsWith('.glb.part-0')||parts.some((part,index)=>part!==base+'.part-'+index))return reply({error:'Файлът е недостъпен.'},503)
    const {data,error}=await c.admin.storage.from('request-files').createSignedUrls(parts,300)
    if(error||data?.length!==count||data.some((part,index)=>!part.signedUrl||part.path!==parts[index]))return reply({error:'Файлът е недостъпен.'},503)
    return reply({parts:data.map(part=>part.signedUrl),bytes})
  }
  const {data,error}=await c.admin.storage.from('request-files').createSignedUrl(path,120,new URL(request.url).searchParams.get('download')==='1'?{download:'model.'+name}:undefined)
  return error||!data?reply({error:'Файлът е недостъпен.'},503):reply({url:data.signedUrl})
}
