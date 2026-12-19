import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

// Two hourly passes quarantine an input before removal. Paid or unresolved work keeps its input.
export async function cleanStudioInputs() {
  const db=createAdminClient(), cutoff=new Date(Date.now()-3600000).toISOString()
  const {data:projects,error}=await db.from('studio_projects').select('id,owner_id,path,ext,state,updated_at')
    .eq('mode','image').in('state',['ready','pending']).is('archived_at',null).lt('updated_at',cutoff).limit(10)
  if(error)throw new Error('Input cleanup unavailable')
  for(const p of projects??[]) {
    if(!['png','jpg','webp'].includes(p.ext??'')||p.path!=='studio/'+p.owner_id+'/'+p.id+'.'+p.ext)continue
    const [{data:ops,error:oe},{data:buys,error:be},{count,error:fe}]=await Promise.all([
      db.from('studio_operations').select('state,provider_task,provider_status').eq('project_id',p.id).eq('owner_id',p.owner_id),
      db.from('studio_purchases').select('state').eq('project_id',p.id).eq('owner_id',p.owner_id),
      db.from('request_files').select('id',{count:'exact',head:true}).eq('studio_project_id',p.id),
    ])
    if(oe||be||fe||count||!ops?.some(o=>o.state==='succeeded'&&o.provider_task&&o.provider_status==='SUCCEEDED')||
      ops.some(o=>o.state==='reserved'||o.state==='running')||
      buys?.some(b=>['checkout_pending','paid','dispatching','running','review','refund_pending'].includes(b.state)))continue
    if(p.state==='ready') {
      await db.from('studio_projects').update({state:'pending',updated_at:new Date().toISOString()})
        .eq('id',p.id).eq('owner_id',p.owner_id).eq('state','ready').eq('path',p.path)
      continue
    }
    // A pending upload has no completed operation and was excluded above.
    const removed=await db.storage.from('request-files').remove([p.path])
    if(removed.error)continue
    await db.from('studio_projects').update({state:'draft',path:null,ext:null,bytes:0,updated_at:new Date().toISOString()})
      .eq('id',p.id).eq('owner_id',p.owner_id).eq('state','pending').eq('path',p.path)
  }
}