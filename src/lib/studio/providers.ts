import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { DEFAULT_MESHY_OPTIONS,parseMeshyOptions,type MeshyOptions } from './meshy-options'
import { validStudioPrompt } from './prompt'
import { providerFailure } from './errors'

export type ProviderTask = {id:string;status:'PENDING'|'IN_PROGRESS'|'SUCCEEDED'|'FAILED'|'CANCELED';progress:number;consumed_credits?:number|null;expires_at?:number;finished_at?:number;thumbnail_url?:string|null;task_error?:{code?:string|null;type?:string|null}|null;
  output?:{model_urls?:Record<string,string>;texture_urls?:Record<string,string|null>[];thumbnail_url?:string|null};model_urls?:Record<string,string>;texture_urls?:Record<string,string|null>[]}
export type GenerationInput = {kind:'text';prompt:string}|{kind:'image';imageDataUri:string}
export interface ModelProvider {
  create(input:GenerationInput,authorization:{paidAndReserved:true}|{adminAndReserved:true},options?:MeshyOptions):Promise<ProviderTask>
  get(id:string):Promise<ProviderTask>
  cancelPending(id:string):Promise<void>
}
export class ProviderRejected extends Error {
  constructor(public failure=providerFailure(null),public status=0){super('Provider rejected request')}
}
const base='https://api.meshy.ai/openapi'
const taskId=/^[a-zA-Z0-9_-]{1,128}$/
function task(value:unknown):ProviderTask {
  const t=value as ProviderTask
  if(!t||typeof t.id!=='string'||!taskId.test(t.id)||!['PENDING','IN_PROGRESS','SUCCEEDED','FAILED','CANCELED'].includes(t.status))throw new Error('Invalid provider response')
  return {...t,output:{...t.output,model_urls:t.output?.model_urls??t.model_urls,texture_urls:t.output?.texture_urls??t.texture_urls},progress:Number.isFinite(t.progress)?Math.max(0,Math.min(100,t.progress)):0}
}
function createdTask(value:unknown):ProviderTask {
  const result=(value as {result?:unknown})?.result
  return typeof result==='string'?task({id:result,status:'PENDING',progress:0}):task(value)
}
async function call(path:string,method:'GET'|'POST'|'DELETE',body?:object):Promise<unknown>{
  const key=process.env.MESHY_API_KEY
  if(!key)throw new Error('Provider unavailable')
  const attempts=method==='GET'?3:1
  for(let i=0;i<attempts;i++){
    const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(r.ok)return method==='DELETE'?null:r.json()
    if(method==='POST'&&[400,401,402,403,404,422,429].includes(r.status)){
      const error=await r.json().catch(()=>null)
      throw new ProviderRejected(providerFailure(error),r.status)
    }
    if(i===attempts-1||!(r.status===429||r.status>=500))throw new Error('Provider request failed')
    await new Promise(resolve=>setTimeout(resolve,300*(i+1)))
  }
  throw new Error('Provider request failed')
}
export const meshy:ModelProvider={
  async create(input,authorization,options=DEFAULT_MESHY_OPTIONS){
    if(process.env.MESHY_STUDIO_GENERATION_ENABLED!=='true'||process.env.STUDIO_PROVIDER_TERMS_CONFIRMED!=='true'||!('adminAndReserved' in authorization ? authorization.adminAndReserved===true : authorization.paidAndReserved===true && process.env.STUDIO_BILLING_ENABLED==='true' && process.env.STUDIO_PRICING_APPROVED==='true'))throw new Error('Generation disabled')
    const o=parseMeshyOptions(options);if(!o)throw new Error('Invalid options')
    const body={ai_model:o.model,should_texture:o.texture,...(o.texture?{texture_model:'meshy-7',texture_resolution:o.textureResolution??'2k',enable_pbr:true}:{}),
      geometry_resolution:o.resolution,target_formats:o.formats,moderation:true}
    if(input.kind==='text'){
      if(!validStudioPrompt(input.prompt))throw new Error('Invalid prompt')
      return createdTask(await call('/v2/text-to-3d','POST',{...body,prompt:input.prompt}))
    }
    if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.imageDataUri)||input.imageDataUri.length>7_100_000)throw new Error('Invalid image')
    return createdTask(await call('/v2/image-to-3d','POST',{...body,image_url:input.imageDataUri}))
  },
  async get(id){if(!taskId.test(id))throw new Error('Invalid task');return task(await call('/v2/tasks/'+id,'GET'))},
  async cancelPending(id){if(!taskId.test(id))throw new Error('Invalid task');await call('/v2/tasks/'+id,'DELETE')}
}
export function verifyMeshySecret(value:string|null,secret=process.env.MESHY_WEBHOOK_SECRET):boolean{
  if(!value||!secret)return false
  const a=Buffer.from(value),b=Buffer.from(secret)
  return a.length===b.length&&timingSafeEqual(a,b)
}
export class AssetTooLarge extends Error {}
// Meshy signed assets only. Redirects and unbounded bodies are forbidden.
export async function downloadMeshyAsset(url:string,limit=25*1024*1024):Promise<Uint8Array>{
  const u=new URL(url)
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hostname!=='assets.meshy.ai')throw new Error('Untrusted asset')
  const r=await fetch(u,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)})
  if(!r.ok||!r.body)throw new Error('Asset unavailable')
  if(Number(r.headers.get('content-length')??0)>limit){await r.body.cancel();throw new AssetTooLarge('Asset too large')}
  const reader=r.body.getReader(), chunks:Uint8Array[]=[];let n=0
  try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit)throw new AssetTooLarge('Asset too large');chunks.push(value)}}
  finally{await reader.cancel().catch(()=>{})}
  const out=new Uint8Array(n);let p=0;for(const c of chunks){out.set(c,p);p+=c.length}return out
}
