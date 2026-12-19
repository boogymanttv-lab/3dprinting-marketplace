import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sniffImageType, AD_IMAGE_MAX_BYTES, validateTargetUrl } from '@/lib/ads'

export async function POST(request:Request){
 const {user,role}=await getCurrentUserAndRole()
 if(!user||role!=='super_admin')return NextResponse.json({error:'Недостатъчни права.'},{status:403})
 const f=await request.formData().catch(()=>null)
 if(!f)return NextResponse.json({error:'Невалидни данни.'},{status:400})
 const slot=String(f.get('slot')??''), shop=String(f.get('shop')??''), listing=String(f.get('listing')??'')
 const title=String(f.get('title')??'').trim(), id=String(f.get('id')??'')
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(shop)||!uuid.test(id)||title.length<3||title.length>80)return NextResponse.json({error:'Провери магазина и заглавието.'},{status:400})
 const db=createAdminClient()
 const [{data:s},{data:placement},{data:existing}]=await Promise.all([
   db.from('shops').select('id,name,owner_id,is_active').eq('id',shop).maybeSingle(),
   db.from('ad_placements').select('kind,enabled').eq('key',slot).maybeSingle(),
   db.from('ad_campaigns').select('id,created_by,shop_id,status').eq('id',id).maybeSingle()
 ])
 if(!s?.is_active||!placement?.enabled)return NextResponse.json({error:'Магазинът или позицията са недостъпни.'},{status:409})
 if(existing)return existing.created_by===user.id&&existing.shop_id===shop&&existing.status==='draft'
   ?NextResponse.json({id}):NextResponse.json({error:'Конфликт на кампанията.'},{status:409})
 if(placement.kind==='listing'){
   if(!uuid.test(listing))return NextResponse.json({error:'Избери обява.'},{status:400})
   const {data}=await db.from('listings').select('id').eq('id',listing).eq('shop_id',shop).eq('is_active',true).eq('is_request_order',false).maybeSingle()
   if(!data)return NextResponse.json({error:'Обявата е недостъпна.'},{status:400})
 }
 let image:string|null=null, path:string|null=null, target:string|null=null
 if(placement.kind==='banner'){
   target=validateTargetUrl(f.get('target'))
   const file=f.get('image')
   if(!target||!(file instanceof File)||file.size>AD_IMAGE_MAX_BYTES)return NextResponse.json({error:'Нужни са HTTPS адрес и изображение до 1 MB.'},{status:400})
   const bytes=new Uint8Array(await file.arrayBuffer()), type=sniffImageType(bytes)
   if(!type)return NextResponse.json({error:'Невалидно изображение.'},{status:400})
   path='campaigns/'+id+'.'+type.ext
   const upload=await db.storage.from('ad-images').upload(path,bytes,{contentType:type.mime,upsert:false})
   if(upload.error)return NextResponse.json({error:'Качването не успя.'},{status:409})
   image=db.storage.from('ad-images').getPublicUrl(path).data.publicUrl
 }
 const start=new Date().toISOString(),end=new Date(Date.now()+86400000).toISOString()
 const {error}=await db.from('ad_campaigns').insert({id,created_by:user.id,shop_id:shop,owner_id:null,kind:placement.kind,
   listing_id:placement.kind==='listing'?listing:null,slot,title,advertiser:s.name,image_url:image,image_alt:title,target_url:target,
   status:'draft',starts_at:start,ends_at:end})
 if(error){if(path)await db.storage.from('ad-images').remove([path]);return NextResponse.json({error:'Черновата не е записана.'},{status:409})}
 return NextResponse.json({id})
}
