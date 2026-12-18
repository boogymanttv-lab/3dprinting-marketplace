import { getCurrentUserAndRole,hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { reply,UUID } from '@/lib/studio/server'
async function authorized(){const {user,role}=await getCurrentUserAndRole();return !!user&&hasMinRole(role,'super_admin')}
export async function POST(request:Request){
  if(!await authorized())return reply({error:'Forbidden'},403)
  const b=await request.json().catch(()=>null) as Record<string,unknown>|null
  if(!b)return reply({error:'Invalid'},400)
  const admin=createAdminClient()
  if(b.action==='moderate'){
    if(typeof b.id!=='string'||!UUID.test(b.id)||!['approved','rejected','pending'].includes(String(b.state)))return reply({error:'Invalid'},400)
    const {error}=await admin.from('studio_projects').update({moderation:b.state}).eq('id',b.id)
    return error?reply({error:'Unavailable'},503):reply({ok:true})
  }
  const keys=['budget_cents','daily_cents','monthly_cents','price_cents','provider_cost_cents'] as const
  const values:Record<string,number|null>={}
  for(const k of keys){
    if((k==='price_cents'||k==='provider_cost_cents')&&b[k]==null){values[k]=null;continue}
    const n=Number(b[k]);if(!Number.isSafeInteger(n)||n<0||n>100000000||(k==='price_cents'&&n===0))return reply({error:'Invalid'},400)
    values[k]=n
  }
  if(b.enabled===true && (!values.budget_cents||!values.daily_cents||!values.monthly_cents||!values.price_cents||values.provider_cost_cents==null))return reply({error:'Set budget and pricing first'},400)
  const {error}=await admin.from('studio_provider_settings').update({...values,enabled:b.enabled===true,updated_at:new Date().toISOString()}).eq('provider','meshy')
  return error?reply({error:'Unavailable'},503):reply({ok:true})
}
