import sharp from 'sharp'
import { studioContext, UUID, reply } from '@/lib/studio/server'
import { meshy, downloadMeshyAsset } from '@/lib/studio/providers'

export const dynamic='force-dynamic'

// Fetch only the existing task's preview. This never creates a provider task.
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  if(!UUID.test(id))return reply({error:'Недостъпно.'},404)
  const {data:op}=await c.admin.from('studio_operations').select('provider_task')
    .eq('id',id).eq('owner_id',c.user.id).eq('state','succeeded').is('deleted_at',null).maybeSingle()
  if(!op?.provider_task)return reply({error:'Прегледът е недостъпен.'},404)
  try{
    const task=await meshy.get(op.provider_task)
    const url=task.output?.thumbnail_url??task.thumbnail_url
    if(task.id!==op.provider_task||task.status!=='SUCCEEDED'||!url)return reply({error:'Прегледът е недостъпен.'},404)
    const bytes=await downloadMeshyAsset(url,8*1024*1024)
    const image=await sharp(bytes,{limitInputPixels:16_000_000,failOn:'error'})
      .resize(192,144,{fit:'contain',background:'#151620'}).webp({quality:78}).toBuffer()
    return new Response(new Uint8Array(image),{headers:{
      'Content-Type':'image/webp','Cache-Control':'private, no-store',
      'X-Content-Type-Options':'nosniff'
    }})
  }catch{return reply({error:'Прегледът временно е недостъпен.'},503)}
}
