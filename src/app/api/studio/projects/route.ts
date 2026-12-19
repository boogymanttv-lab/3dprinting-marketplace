import { studioContext,parseProject,projectFields,reply,UUID } from '@/lib/studio/server'
export const dynamic='force-dynamic'
export async function GET() {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {data,error}=await c.admin.from('studio_projects').select(projectFields).eq('owner_id',c.user.id).is('archived_at',null).order('updated_at',{ascending:false}).limit(50)
  return error?reply({error:'Историята е недостъпна.'},503):reply({projects:data??[]})
}
export async function POST(request:Request) {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const b=parseProject(await request.json().catch(()=>null));if(!b)return reply({error:'Невалидни данни.'},400)
  if(!['text','image'].includes(b.mode)||(b.mode==='text'&&(b.ext||!b.description||b.description.length>800))||
    (b.mode==='image'&&(!b.ext||!['png','jpg','webp'].includes(b.ext))))return reply({error:'Невалиден AI проект.'},400)
  const {data,error}=await c.admin.rpc('studio_allocate',{p_owner:c.user.id,p_title:b.title,p_description:b.description,p_mode:b.mode,p_settings:b.settings,p_ext:b.ext,p_bytes:b.bytes})
  if(error||!data)return reply({error:error?.message.includes('studio_quota')?'Достигнат е лимитът за проекти или пространство.':'Проектът не е запазен.'},error?.message.includes('studio_quota')?409:503)
  const p=(Array.isArray(data)?data[0]:data) as {id:string;path:string|null}|undefined
  if(!p?.id)return reply({error:'Проектът не е запазен.'},503)
  if(!p.path)return reply({id:p.id})
  const signed=await c.admin.storage.from('request-files').createSignedUploadUrl(p.path)
  if(signed.error||!signed.data)return reply({error:'Качването е недостъпно.'},503)
  return reply({id:p.id,path:p.path,token:signed.data.token})
}

export async function DELETE(request:Request){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const b=await request.json().catch(()=>null)
  if(!UUID.test(String(b?.id)))return reply({error:'Invalid'},400)
  const {data,error}=await c.admin.rpc('studio_archive_generation_project',{p_owner:c.user.id,p_project:b.id})
  if(error||!Array.isArray(data))return reply({error:'Проектът не може да бъде премахнат.'},409)
  const paths=data.filter((p:unknown):p is string=>typeof p==='string'&&(p.startsWith('studio/generated/'+c.user.id+'/')||['png','jpg','webp'].some(ext=>p==='studio/'+c.user.id+'/'+b.id+'.'+ext)))
  if(paths.length){
    const removed=await c.admin.storage.from('request-files').remove(paths)
    if(removed.error)return reply({ok:true,cleanupPending:true})
  }
  return reply({ok:true})
}
