import { verifyMeshySecret } from '@/lib/studio/providers'
import { createAdminClient } from '@/lib/supabase/admin'
import { reply } from '@/lib/studio/server'
import { legacyWebhook } from '@/lib/studio/legacy-webhook'
import { syncGeneration } from '@/lib/studio/generation'
export const maxDuration=60
export async function POST(request:Request){
  if(!verifyMeshySecret(request.headers.get('x-meshy-api-webhook-secret-key')))return reply({error:'Unauthorized'},401)
  if(Number(request.headers.get('content-length')??0)>16384)return reply({error:'Too large'},413)
  const legacyRequest=request.clone()
  const body=await request.text().catch(()=>'')
  if(body.length>16384)return reply({error:'Too large'},413)
  let id:unknown
  try{id=JSON.parse(body).id}catch{return reply({error:'Invalid'},400)}
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return reply({error:'Invalid'},400)
  const admin=createAdminClient()
  const {data:op,error}=await admin.from('studio_operations').select('id,generation_options').eq('provider','meshy').eq('provider_task',id).maybeSingle()
  if(error)return reply({error:'Unavailable'},503)
  if(!op)return reply({ok:true})
  if(!op.generation_options)return legacyWebhook(legacyRequest)
  try{await syncGeneration(op.id,undefined,true);return reply({ok:true})}
  catch{return reply({error:'Unavailable'},503)}
}
