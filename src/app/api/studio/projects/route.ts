import { studioContext,parseProject,projectFields,reply } from '@/lib/studio/server'
export const dynamic='force-dynamic'
export async function GET() {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {data,error}=await c.admin.from('studio_projects').select(projectFields).eq('owner_id',c.user.id).order('updated_at',{ascending:false}).limit(50)
  return error?reply({error:'Историята е недостъпна.'},503):reply({projects:data??[]})
}
export async function POST(request:Request) {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const b=parseProject(await request.json().catch(()=>null));if(!b)return reply({error:'Невалидни данни.'},400)
  const {data,error}=await c.admin.rpc('studio_allocate',{p_owner:c.user.id,p_title:b.title,p_description:b.description,p_mode:b.mode,p_settings:b.settings,p_ext:b.ext,p_bytes:b.bytes})
  if(error||!data)return reply({error:error?.message.includes('studio_quota')?'Достигнат е лимитът за проекти или пространство.':'Проектът не е запазен.'},error?.message.includes('studio_quota')?409:503)
  const p=(Array.isArray(data)?data[0]:data) as {id:string;path:string|null}|undefined
  if(!p?.id)return reply({error:'Проектът не е запазен.'},503)
  if(!p.path)return reply({id:p.id})
  const signed=await c.admin.storage.from('request-files').createSignedUploadUrl(p.path)
  if(signed.error||!signed.data)return reply({error:'Качването е недостъпно.'},503)
  return reply({id:p.id,path:p.path,token:signed.data.token})
}
