import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { syncPublicShops } from '@/lib/cache-sync'
import { removeUnlinkedStudioInputs, stopAccountRenewals } from '@/lib/admin/account-closure'

export const maxDuration=60

function response(body:object,status=200) {
  return NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}})
}

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  if (request.headers.get('origin')!==new URL(request.url).origin || request.headers.get('sec-fetch-site')==='cross-site')
    return response({error:'Заявката трябва да идва от административния панел.'},403)
  const {user,role}=await getCurrentUserAndRole()
  if (!user || role!=='super_admin') return response({error:'Необходими са права на super_admin.'},403)
  const session=await createClient()
  const assurance=await session.auth.mfa.getAuthenticatorAssuranceLevel()
  if (assurance.error || (assurance.data.nextLevel==='aal2' && assurance.data.currentLevel!=='aal2'))
    return response({error:'Потвърди административната сесия с втория фактор.'},403)
  const {id}=await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || id===user.id)
    return response({error:'Този акаунт не може да бъде закрит.'},403)

  const body=await request.json().catch(()=>null)
  const reason=typeof body?.reason==='string'?body.reason.trim():''
  if (body?.confirmation!=='DELETE' || body?.acknowledged!==true || reason.length<10 || reason.length>500)
    return response({error:'Необходими са DELETE, основание от 10 до 500 знака и повторно потвърждение.'},400)

  const db=createAdminClient()
  const started=await db.rpc('admin_account_close_begin',{p_actor:user.id,p_subject:id,p_reason:reason})
  if (started.error) return response({error:started.error.code==='42501'
    ?'Акаунтът е защитен или недостъпен.':'Закриването не беше започнато.'},started.error.code==='42501'?403:503)
  // Revalidation may be retried independently of Auth and billing.
  syncPublicShops()
  const {data:closure,error}=await db.from('admin_account_closures').select('auth_deleted_at,billing_checked_at,storage_checked_at,finished_at')
    .eq('subject_id',id).single()
  if (error || !closure) return response({error:'Достъпът е блокиран. Повтори за сверяване на състоянието.'},503)
  if (closure.finished_at) return response({complete:true,pending:[]})

  const pending:string[]=[]
  const run=async (step:string,action:()=>Promise<boolean>)=>{
    let ok=false
    try { ok=await action() } catch { /* Persist a retryable result without provider data. */ }
    const saved=await db.rpc('admin_account_close_step',{p_actor:user.id,p_subject:id,p_step:step,p_ok:ok})
    if (!ok || saved.error) pending.push(step)
  }
  if (!closure.auth_deleted_at) await run('auth',async()=>{
    const result=await db.auth.admin.deleteUser(id,true)
    return !result.error || result.error.code==='user_not_found'
  })
  if (!closure.billing_checked_at) await run('billing',()=>stopAccountRenewals(db,id))
  if (!closure.storage_checked_at) await run('storage',()=>removeUnlinkedStudioInputs(db,id))
  return response({complete:pending.length===0,pending},pending.length?202:200)
}
