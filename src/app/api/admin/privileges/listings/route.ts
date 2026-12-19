import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export async function GET(request:Request){
 const {user,role}=await getCurrentUserAndRole()
 if(!user||role!=='super_admin')return NextResponse.json({error:'Недостатъчни права.'},{status:403})
 const params=new URL(request.url).searchParams
 const shop=params.get('shop')??'', q=(params.get('q')??'').trim().slice(0,100)
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shop))return NextResponse.json({listings:[]})
 let query=createAdminClient().from('listings').select('id,title').eq('shop_id',shop).eq('is_active',true).eq('is_request_order',false).order('title').limit(50)
 if(q)query=query.ilike('title','%'+q.replace(/[%_\\]/g,'\\$&')+'%')
 const {data,error}=await query
 return NextResponse.json({listings:error?[]:data??[]},{status:error?503:200,headers:{'Cache-Control':'no-store'}})
}
