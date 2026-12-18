import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'

const uuid = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
const reply = (data: object, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return reply({ error: 'Достъпът е отказан.' }, 403)
  const id = new URL(request.url).searchParams.get('recipient')
  if (!uuid(id)) return reply({ error: 'Невалиден получател.' }, 400)
  const admin = createAdminClient()
  const { data, error } = await admin.from('plan_notice_recipients').select('html').eq('id', id).maybeSingle()
  if (error || !data) return reply({ error: 'Прегледът е недостъпен.' }, 404)
  const { data: attempts, error: attemptError } = await admin.from('plan_notifications').select('id,created_at,email_state')
    .contains('payload', { recipient_id: id }).order('created_at', { ascending: false }).limit(50)
  if (attemptError) return reply({ error: 'Историята е недостъпна.' }, 503)
  const keys = (attempts ?? []).map(a => 'plan-notification/' + a.id)
  const ledger = keys.length ? await admin.from('email_budget_ledger').select('idem_key,delivery_state')
    .in('idem_key', keys).order('created_at', { ascending: false }).throwOnError() : { data: [] }
  const history = (attempts ?? []).map(a => ({ at: a.created_at, state: a.email_state,
    delivery: ledger.data?.find(l => l.idem_key === 'plan-notification/' + a.id)?.delivery_state ?? null }))
  return reply({ html: data.html, history })
}

// Creation and sending are managed centrally in /admin/email.
export async function POST() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return reply({ error: 'Достъпът е отказан.' }, 403)
  return reply({ error: 'Управлявай предизвестията от /admin/email.' }, 410)
}
