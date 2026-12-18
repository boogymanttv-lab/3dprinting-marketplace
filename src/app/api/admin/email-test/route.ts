import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { sendAdminTest } from '@/lib/admin-email-test'
import { brandedMail } from '@/lib/email-composition'

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin' || !user.email_confirmed_at) return NextResponse.json({ error: 'Достъпът е отказан.' }, { status: 403 })
  const p = await request.json().catch(() => null)
  const subject = typeof p?.subject === 'string' ? p.subject.trim() : ''
  const body = typeof p?.body === 'string' ? p.body.trim() : ''
  if (!subject || subject.length > 150 || /[\r\n]/.test(subject) || !body || body.length > 12000)
    return NextResponse.json({ error: 'Невалидно съобщение.' }, { status: 400 })
  try {
    await sendAdminTest(user.email, subject, brandedMail(subject,body), p.key)
    return NextResponse.json({ ok: true })
  } catch { return NextResponse.json({ error: 'Тестовото изпращане е недостъпно или непотвърдено.' }, { status: 503 }) }
}
