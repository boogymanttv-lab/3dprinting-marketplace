import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { meshy,type GenerationInput } from './providers'

// Internal preparation only. Call after reservePaidStudioOperation and explicit
// consent. No public route invokes this while generation is disabled.
export async function submitReservedOperation(id:string,input:GenerationInput){
  if(process.env.STUDIO_BILLING_ENABLED!=='true'||process.env.MESHY_GENERATION_ENABLED!=='true')throw new Error('Generation disabled')
  const admin=createAdminClient()
  const {data:claimed,error}=await admin.rpc('studio_claim_operation',{p_id:id})
  if(error||!claimed)throw new Error('Operation already claimed')
  // An ambiguous network failure stays running with no task ID for manual
  // reconciliation. Never retry a potentially charged provider POST.
  const task=await meshy.create(input,{paidAndReserved:true})
  const {error:e}=await admin.from('studio_operations').update({provider_task:task.id,provider_progress:task.progress}).eq('id',id).eq('state','running')
  if(e)throw new Error('Provider task requires reconciliation')
  return task
}
