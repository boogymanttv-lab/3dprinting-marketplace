import { getCurrentUserAndRole,hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { reply,UUID } from '@/lib/studio/server'
import { MESHY_MODELS } from '@/lib/studio/meshy-options'
import { estimatedCredits,refundStudioPurchase,TIERS } from '@/lib/studio/purchase'
export const dynamic='force-dynamic'
async function authorized(){const {user,role}=await getCurrentUserAndRole();return !!user&&hasMinRole(role,'super_admin')}
export async function GET(){
  if(!await authorized())return reply({error:'Forbidden'},403)
  const a=createAdminClient()
  const [tiers,purchases]=await Promise.all([
    a.from('studio_price_tiers').select('*').order('tier'),
    a.from('studio_purchases').select('id,tier,label,price_cents,reserved_cents,max_credits,state,session_id,payment_intent_id,charge_id,stripe_fee_cents,balance_transaction_id,refund_id,refund_status,refunded_cents,dispute_id,dispute_status,failure_code,operation_id,created_at').order('created_at',{ascending:false}).limit(100)
  ])
  return tiers.error||purchases.error?reply({error:'Unavailable'},503):reply({tiers:tiers.data,purchases:purchases.data})
}
export async function POST(request:Request){
  if(!await authorized())return reply({error:'Forbidden'},403)
  const b=await request.json().catch(()=>null)
  if(!b)return reply({error:'Invalid'},400)
  if(b.action==='refund'){
    if(typeof b.id!=='string'||!UUID.test(b.id))return reply({error:'Invalid'},400)
    try{await refundStudioPurchase(b.id);return reply({ok:true})}catch{return reply({error:'Възстановяването е отказано или изисква сверяване.'},409)}
  }
  if(b.action!=='tier'||!TIERS.includes(b.tier)||typeof b.label!=='string'||!b.label.trim()||b.label.length>60||
    !MESHY_MODELS.includes(b.model)||!['standard','2k','4k'].includes(b.resolution)||!['2k','4k','8k'].includes(b.texture_resolution)||typeof b.texture!=='boolean'||typeof b.enabled!=='boolean'||
    !Number.isSafeInteger(b.price_cents)||b.price_cents<50||b.price_cents>9999999||
    !Number.isSafeInteger(b.cost_cents)||b.cost_cents<1||b.cost_cents>9999999||
    !Number.isSafeInteger(b.max_credits)||b.max_credits<estimatedCredits(b.texture,b.resolution,b.texture_resolution)||b.max_credits>1000)
    return reply({error:'Невалидна тарифа или недостатъчен лимит за кредити.'},400)
  const {error}=await createAdminClient().from('studio_price_tiers').update({
    label:b.label.trim(),enabled:b.enabled,price_cents:b.price_cents,model:b.model,resolution:b.resolution,
    texture:b.texture,texture_resolution:b.texture_resolution,cost_cents:b.cost_cents,max_credits:b.max_credits,updated_at:new Date().toISOString()
  }).eq('tier',b.tier)
  return error?reply({error:'Unavailable'},503):reply({ok:true})
}
