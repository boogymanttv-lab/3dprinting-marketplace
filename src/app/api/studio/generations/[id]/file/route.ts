import { studioContext,UUID,reply } from '@/lib/studio/server'
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  const c=await studioContext(),{id}=await params
  if(!c)return reply({error:'Необходим е вход.'},401)
  const name=new URL(request.url).searchParams.get('name')??'glb'
  if(!UUID.test(id)||!/^(glb|obj|stl|3mf|fbx|usdz|texture_[0-7]_(base_color|metallic|roughness|normal|metallic_roughness|emission))$/.test(name))return reply({error:'Not found'},404)
  const {data:p}=await c.admin.from('studio_operations').select('result_files').eq('id',id).eq('owner_id',c.user.id)
    .eq('state','succeeded').is('deleted_at',null).maybeSingle()
  const path=p?.result_files?.[name]
  if(typeof path!=='string'||!path.startsWith('studio/generated/'+c.user.id+'/'+id+'/'))return reply({error:'Not found'},404)
  const {data,error}=await c.admin.storage.from('request-files').createSignedUrl(path,120,new URL(request.url).searchParams.get('download')==='1'?{download:'model.'+name}:undefined)
  return error||!data?reply({error:'Файлът е недостъпен.'},503):reply({url:data.signedUrl})
}
