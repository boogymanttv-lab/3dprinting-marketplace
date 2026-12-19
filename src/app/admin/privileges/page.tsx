import { redirect } from 'next/navigation'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import PrivilegeManager from './PrivilegeManager'

export const dynamic='force-dynamic'
export default async function PrivilegesPage({searchParams}:{searchParams:Promise<{owner?:string}>}){
  const {user,role}=await getCurrentUserAndRole()
  if(!user||role!=='super_admin')redirect('/admin')
  const {owner}=await searchParams
  const admin=createAdminClient()
  const [{data:privileges,error},{data:history}]=await Promise.all([
    admin.from('admin_privileges').select('*').order('created_at',{ascending:false}).limit(200),
    admin.from('admin_privilege_history').select('*').order('id',{ascending:false}).limit(200)
  ])
  const aiIds=(privileges??[]).filter(g=>g.kind==='ai').map(g=>g.id as string)
  const {data:usage}=aiIds.length?await admin.rpc('admin_privilege_usage',{p_ids:aiIds}):{data:[]}
  const used=Object.fromEntries((usage??[]).map((u:{id:string;used:number})=>[u.id,Number(u.used)]))
  return <div className="space-y-5"><h1 className="text-2xl font-semibold">Привилегии и преференции</h1>
    {error?<p role="alert">Регистърът е недостъпен. Провери състоянието на миграцията.</p>:
    <PrivilegeManager privileges={privileges??[]} history={history??[]} initialOwner={owner??''} timestamp={new Date().getTime()} usage={used}/>}
  </div>
}
