import { studioContext,UUID,reply } from '@/lib/studio/server'
import { reconcileStudioPurchaseStates } from '@/lib/studio/purchase'
import { cancelGeneration,generationView,syncGeneration } from '@/lib/studio/generation'
export const dynamic='force-dynamic'
export const maxDuration=60
type Context={params:Promise<{id:string}>}
export async function GET(_r:Request,{params}:Context){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  if(!UUID.test(id))return reply({error:'Not found'},404)
  try{
    const [before]=await generationView(c.user.id,id);if(!before)return reply({error:'Not found'},404)
    if(before.state==='running'||before.recoverable){
      await syncGeneration(id,c.user.id).catch(()=>undefined)
      await reconcileStudioPurchaseStates().catch(()=>undefined)
    }
    const [generation]=await generationView(c.user.id,id)
    return reply({generation})
  }catch{return reply({error:'Статусът временно е недостъпен.'},503)}
}
export async function POST(r:Request,{params}:Context){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  if(!UUID.test(id)||(await r.json().catch(()=>null))?.action!=='cancel')return reply({error:'Invalid'},400)
  try{await cancelGeneration(id,c.user.id);await reconcileStudioPurchaseStates();return reply({ok:true})}
  catch{return reply({error:'Може да се отмени само чакаща задача.'},409)}
}
