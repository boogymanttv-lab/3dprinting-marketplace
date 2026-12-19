import { studioContext,reply } from '@/lib/studio/server'
import { generationView } from '@/lib/studio/generation'
import { publicTiers,purchaseViews } from '@/lib/studio/purchase'
export const dynamic='force-dynamic'
export async function GET(){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {data:grants}=await c.admin.rpc('admin_privilege_active',{p_owner:c.user.id,p_kind:'ai'})
  const grant=grants?.[0]
  const {data:used}=grant?await c.admin.rpc('admin_privilege_ai_usage',{p_id:grant.id}):{data:0}
  const [allTiers,purchases,generations]=await Promise.all([publicTiers(c.isSuperAdmin||Boolean(grant)),purchaseViews(c.user.id),generationView(c.user.id)])
  const tiers=grant&&!c.isSuperAdmin?allTiers.filter(t=>grant.config.tiers.includes(t.id)):allTiers
  return reply({tiers,purchases,generations,canGenerateDirect:c.isSuperAdmin||Boolean(grant),privilege:grant?{tiers:grant.config.tiers,limit:grant.config.count,remaining:grant.config.count===null?null:Math.max(0,Number(grant.config.count)-(used??0)),expires:grant.ends_at}:null})
}
export async function POST(){return reply({error:'Използвай потвърденото плащане за генерация.'},405)}
