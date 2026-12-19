import { verifyMeshySecret,meshy,downloadMeshyAsset } from '@/lib/studio/providers'
import { createAdminClient } from '@/lib/supabase/admin'
import { reply } from '@/lib/studio/server'
export const maxDuration=60
export async function legacyWebhook(request:Request){
  if(!verifyMeshySecret(request.headers.get('x-meshy-api-webhook-secret-key')))return reply({error:'Unauthorized'},401)
  const length=Number(request.headers.get('content-length')??0)
  if(length>16384)return reply({error:'Too large'},413)
  const body=await request.text().catch(()=>'')
  if(body.length>16384)return reply({error:'Too large'},413)
  let id:unknown
  try{id=JSON.parse(body).id}catch{return reply({error:'Invalid'},400)}
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return reply({error:'Invalid'},400)
  const admin=createAdminClient()
  const {data:op,error}=await admin.from('studio_operations').select('id,owner_id,state,result_claimed').eq('provider','meshy').eq('provider_task',id).maybeSingle()
  if(error)return reply({error:'Unavailable'},503)
  if(!op||op.state==='succeeded'||op.state==='failed')return reply({ok:true})
  try{
    // Never trust status or download URLs in a webhook body.
    const t=await meshy.get(id)
    if(t.status==='FAILED'||t.status==='CANCELED'){
      const {error:e}=await admin.from('studio_operations').update({state:'failed',provider_progress:t.progress}).eq('id',op.id).eq('state','running')
      return e?reply({error:'Unavailable'},503):reply({ok:true})
    }
    if(t.status!=='SUCCEEDED'){
      const {error:e}=await admin.from('studio_operations').update({provider_progress:t.progress}).eq('id',op.id).eq('state','running')
      return e?reply({error:'Unavailable'},503):reply({ok:true})
    }
    if(!t.output?.model_urls?.stl)throw new Error('Missing output')
    const {data:claim,error:ce}=await admin.from('studio_operations').update({result_claimed:true}).eq('id',op.id).eq('result_claimed',false).eq('state','running').select('id').maybeSingle()
    if(ce)throw new Error('Claim failed')
    if(!claim)return reply({ok:true},202)
    try{
      const data=await downloadMeshyAsset(t.output.model_urls.stl)
      const path='studio/generated/'+op.owner_id+'/'+op.id+'.stl'
      const upload=await admin.storage.from('request-files').upload(path,data,{contentType:'model/stl',upsert:true})
      if(upload.error)throw new Error('Storage failed')
      const {error:e}=await admin.from('studio_operations').update({state:'succeeded',provider_progress:100,result_path:path}).eq('id',op.id).eq('state','running')
      if(e)throw new Error('Update failed')
    }catch{
      await admin.from('studio_operations').update({result_claimed:false}).eq('id',op.id).eq('state','running')
      throw new Error('Result processing failed')
    }
    return reply({ok:true})
  }catch{return reply({error:'Unavailable'},503)}
}
