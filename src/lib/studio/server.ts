import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NextResponse } from 'next/server'
import { MATERIALS, TECHNOLOGIES } from '@/lib/manufacturing/spec'
import { validStudioPrompt } from './prompt'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MODEL = ['stl','obj','3mf','step','stp'] as const
export const IMAGE = ['png','jpg','webp'] as const
export const reply = (data:object,status=200) => NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}})
export async function studioContext() {
  const client=await createClient()
  const {data:{user}}=await client.auth.getUser()
  if(!user)return null
  const admin=createAdminClient()
  const {data:profile,error}=await admin.from('profiles').select('is_deactivated,role').eq('id',user.id).maybeSingle()
  if(error||!profile||profile.is_deactivated)return null
  return {user,admin,isSuperAdmin:profile.role==='super_admin'}
}
export function parseProject(input:unknown) {
  if(!input || typeof input!=='object')return null
  const b=input as Record<string,unknown>, title=typeof b.title==='string'?b.title.trim():''
  const description=typeof b.description==='string'?(b.mode==='text'?b.description:b.description.trim()):''
  const mode=String(b.mode??'draft'), ext=b.ext==null?null:String(b.ext).toLowerCase()
  const bytes=ext?Number(b.bytes):0
  if(mode==='text'&&!validStudioPrompt(description))return null
  if(!title||title.length>120||description.length>2000||!['draft','upload','parametric','text','image'].includes(mode))return null
  if(ext && (!( [...MODEL,...IMAGE] as readonly string[]).includes(ext) || !Number.isInteger(bytes) || bytes<16 || bytes>((IMAGE as readonly string[]).includes(ext)?(mode==='image'?20971520:5242880):26214400)))return null
  const raw=(b.settings && typeof b.settings==='object'?b.settings:{}) as Record<string,unknown>
  const settings:Record<string,unknown>={}
  for(const key of ['style','detail','material','technology'] as const) {
    const v=raw[key]
    if(typeof v==='string' && v.length<=40 && (key!=='material'||!v||(MATERIALS as readonly string[]).includes(v)) && (key!=='technology'||!v||(TECHNOLOGIES as readonly string[]).includes(v)))settings[key]=v
  }
  for(const key of ['x','y','z','quantity'] as const) {
    const n=Number(raw[key]); if(Number.isFinite(n)&&n>0&&n<=(key==='quantity'?100000:5000)&&(key!=='quantity'||Number.isInteger(n)))settings[key]=n
  }
  if(typeof raw.requirements==='string')settings.requirements=raw.requirements.slice(0,1000)
  return {title,description,mode,ext,bytes,settings}
}
export const projectFields='id,title,description,mode,settings,ext,bytes,state,updated_at'
export async function readHead(response:Response,limit=4096):Promise<Uint8Array> {
  const reader=response.body?.getReader()
  if(!reader)return new Uint8Array()
  const out=new Uint8Array(limit);let n=0
  try {while(n<limit){const {done,value}=await reader.read();if(done)break;const part=value.subarray(0,limit-n);out.set(part,n);n+=part.length}} finally {await reader.cancel().catch(()=>{})}
  return out.slice(0,n)
}
