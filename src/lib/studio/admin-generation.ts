import 'server-only'
import { studioContext,UUID,reply } from './server'
import { generationEnabled,imageInput } from './generation'
import { meshy,ProviderRejected } from './providers'
import { parseMeshyOptions } from './meshy-options'
import { FORMATS,TIERS } from './purchase'
import { StudioImageError } from './image-storage'
import { validStudioPrompt } from './prompt'

export async function adminGenerate(request:Request){
  const c=await studioContext()
  if(!c)return reply({error:'Необходим е вход.'},401)
  const {data:grants,error:grantError}=await c.admin.rpc('admin_privilege_active',{p_owner:c.user.id,p_kind:'ai'})
  const delegated=!c.isSuperAdmin
  if(delegated&&(grantError||!grants?.length))return reply({error:'Недостатъчни права.'},403)
  if(!generationEnabled())return reply({error:'Генерирането е изключено.'},409)
  const b=await request.json().catch(()=>null)
  if(!b||!UUID.test(String(b.projectId))||!UUID.test(String(b.requestKey))||b.externalConsent!==true||!TIERS.includes(b.tier))
    return reply({error:'Провери настройките и съгласието.'},400)
  const {data:project,error:pe}=await c.admin.from('studio_projects').select('mode,description,path,ext,state,moderation,archived_at')
    .eq('id',b.projectId).eq('owner_id',c.user.id).maybeSingle()
  if(pe||!project||project.archived_at||project.moderation==='rejected')return reply({error:'Проектът е недостъпен.'},404)
  let input:Parameters<typeof meshy.create>[0]
  try{
    if(project.mode==='text'&&validStudioPrompt(project.description))input={kind:'text',prompt:project.description}
    else if(project.mode==='image'&&project.state==='ready'&&project.path&&project.ext)input=await imageInput(project.path,project.ext)
    else throw new Error()
  }catch(error){
    if(error instanceof StudioImageError){
      console.warn('[studio] image preparation',error.reason)
      return reply({error:error.message},error.reason==='invalid'?400:503)
    }
    return reply({error:'Входните данни са невалидни.'},400)
  }
  const {data:r,error}=await c.admin.rpc(delegated?'studio_privilege_reserve':'studio_admin_reserve',{p_owner:c.user.id,p_project:b.projectId,p_key:b.requestKey,p_tier:b.tier,p_formats:[...FORMATS]})
    if(error||!r?.id)return reply({error:error?.message?.includes('studio_budget')?'Достигнат е глобален бюджетен лимит.':error?.message?.includes('studio_privilege_limit')?'Достигнат е лимитът на привилегията.':'Тарифата или бюджетът са недостъпни.'},409)
  // Retries return the existing operation. Only the atomic claimant may call the provider.
  const {data:claimed,error:ce}=await c.admin.rpc(delegated?'studio_privilege_claim':'studio_admin_claim',{p_id:r.id,p_owner:c.user.id})
  if(ce)return reply({error:'Провери историята преди нов опит.'},503)
  if(!claimed)return reply({id:r.id})
  const {data:op}=await c.admin.from('studio_operations').select('generation_options').eq('id',r.id).eq('administrative',true).maybeSingle()
  const options=parseMeshyOptions(op?.generation_options)
  if(!options)return reply({error:'Резервацията изисква проверка.'},503)
  try{
    const task=await meshy.create(input,{adminAndReserved:true},options)
    const {error:e}=await c.admin.from('studio_operations').update({provider_task:task.id,provider_status:task.status,provider_progress:task.progress})
      .eq('id',r.id).eq('state','running').eq('administrative',true)
    if(e)throw new Error()
    return reply({id:r.id})
  }catch(e){
    // A timeout may already have incurred cost; never repeat the POST.
    if(e instanceof ProviderRejected){
      await c.admin.from('studio_operations').update({state:'failed',...e.failure}).eq('id',r.id).eq('state','running').throwOnError()
      return reply({id:r.id})
    }
    return reply({error:'Заявката изисква проверка в историята. Не повтаряй генерирането.'},503)
  }
}
