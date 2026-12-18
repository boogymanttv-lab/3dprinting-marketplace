import 'server-only'
import { timingSafeEqual } from 'node:crypto'

export type ProviderTask={id:string;status:'PENDING'|'IN_PROGRESS'|'SUCCEEDED'|'FAILED'|'CANCELED';progress:number;output?:{model_urls?:Record<string,string>}}
export type GenerationInput={kind:'text';prompt:string}|{kind:'image';imageDataUri:string}
export interface ModelProvider {
  create(input:GenerationInput,authorization:{paidAndReserved:true}):Promise<ProviderTask>
  get(id:string):Promise<ProviderTask>
}
const base='https://api.meshy.ai/openapi/v2'
const taskId=/^[a-zA-Z0-9_-]{1,128}$/
function task(value:unknown):ProviderTask {
  const t=value as ProviderTask
  if(!t||typeof t.id!=='string'||!taskId.test(t.id)||!['PENDING','IN_PROGRESS','SUCCEEDED','FAILED','CANCELED'].includes(t.status))throw new Error('Invalid provider response')
  return {...t,progress:Number.isFinite(t.progress)?Math.max(0,Math.min(100,t.progress)):0}
}
async function call(path:string,body?:object):Promise<unknown>{
  const key=process.env.MESHY_API_KEY
  if(!key)throw new Error('Provider unavailable')
  const attempts=body?1:3 // Never retry a create: the provider may already have charged.
  for(let i=0;i<attempts;i++){
    const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
    if(r.ok)return r.json()
    if(i===attempts-1||!(r.status===429||r.status>=500))throw new Error('Provider request failed')
    await new Promise(resolve=>setTimeout(resolve,300*(i+1)))
  }
  throw new Error('Provider request failed')
}
export const meshy:ModelProvider={
  async create(input,authorization){
    // No application route currently issues this authorization. Enable only after
    // implementing the paid reservation, explicit consent and budget transaction.
    if(process.env.MESHY_GENERATION_ENABLED!=='true'||authorization.paidAndReserved!==true)throw new Error('Generation disabled')
    if(input.kind==='text'){
      if(input.prompt.length<1||input.prompt.length>600)throw new Error('Invalid prompt')
      return task(await call('/text-to-3d',{prompt:input.prompt,should_texture:false,target_formats:['stl'],geometry_resolution:'standard'}))
    }
    if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.imageDataUri)||input.imageDataUri.length>7_000_000)throw new Error('Invalid image')
    return task(await call('/image-to-3d',{image_url:input.imageDataUri,should_texture:false,target_formats:['stl'],geometry_resolution:'standard'}))
  },
  async get(id){if(!taskId.test(id))throw new Error('Invalid task');return task(await call('/tasks/'+id))}
}
export function verifyMeshySecret(value:string|null,secret=process.env.MESHY_WEBHOOK_SECRET):boolean{
  if(!value||!secret)return false
  const a=Buffer.from(value),b=Buffer.from(secret)
  return a.length===b.length&&timingSafeEqual(a,b)
}
// Only explicitly allowlisted HTTPS hosts; no redirects or user-provided URLs.
export async function downloadMeshyAsset(url:string):Promise<Uint8Array>{
  const u=new URL(url)
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hostname!=='assets.meshy.ai')throw new Error('Untrusted asset')
  const r=await fetch(u,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)})
  if(!r.ok||!r.body)throw new Error('Asset unavailable')
  const limit=25*1024*1024
  if(Number(r.headers.get('content-length')??0)>limit)throw new Error('Asset too large')
  const reader=r.body.getReader(), chunks:Uint8Array[]=[];let n=0
  try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>limit)throw new Error('Asset too large');chunks.push(value)}}
  finally{await reader.cancel().catch(()=>{})}
  const out=new Uint8Array(n);let p=0;for(const c of chunks){out.set(c,p);p+=c.length}return out
}
