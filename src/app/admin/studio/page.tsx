import { redirect } from 'next/navigation'
import { getCurrentUserAndRole,hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import StudioAdmin from './StudioAdmin'
export default async function StudioAdminPage(){
  const {user,role}=await getCurrentUserAndRole()
  if(!user||!hasMinRole(role,'super_admin'))redirect('/admin')
  const a=createAdminClient()
  const [settings,projects,ops,links,recent]=await Promise.all([
    a.from('studio_provider_settings').select('*').eq('provider','meshy').maybeSingle(),
    a.from('studio_projects').select('id',{count:'exact',head:true}),
    a.from('studio_operations').select('id,state,provider_progress,price_cents,cost_cents,created_at').order('created_at',{ascending:false}).limit(50),
    a.from('request_files').select('id',{count:'exact',head:true}).not('studio_project_id','is',null),
    a.from('studio_projects').select('id,title,moderation').order('updated_at',{ascending:false}).limit(50)
  ])
  return <StudioAdmin settings={settings.data} projectCount={projects.count??0} linkCount={links.count??0} operations={ops.data??[]} projects={recent.data??[]} />
}
