import { studioContext,UUID,reply } from '@/lib/studio/server'
import { beginStudioCheckout,TIERS } from '@/lib/studio/purchase'
export const maxDuration=60
export async function POST(request:Request){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const b=await request.json().catch(()=>null)
  if(!b||!UUID.test(String(b.projectId))||!UUID.test(String(b.requestKey))||b.externalConsent!==true||
    !(TIERS as readonly string[]).includes(b.tier))
    return reply({error:'Провери настройките и съгласието.'},400)
  try{return reply(await beginStudioCheckout(c.user.id,b.projectId,b.requestKey,b.tier,['glb','obj','fbx','stl','usdz','3mf']))}
  catch{return reply({error:'Покупката е недостъпна. Провери състоянието в историята преди нов опит.'},409)}
}
