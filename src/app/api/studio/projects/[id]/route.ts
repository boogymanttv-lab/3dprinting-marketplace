import { studioContext,UUID,reply,readHead } from '@/lib/studio/server'
import { binaryStlSizeOk,sniffUpload } from '@/lib/manufacturing/spec'
export async function POST(_request:Request,{params}:{params:Promise<{id:string}>}) {
  const c=await studioContext();if(!c)return reply({error:'Необходим е вход.'},401)
  const {id}=await params;if(!UUID.test(id))return reply({error:'Not found'},404)
  const {data:p}=await c.admin.from('studio_projects').select('id,path,ext,bytes,state,mode').eq('id',id).eq('owner_id',c.user.id).is('archived_at',null).maybeSingle()
  if(!p)return reply({error:'Not found'},404)
  if(p.state==='ready')return reply({ok:true})
  if(p.state!=='pending'||!p.path||!p.ext)return reply({error:'Няма файл.'},409)
  const signed=await c.admin.storage.from('request-files').createSignedUrl(p.path,60)
  if(signed.error||!signed.data)return reply({error:'Файлът липсва.'},400)
  const res=await fetch(signed.data.signedUrl,{headers:{Range:'bytes=0-4095'},cache:'no-store',redirect:'error'}).catch(()=>null)
  if(!res||!res.ok)return reply({error:'Файлът липсва.'},400)
  const range=res.headers.get('content-range'),total=Number(range?.split('/')[1]??res.headers.get('content-length'))
  const head=await readHead(res)
  if(total!==p.bytes||!sniffUpload(head,p.ext)||(p.ext==='stl'&&!binaryStlSizeOk(head,total)))return reply({error:'Типът или размерът не съвпада.'},400)
  if(p.mode==='image'){
    try{
      const {data:blob,error:e}=await c.admin.storage.from('request-files').download(p.path)
      if(e||!blob||blob.size!==p.bytes||blob.size>20*1024*1024)throw new Error()
      const {validateStudioImage}=await import('@/lib/studio/image-validation')
      await validateStudioImage(Buffer.from(await blob.arrayBuffer()),p.ext)
    }catch{return reply({error:'Невалидно изображение или размер.'},400)}
  }
  const {error}=await c.admin.from('studio_projects').update({state:'ready',updated_at:new Date().toISOString()}).eq('id',id).eq('owner_id',c.user.id).eq('state','pending')
  return error?reply({error:'Неуспешно запазване.'},503):reply({ok:true})
}
