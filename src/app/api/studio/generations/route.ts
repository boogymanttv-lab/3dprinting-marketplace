import { studioContext,reply } from '@/lib/studio/server'
import { generationView } from '@/lib/studio/generation'
import { publicTiers,purchaseViews } from '@/lib/studio/purchase'
export const dynamic='force-dynamic'
export async function GET(){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const [tiers,purchases,generations]=await Promise.all([publicTiers(c.isSuperAdmin),purchaseViews(c.user.id),generationView(c.user.id)])
  return reply({tiers,purchases,generations,canGenerateDirect:c.isSuperAdmin})
}
export async function POST(){return reply({error:'Използвай потвърденото плащане за генерация.'},405)}
