import { studioContext,UUID,reply } from '@/lib/studio/server'
import { cancelStudioCheckout } from '@/lib/studio/purchase'
export async function POST(_r:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  if(!UUID.test(id))return reply({error:'Not found'},404)
  try{await cancelStudioCheckout(c.user.id,id);return reply({ok:true})}
  catch{return reply({error:'Покупката не може да бъде прекратена. Провери статуса.'},409)}
}
