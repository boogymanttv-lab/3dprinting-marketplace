import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export async function POST(request:Request){
  const {user,role}=await getCurrentUserAndRole()
  if(!user)return NextResponse.json({error:'Необходим е вход.'},{status:401})
  if(role!=='super_admin')return NextResponse.json({error:'Недостатъчни права.'},{status:403})
  const b=await request.json().catch(()=>null)
  if(!b||!['plan','listing_limit','commission','ai','ad'].includes(b.kind)||
    typeof b.owner!=='string'||typeof b.reason!=='string'||typeof b.config!=='object'||
    typeof b.start!=='string'||!Number.isFinite(Date.parse(b.start))||
    (b.end&&!Number.isFinite(Date.parse(b.end))))return NextResponse.json({error:'Провери данните.'},{status:400})
  const {data,error}=await createAdminClient().rpc('admin_privilege_manage',{
    p_actor:user.id,p_owner:b.owner,p_shop:b.shop||null,p_kind:b.kind,p_config:b.config,
    p_start:b.start,p_end:b.end||null,p_reason:b.reason,p_id:b.id||null,p_revoke:b.revoke===true
  })
  if(error)return NextResponse.json({error:'Провери получателя, периода, правата и наличния капацитет.'},{status:409})
  return NextResponse.json({id:data},{headers:{'Cache-Control':'no-store'}})
}
