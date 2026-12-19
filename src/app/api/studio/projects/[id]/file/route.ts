import { studioContext,UUID,reply } from '@/lib/studio/server'
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {id}=await params;if(!UUID.test(id))return reply({error:'Not found'},404)
  const {data:p}=await c.admin.from('studio_projects').select('path,ext,state').eq('id',id).eq('owner_id',c.user.id).is('archived_at',null).maybeSingle()
  if(!p||p.state!=='ready'||!p.path)return reply({error:'Not found'},404)
  const {data,error}=await c.admin.storage.from('request-files').createSignedUrl(p.path,120)
  return error||!data?reply({error:'Файлът е недостъпен.'},503):reply({url:data.signedUrl,ext:p.ext})
}
