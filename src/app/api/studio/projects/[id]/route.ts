import { studioContext,UUID,reply,readHead } from '@/lib/studio/server'
import { binaryStlSizeOk,sniffUpload } from '@/lib/manufacturing/spec'
import { loadStudioImage, StudioImageError } from '@/lib/studio/image-storage'
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {id}=await params;if(!UUID.test(id))return reply({error:'Недостъпно.'},404)
  const {data:p}=await c.admin.from('studio_projects').select('mode,description,ext,title')
    .eq('id',id).eq('owner_id',c.user.id).is('archived_at',null).maybeSingle()
  return p?reply(p):reply({error:'Недостъпно.'},404)
}
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {id}=await params;if(!UUID.test(id))return reply({error:'Недостъпно.'},404)
  const body=await request.json().catch(()=>null)
  if(!body||typeof body!=='object'||Array.isArray(body)||(!('title' in body)&&!('favorite' in body))||
    ('title' in body&&(typeof body.title!=='string'||!body.title.trim()||body.title.trim().length>120))||
    ('favorite' in body&&typeof body.favorite!=='boolean'))return reply({error:'Невалидни данни.'},400)
  const {data:p}=await c.admin.from('studio_projects').select('settings').eq('id',id).eq('owner_id',c.user.id).is('archived_at',null).maybeSingle()
  if(!p)return reply({error:'Недостъпно.'},404)
  const patch:Record<string,unknown>={updated_at:new Date().toISOString()}
  if('title' in body)patch.title=body.title.trim()
  if('favorite' in body)patch.settings={...(p.settings??{}),studio_favorite:body.favorite}
  const {error}=await c.admin.from('studio_projects').update(patch).eq('id',id).eq('owner_id',c.user.id).is('archived_at',null)
  return error?reply({error:'Промяната не е запазена.'},503):reply({ok:true})
}
export const maxDuration=60
export async function POST(_request:Request,{params}:{params:Promise<{id:string}>}) {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {id}=await params;if(!UUID.test(id))return reply({error:'Not found'},404)
  const {data:p}=await c.admin.from('studio_projects').select('id,path,ext,bytes,state,mode').eq('id',id).eq('owner_id',c.user.id).is('archived_at',null).maybeSingle()
  if(!p)return reply({error:'Not found'},404)
  if(p.state==='ready')return reply({ok:true})
  if(p.state!=='pending'||!p.path||!p.ext)return reply({error:'Няма файл.'},409)
  if(p.mode==='image'){
    try {
      await loadStudioImage(p.path,p.ext,p.bytes)
    } catch (error) {
      const invalid=error instanceof StudioImageError&&error.reason==='invalid'
      console.warn('[studio] image confirmation',invalid?'invalid':'unavailable')
      return reply({error:invalid?'Невалидно изображение или размер.':'Потвърждаването на изображението временно не е достъпно. Опитай отново.'},invalid?400:503)
    }
  } else {
  const signed=await c.admin.storage.from('request-files').createSignedUrl(p.path,60)
  if(signed.error||!signed.data)return reply({error:'Файлът липсва.'},400)
  const res=await fetch(signed.data.signedUrl,{headers:{Range:'bytes=0-4095'},cache:'no-store',redirect:'error'}).catch(()=>null)
  if(!res||!res.ok)return reply({error:'Файлът липсва.'},400)
  const range=res.headers.get('content-range'),total=Number(range?.split('/')[1]??res.headers.get('content-length'))
  const head=await readHead(res)
  if(total!==p.bytes||!sniffUpload(head,p.ext)||(p.ext==='stl'&&!binaryStlSizeOk(head,total)))return reply({error:'Типът или размерът не съвпада.'},400)
  }
  const {error}=await c.admin.from('studio_projects').update({state:'ready',updated_at:new Date().toISOString()}).eq('id',id).eq('owner_id',c.user.id).eq('state','pending')
  return error?reply({error:'Неуспешно запазване.'},503):reply({ok:true})
}
