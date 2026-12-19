import { studioContext,UUID,reply } from '@/lib/studio/server'
import { beginStudioCheckout,TIERS,FORMATS } from '@/lib/studio/purchase'
export const maxDuration=60
export async function POST(request:Request){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const b=await request.json().catch(()=>null)
  if(!b||!UUID.test(String(b.projectId))||!UUID.test(String(b.requestKey))||b.externalConsent!==true||
    !(TIERS as readonly string[]).includes(b.tier)||!Array.isArray(b.formats)||!b.formats.includes('glb')||
    b.formats.length>4||new Set(b.formats).size!==b.formats.length||b.formats.some((f:unknown)=>typeof f!=='string'||!(FORMATS as readonly string[]).includes(f)))
    return reply({error:'Провери настройките и съгласието.'},400)
  try{return reply(await beginStudioCheckout(c.user.id,b.projectId,b.requestKey,b.tier,b.formats))}
  catch{return reply({error:'Покупката е недостъпна. Провери състоянието в историята преди нов опит.'},409)}
}
