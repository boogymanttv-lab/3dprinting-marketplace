import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
const fail = (status: number) => NextResponse.json({ error: 'Действието е недостъпно.' }, { status })
export async function GET() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return fail(403)
  const { data, error } = await createAdminClient().from('admin_email_templates')
    .select('id,name,category,subject,body').order('created_at', { ascending: false }).limit(200)
  return error ? fail(503) : NextResponse.json({ templates: data }, { headers: { 'Cache-Control': 'private, no-store' } })
}
export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return fail(403)
  const p = await request.json().catch(() => null)
  const name = typeof p?.name === 'string' ? p.name.trim() : ''
  const subject = typeof p?.subject === 'string' ? p.subject.trim() : ''
  const body = typeof p?.body === 'string' ? p.body.trim() : ''
  if (!name || name.length > 150 || !subject || subject.length > 150 || /[\r\n]/.test(subject) ||
    !body || body.length > 12000 || !['service','contract','marketing'].includes(p?.category)) return fail(400)
  const { error } = await createAdminClient().from('admin_email_templates').insert({
    name, subject, body, category: p.category, created_by: user.id,
  })
  return error ? fail(503) : NextResponse.json({ ok: true })
}
