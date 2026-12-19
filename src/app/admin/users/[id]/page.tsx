import AccountClosure from './AccountClosure'
import Link from 'next/link'
import { redirect, notFound } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'

export const dynamic='force-dynamic'
export default async function UserDetail({params}:{params:Promise<{id:string}>}){
  const {user,role}=await getCurrentUserAndRole()
  if(!user||role!=='super_admin')redirect('/admin')
  const {id}=await params
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound()
  const db=createAdminClient()
  const [{data:profile},{data:account},{data:shops, error:shopError},{data:grants,error:grantError},
    {count:ai,error:aiError},{count:referrals,error:refError},{count:orders,error:orderError},
    {data:history,error:historyError},{data:plans},{data:preview,error:previewError}]=await Promise.all([
    db.from('profiles').select('id,full_name,email,role,is_deactivated,created_at').eq('id',id).maybeSingle(),
    db.auth.admin.getUserById(id),
    db.from('shops').select('id,name,plan_id,plan_starts_at,plan_expires_at,billing_live_plan_id,billing_live_plan_until,stripe_live_subscription_id').eq('owner_id',id),
    db.from('admin_privileges').select('*').eq('owner_id',id).order('created_at',{ascending:false}),
    db.from('studio_operations').select('id',{count:'exact',head:true}).eq('owner_id',id),
    db.from('growth_referrals').select('referred_id',{count:'exact',head:true}).eq('referrer_id',id),
    db.from('orders').select('id',{count:'exact',head:true}).eq('buyer_id',id),
    db.from('admin_privilege_history').select('id,actor,action,created_at,privilege_id,admin_privileges!inner(owner_id)')
      .eq('admin_privileges.owner_id',id).order('id',{ascending:false}).limit(100),
    db.from('plans').select('id,max_listings'),
    db.rpc('admin_account_closure_preview',{p_subject:id})
  ])
  if(!profile||(!account?.user&&!preview?.closure))notFound()
  const identity=preview?.closure?'Изтрит потребител':account?.user?.email??profile.full_name??'Потребител'
  await recordAudit({actorId:user.id,actorRole:role,action:'admin.read.user',entityType:'users',entityId:id})
  const details=await Promise.all((shops??[]).map(async s=>{
    const [{data:cap,error:ce},{data:seller},{count:ads}]=await Promise.all([
      db.rpc('shop_current_cap',{p_shop:s.id}),
      db.from('seller_profiles').select('seller_type,verification_status').eq('shop_id',s.id).maybeSingle(),
      db.from('ad_campaigns').select('id',{count:'exact',head:true}).eq('shop_id',s.id).eq('status','active')
    ])
    const effective=ce?undefined:cap?.[0]?.cap_value
    const now=new Date().getTime()
    const active=(grants??[]).filter(g=>g.shop_id===s.id&&!g.revoked_at&&Date.parse(g.starts_at)<=now&&(!g.ends_at||Date.parse(g.ends_at)>now))
    const matching=active.find(g=>g.kind==='plan'&&(plans??[]).some(p=>p.id===g.config?.plan&&p.max_listings===effective))
    const matchesCap=(plan:string|null)=>!!plan&&(plans??[]).some(p=>p.id===plan&&p.max_listings===effective)
    const legacy=s.plan_expires_at&&Date.parse(s.plan_expires_at)<=now||s.plan_starts_at&&Date.parse(s.plan_starts_at)>now?'free':s.plan_id
    const paid=s.stripe_live_subscription_id&&s.billing_live_plan_until&&Date.parse(s.billing_live_plan_until)>now?s.billing_live_plan_id:null
    const effectivePlan=matching?.config?.plan??(effective===undefined?'Недостъпен':
      active.some(g=>g.kind==='listing_limit'&&g.config?.limit===effective)?'Индивидуален лимит':
      matchesCap(paid)?paid:matchesCap(legacy)?legacy:'Наследени права')
    return {...s,cap:effective,effectivePlan,seller,ads}
  }))
  return <div className="space-y-5"><Link href="/admin/users" className="underline">Към потребителите</Link>
    <h1 className="text-2xl font-semibold">{profile.full_name||'Потребител'}</h1>
    <section className="space-y-1 rounded-lg border border-line bg-white p-4 text-sm">
      <p>{identity} · {id}</p><p>Роля {profile.role} · {profile.is_deactivated?'Деактивиран':'Активен'}</p>
      <p>Поръчки като купувач {orderError?'Недостъпно':orders??0} · AI операции {aiError?'Недостъпно':ai??0} · Препоръки {refError?'Недостъпно':referrals??0}</p>
    </section>
    <section className="space-y-2"><h2 className="font-semibold">Магазини и ефективни права</h2>
      {shopError&&<p>Магазините са недостъпни.</p>}
      {details.map(s=><div key={s.id} className="rounded border border-line bg-white p-3 text-sm">
        <p className="font-semibold">{s.name}</p><p>Наследен план {s.plan_id} · Платен план {s.billing_live_plan_id||'—'}</p>
        <p>Ефективен план {String(s.effectivePlan??'—')}</p><p>Ефективен лимит {s.cap===undefined?'Недостъпен':s.cap===null?'Неограничен':s.cap} · Активни реклами {s.ads??'—'}</p>
        <p>Верификация {s.seller?.verification_status??'—'} · Тип {s.seller?.seller_type??'—'}</p>
      </div>)}
    </section>
    <section className="space-y-2"><h2 className="font-semibold">Привилегии</h2>
      {grantError?<p>Регистърът е недостъпен.</p>:(grants??[]).map(g=><p key={g.id} className="border-b border-line py-2 text-sm">{g.kind} · {JSON.stringify(g.config)} · {g.revoked_at?'Отнета':g.ends_at??'Безсрочна'}</p>)}
      <Link href={'/admin/privileges?owner='+id} className="underline">Управление на привилегии</Link>
    </section>
    <section><h2 className="font-semibold">История</h2>{historyError?<p>Недостъпна</p>:(history??[]).map(h=><p key={h.id} className="border-b border-line py-2 text-sm">{new Date(h.created_at).toLocaleString('bg-BG')} · {h.action} · {h.actor}</p>)}</section>
    {user.id!==id&&preview&&!previewError&&<AccountClosure id={id} identity={identity} preview={preview}/>}
  </div>
}
