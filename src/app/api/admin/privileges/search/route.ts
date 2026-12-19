import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export async function GET(request:Request){
 const {user,role}=await getCurrentUserAndRole()
 if(!user||role!=='super_admin')return NextResponse.json({error:'Недостатъчни права.'},{status:403})
 const query=(new URL(request.url).searchParams.get('q')??'').trim().toLowerCase()
 if(query.length<3||query.length>100)return NextResponse.json({users:[]})
 const db=createAdminClient()
 const {data:profiles}=await db.from('profiles').select('id,full_name,role').ilike('full_name','%'+query.replace(/[%_]/g,'')+'%').limit(20)
 const ids=new Set((profiles??[]).map(p=>p.id as string))
 const users:{id:string;email:string;name:string}[]=[]
 for(let page=1;page<=10;page++){
   const {data,error}=await db.auth.admin.listUsers({page,perPage:100})
   if(error)return NextResponse.json({error:'Търсенето е недостъпно.'},{status:503})
   for(const u of data.users)if(ids.has(u.id)||u.id===query||u.email?.toLowerCase().includes(query)){
     users.push({id:u.id,email:u.email??'',name:profiles?.find(p=>p.id===u.id)?.full_name??''})
   }
   if(data.users.length<100||users.length>=20)break
 }
 const {data:shops}=await db.from('shops').select('id,name,owner_id,stripe_live_subscription_id').in('owner_id',users.map(u=>u.id))
 return NextResponse.json({users:users.slice(0,20).map(u=>({...u,shops:(shops??[]).filter(s=>s.owner_id===u.id).map(s=>({id:s.id,name:s.name,paid:Boolean(s.stripe_live_subscription_id)}))}))},
 {headers:{'Cache-Control':'no-store'}})
}
