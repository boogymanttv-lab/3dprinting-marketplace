import { NextResponse } from 'next/server'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { UUID, canReadRequestFiles } from '@/lib/manufacturing/server'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }
/** Short-lived (2 min) signed URL of ONE private model/image. Allowed for the request's buyer, a matched or offering shop, and staff. The URL is never stored. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!manufacturingEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { id } = await params
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore })
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: noStore })
  const admin = createAdminClient()
  const { data: f } = await admin.from('request_files').select('id, request_id, name, ext, kind, bytes, path, studio_project_id').eq('id', id).eq('state', 'ready').maybeSingle()
  if (!f || !(await canReadRequestFiles(admin, user.id, f.request_id, hasMinRole(role, 'moderator')))) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: noStore })
  let path=f.path
  if(f.studio_project_id){
    const {data:p}=await admin.from('studio_projects').select('path').eq('id',f.studio_project_id).eq('state','ready').neq('moderation','rejected').maybeSingle()
    if(!p?.path)return NextResponse.json({error:'Not found'},{status:404,headers:noStore})
    path=p.path
  }
  const signed = await admin.storage.from('request-files').createSignedUrl(path, 120)
  if (signed.error || !signed.data) return NextResponse.json({ error: 'unavailable' }, { status: 503, headers: noStore })
  return NextResponse.json({ url: signed.data.signedUrl, name: f.name, ext: f.ext, kind: f.kind, bytes: f.bytes }, { headers: noStore })
}
