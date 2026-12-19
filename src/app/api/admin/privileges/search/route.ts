import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'

export async function GET(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return NextResponse.json({ error:'Недостатъчни права.' },{ status:403 })

  const query = (new URL(request.url).searchParams.get('q') ?? '').trim()
  const headers = { 'Cache-Control':'no-store' }
  if (query.length < 3 || query.length > 100) return NextResponse.json({ users:[] },{ headers })

  const db = createAdminClient()
  const { data, error } = await db.rpc('admin_user_directory',{
    p_actor:user.id,p_query:query,p_role:'',p_status:'active',p_plan:'',p_offset:0,
  })
  if (error) return NextResponse.json({ error:'Търсенето е недостъпно.' },{ status:503,headers })

  const users = (data?.rows ?? []) as { id:string; email:string|null; full_name:string|null }[]
  if (!users.length) return NextResponse.json({ users:[] },{ headers })
  const { data:shops,error:shopError } = await db.from('shops')
    .select('id,name,owner_id,stripe_live_subscription_id').in('owner_id',users.map(account=>account.id))
  if (shopError) return NextResponse.json({ error:'Магазините са недостъпни.' },{ status:503,headers })

  await recordAudit({ actorId:user.id,actorRole:role,action:'admin.read.privilege_recipients',
    entityType:'users',metadata:{users:users.length} })
  return NextResponse.json({ users:users.map(account=>({
    id:account.id,email:account.email??'',name:account.full_name??'',
    shops:(shops??[]).filter(shop=>shop.owner_id===account.id).map(shop=>({
      id:shop.id,name:shop.name,paid:Boolean(shop.stripe_live_subscription_id),
    })),
  })) },{ headers })
}
