import { NextResponse } from 'next/server'
import { Resend } from 'resend'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendWithBudget } from '@/lib/email-budget'
import { recipientAllowed } from '@/lib/email-delivery'
import { renderTransitionNotice } from '@/lib/plans/transition-notice.mjs'

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin' || !user.email || !user.email_confirmed_at)
    return NextResponse.json({ error: 'Достъпът е отказан.' }, { status: 403 })
  const input = await request.json().catch(() => null)
  if (typeof input?.intro !== 'string' || !input.intro.trim() || input.intro.length > 500 ||
      typeof input.key !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.key))
    return NextResponse.json({ error: 'Невалидни данни.' }, { status: 400 })
  const admin = createAdminClient()
  const { count, error } = await admin.from('profiles').select('id', { count: 'exact', head: true })
    .eq('role', 'super_admin').eq('is_deactivated', false)
  if (error || count !== 1 || !process.env.RESEND_API_KEY || !recipientAllowed(user.email))
    return NextResponse.json({ error: 'Получателят или настройките не са потвърдени.' }, { status: 409 })
  const notice = renderTransitionNotice({ intro: input.intro.trim(), test: true, currentLimit: 10, futureLimit: 3, affected: 2 })
  const key = 'plan-notice-preview/' + user.id + '/' + input.key
  try {
    const resend = new Resend(process.env.RESEND_API_KEY)
    const result = await sendWithBudget({ source: 'plan_notice_preview', priority: 'high', key, db: admin, force: true },
      async () => {
        const sent = await resend.emails.send({ from: '3DPrintingBG <noreply@3dprintingbg.com>', to: user.email!, ...notice }, { idempotencyKey: key })
        if (sent.error || !sent.data?.id) throw new Error('provider rejected')
        return sent
      },
      r => r.data?.id ?? null)
    if (result.error || !result.data?.id) throw new Error('send failed')
    return NextResponse.json({ ok: true })
  } catch { return NextResponse.json({ error: 'Изпращането е отложено или неуспешно.' }, { status: 503 }) }
}
