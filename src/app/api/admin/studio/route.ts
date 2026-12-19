import { getCurrentUserAndRole,hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { MESHY_MODELS } from '@/lib/studio/meshy-options'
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
  const keys=['budget_cents','daily_cents','monthly_cents','price_cents','provider_cost_cents','user_daily_limit','max_concurrent','credit_unit_cost_micros'] as const
  const values:Record<string,number|null>={}
  for(const k of keys){
    if((k==='price_cents'||k==='provider_cost_cents'||k==='credit_unit_cost_micros')&&b[k]==null){values[k]=null;continue}
    const n=Number(b[k]);if(!Number.isSafeInteger(n)||n<0||n>100000000||((k==='price_cents'||k==='credit_unit_cost_micros')&&n===0)||(k==='user_daily_limit'&&n>1000)||(k==='max_concurrent'&&n>100))return reply({error:'Invalid'},400)
    values[k]=n
  }
  if(b.enabled===true && (!values.budget_cents||!values.daily_cents||!values.monthly_cents||!values.provider_cost_cents))return reply({error:'Set budget and pricing first'},400)
  const modes=b.allowed_modes,models=b.allowed_models
  if(!Array.isArray(modes)||!modes.length||modes.some(m=>!['text','image'].includes(m))||!Array.isArray(models)||!models.length||models.some(m=>!(MESHY_MODELS as readonly string[]).includes(m)))return reply({error:'Invalid modes or models'},400)
  if(b.enabled===true&&(!values.user_daily_limit||!values.max_concurrent))return reply({error:'Set limits first'},400)
  const {error}=await admin.from('studio_provider_settings').update({...values,allowed_modes:modes,allowed_models:models,enabled:b.enabled===true,updated_at:new Date().toISOString()}).eq('provider','meshy')
  return error?reply({error:'Unavailable'},503):reply({ok:true})
}
