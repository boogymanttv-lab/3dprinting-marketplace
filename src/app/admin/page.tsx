import Link from 'next/link'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { financialCenterData } from '@/lib/billing/financial-center-data'
import { periodRange, summarize } from '@/lib/billing/financial-center'
import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic='force-dynamic'
export default async function AdminDashboardPage({searchParams}:{searchParams:Promise<{finance?:string}>}){
 const params=await searchParams
 const {role}=await getCurrentUserAndRole()
 const db=createAdminClient()
 const observedAt=new Date().toISOString()
 const count=async(table:string,column?:string,value?:string|boolean)=>{
   let q=db.from(table).select('*',{count:'exact',head:true})
   if(column==='created_at'&&value==='recent')q=q.gte('created_at',new Date(new Date().getTime()-7*86400000).toISOString())
   else if(column&&value!==undefined)q=q.eq(column,value)
   if(table==='admin_privileges')q=q.is('revoked_at',null).lte('starts_at',observedAt).or('ends_at.is.null,ends_at.gt.'+observedAt)
   if(table==='ad_campaigns')q=q.in('status',['active','scheduled']).lte('starts_at',observedAt).gt('ends_at',observedAt)
   if(table==='billing_subscriptions')q=q.gt('paid_until',observedAt)
   const {count,error}=await q
   return error?null:count
 }
 const metrics=[
   {label:'Потребители',table:'profiles',href:'/admin/users'},
   {label:'Нови регистрации за 7 дни',table:'profiles',column:'created_at',value:'recent',href:'/admin/users'},
   {label:'Чакащи проверки',table:'seller_profiles',column:'verification_status',value:'pending',href:'/admin/seller-verification'},
   {label:'Чакащи рекламации',table:'order_complaints',column:'status',value:'escalated',href:'/admin/order-complaints'},
   {label:'Активни магазини',table:'shops',column:'is_active',value:true,href:'/admin/shops'},
   {label:'Активни обяви',table:'listings',column:'is_active',value:true,href:'/admin/listings'},
   {label:'Поръчки',table:'orders',href:'/admin/orders'},
   {label:'Заявки',table:'requests',href:'/admin/requests'},
   {label:'Обяви за преглед',table:'listings',column:'moderation_status',value:'flagged',href:'/admin/listings?status=flagged'},
   ...(role==='super_admin'?[
    {label:'Активни абонаменти',table:'billing_subscriptions',column:'status',value:'active',href:'/admin/billing'},
    {label:'Активни реклами',table:'ad_campaigns',href:'/admin/ads'},
    {label:'AI операции',table:'studio_operations',href:'/admin/studio'},
    {label:'Привилегии',table:'admin_privileges',href:'/admin/privileges'}
   ]:[])
 ].filter(m=>role!=='moderator'||m.href.startsWith('/admin/listings'))
 const values=await Promise.all(metrics.map(m=>count(m.table,m.column,m.value)))
 let finance:{gross:number;costs:number;net:number|null}|null=null
 if(role==='super_admin'&&params.finance==='1'){
   try{
     const data=await financialCenterData(db)
     const summary=summarize(data.rows,periodRange('month',new Date()),data.expenses)
     finance={gross:summary.gross,costs:summary.costs,net:summary.net}
   }catch{/* Financial data may be unavailable. */}
 }
 const money=(n:number|null)=>n===null?'Очаква сверяване':(n/100).toLocaleString('bg-BG',{minimumFractionDigits:2})+' €'
 return <div className="space-y-6"><DashboardHeader title="Контролен център" description="Състояние на платформата и бързи действия."/>
   <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map((m,i)=><Link key={m.label} href={m.href} className="rounded-lg border border-line bg-white p-4 hover:border-gold">
     <p className="text-sm text-muted">{m.label}</p><p className="mt-1 text-2xl font-semibold">{values[i]??'Недостъпно'}</p></Link>)}</div>
   {role==='super_admin'&&<section className="rounded-lg border border-line bg-white p-4">
     <h2 className="font-semibold">Финанси за текущия месец</h2>
     {params.finance==='1'?(finance?<div className="mt-2 flex flex-wrap gap-4"><span>Приходи {money(finance.gross)}</span><span>Разпределени разходи {money(finance.costs)}</span><span>Резултат {money(finance.net)}</span></div>:<p>Финансовите данни са недостъпни.</p>):
       <Link href="/admin?finance=1" className="text-sm underline" prefetch={false}>Зареди финансовия преглед</Link>}
   </section>}
   {role==='super_admin'&&<section className="rounded-lg border border-line bg-white p-4"><h2 className="font-semibold">Бързи действия</h2>
    <div className="mt-3 flex flex-wrap gap-3">{[['/admin/privileges','Управление на привилегии'],['/admin/billing','Финансов център'],['/admin/seller-verification','Верификации'],['/admin/order-complaints','Рекламации']].map(([href,label])=><Link key={href} className="rounded border border-line px-3 py-2 text-sm" href={href}>{label}</Link>)}</div>
   </section>}
 </div>
}
