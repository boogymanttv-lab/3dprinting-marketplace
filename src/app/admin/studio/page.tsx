import { Sparkles } from 'lucide-react'
import { redirect } from 'next/navigation'
import { getCurrentUserAndRole,hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import StudioAdmin from './StudioAdmin'
import StudioPaymentsAdmin from './StudioPaymentsAdmin'
export default async function StudioAdminPage(){
  const {user,role}=await getCurrentUserAndRole()
  if(!user||!hasMinRole(role,'super_admin'))redirect('/admin')
  const a=createAdminClient()
  const [settings,ops,usage,legacy,tiers,payments]=await Promise.all([
    a.from('studio_provider_settings').select('*').eq('provider','meshy').maybeSingle(),
    a.from('studio_operations').select('id,owner_id,project_id,state,provider_status,provider_error_code,provider_error_type,generation_options,provider_progress,price_cents,cost_cents,reserved_cents,consumed_credits,provider_task,administrative,actual_cost_micros,created_at').order('created_at',{ascending:false}).limit(50),
    a.rpc('studio_usage_summary'),
    a.from('studio_projects').select('id,title,moderation').order('updated_at',{ascending:false}).limit(50),
    a.from('studio_price_tiers').select('*').order('tier'),
    a.from('studio_purchases').select('id,label,price_cents,reserved_cents,max_credits,state,stripe_fee_cents,refunded_cents,refund_status,dispute_id,dispute_status,failure_code,operation_id,payment_intent_id,balance_transaction_id,created_at').order('created_at',{ascending:false}).limit(100)
  ])
  const rows=ops.data??[]
  const [projects,linked]=await Promise.all([
    rows.length?a.from('studio_projects').select('id,mode,description').in('id',rows.map(o=>o.project_id)):{data:[]},
    rows.length?a.from('studio_purchases').select('operation_id,state,refund_status').in('operation_id',rows.map(o=>o.id)):{data:[],error:null}
  ])
  const details=rows.map(o=>{
    const p=projects.data?.find(p=>p.id===o.project_id),payment=linked.data?.find(p=>p.operation_id===o.id)
    const released=o.state==='failed'&&['FAILED','CANCELED'].includes(o.provider_status??'')&&o.consumed_credits===0&&o.actual_cost_micros!=null&&Number(o.actual_cost_micros)===0
    return {...o,mode:p?.mode??null,promptLength:p?.mode==='text'?[...(p.description??'')].length:null,tier:o.generation_options?.tier??null,
      payment:linked.error?'Неизвестен':payment?.state??(o.administrative?'Без плащане':'Няма запис'),
      refund:payment?.refund_status??null,budgetState:released?'Освободен':'Отчетен или резервиран'}
  })
  return <div className="space-y-6"><header className="rounded-2xl border border-[#ded4f4] bg-gradient-to-br from-[#f6f1ff] to-white p-6"><span className="inline-flex items-center gap-2 text-sm font-semibold text-gold"><Sparkles size={16}/> AI Studio</span><h1 className="mt-2 text-3xl font-semibold tracking-tight">Управление на AI Studio</h1><p className="mt-1 text-sm text-muted">Тарифи, бюджети, операции и модерация.</p></header><StudioAdmin settings={settings.data} operations={details} usage={usage.data??null} legacy={legacy.data??[]}/><StudioPaymentsAdmin initial={tiers.data??[]} history={payments.data??[]}/></div>
}
