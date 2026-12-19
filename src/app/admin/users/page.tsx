import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordAudit } from '@/lib/foundation/audit'
import { UsersTable, type AdminUserRow } from '@/components/admin/UsersTable'

import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'

export default async function AdminUsersPage({searchParams}:{searchParams:Promise<{q?:string;role?:string;status?:string;plan?:string;page?:string}>}) {
  const filters=await searchParams
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')

  const admin = createAdminClient()

  const rawPage = Number(filters.page)
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 && rawPage <= 71582788 ? rawPage : 1
  const filterValues = {
    q: typeof filters.q === 'string' ? filters.q.trim().slice(0, 100) : '',
    role: ['user','moderator','operator','super_admin'].includes(filters.role ?? '') ? filters.role! : '',
    status: ['active','disabled'].includes(filters.status ?? '') ? filters.status! : '',
    plan: ['free','build','pro','business','starter','unlimited'].includes(filters.plan ?? '') ? filters.plan! : '',
  }
  const { data, error } = await admin.rpc('admin_user_directory', {
    p_actor:user.id,p_query:filterValues.q,p_role:filterValues.role,p_status:filterValues.status,
    p_plan:filterValues.plan,p_offset:(page-1)*30,
  })
  const directoryRows: AdminUserRow[] = data?.rows ?? []
  const {data:closed,error:closureError}=directoryRows.length
    ?await admin.from('admin_account_closures').select('subject_id').in('subject_id',directoryRows.map(row=>row.id))
    :{data:[],error:null}
  const closedIds=new Set((closed??[]).map(row=>row.subject_id))
  const rows=directoryRows.map(row=>closedIds.has(row.id)
    ?{...row,full_name:'Изтрит потребител',email:'—',is_closed:true}
    :row)
  const directoryUnavailable=Boolean(error||closureError)
  const total = Number(data?.total ?? 0)
  const last = Math.max(1, Math.ceil(total/30))
  const link = (number:number) => '/admin/users?' + new URLSearchParams({...filterValues,page:String(number)})
  await recordAudit({ actorId:user.id,actorRole:role,action:'admin.read.users_list',entityType:'users',
    outcome:error?'error':'ok',metadata:{users:rows.length} })

  return (
    <div>
      <DashboardHeader title="Потребители" description={<>{directoryUnavailable?'Регистърът е недостъпен':total+' намерени акаунта'}</>} />
      {role==='super_admin'&&<Link className="mb-4 inline-block underline" href="/admin/privileges">Управление на привилегии</Link>}
      <form className="mb-4 flex flex-wrap gap-2" method="get">
        <input name="q" defaultValue={filters.q} placeholder="Име, имейл, UID или магазин" className="rounded border border-line px-3 py-2"/>
        <select name="role" defaultValue={filters.role??''} className="rounded border border-line px-3 py-2"><option value="">Всички роли</option>{['user','moderator','operator','super_admin'].map(r=><option key={r}>{r}</option>)}</select>
        <select name="status" defaultValue={filters.status??''} className="rounded border border-line px-3 py-2"><option value="">Всички статуси</option><option value="active">Активни</option><option value="disabled">Деактивирани</option></select>
        <select name="plan" defaultValue={filters.plan??''} className="rounded border border-line px-3 py-2"><option value="">Всички планове</option>{['free','build','pro','business','starter','unlimited'].map(r=><option key={r}>{r}</option>)}</select>
        <button className="rounded border border-line px-3 py-2">Филтрирай</button>
      </form>
      {!directoryUnavailable&&rows.length>0&&<UsersTable users={rows} viewerRole={role} viewerId={user.id} />}
      {!directoryUnavailable&&<nav aria-label="Страници с потребители" className="mt-4 flex flex-wrap items-center gap-4 text-sm">
        {page>1&&<Link className="underline" href={link(Math.min(page-1,last))}>Предишна</Link>}
        <span>Страница {page} от {last}</span>
        {page<last&&<Link className="underline" href={link(page+1)}>Следваща</Link>}
      </nav>}
    </div>
  )
}
