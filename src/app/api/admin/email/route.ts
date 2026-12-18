import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendBroadcast } from '@/lib/email'
import { unsubscribeUrl } from '@/lib/foundation/privacy'
import { recordAudit } from '@/lib/foundation/audit'

export const maxDuration = 60

type Audience = 'all' | 'sellers' | 'buyers' | 'test'

// Масов имейл до регистрираните потребители — само super_admin.
export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (role !== 'super_admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const subject = String(body?.subject ?? '').trim()
  const message = String(body?.message ?? '').trim()
  const audience = body?.audience as Audience
  if (!subject || !message) return NextResponse.json({ error: 'Попълни тема и съобщение.' }, { status: 400 })
  if (!['all', 'sellers', 'buyers', 'test'].includes(audience)) return NextResponse.json({ error: 'Невалидна аудитория.' }, { status: 400 })

  const admin = createAdminClient()
  let recipients: string[] = []
  let unsub: Map<string, string> | undefined

  if (audience === 'test') {
    if (!user.email) return NextResponse.json({ error: 'Няма имейл.' }, { status: 400 })
    recipients = [user.email]
    unsub = new Map([[user.email, `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'}/account/privacy`]])
  } else {
    const { data: profiles, error: profileError } = await admin
      .from('profiles')
      .select('id, email')
      .eq('is_deactivated', false)
      .not('email', 'is', null)

    if (profileError) return NextResponse.json({ error: 'Аудиторията не може да бъде проверена.' }, { status: 503 })
    let ids = new Set((profiles ?? []).map(p => p.id as string))
    if (audience === 'sellers' || audience === 'buyers') {
      const { data: shops, error: shopError } = await admin.from('shops').select('owner_id')
      if (shopError) return NextResponse.json({ error: 'Аудиторията не може да бъде проверена.' }, { status: 503 })
      const owners = new Set((shops ?? []).map(s => s.owner_id))
      ids = new Set([...ids].filter(id => (audience === 'sellers' ? owners.has(id) : !owners.has(id))))
    }
    // G2: a broadcast goes ONLY to people whose latest marketing_email decision is "granted", each with a one-click unsubscribe link. No rule switch can
    // turn this off: sendBroadcast itself refuses a recipient without a link. Transactional mail does not use this route.
    const origin = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'
    if (!unsubscribeUrl(origin, user.id)) return NextResponse.json({ error: 'Липсва настройка за отписване (PRINTINGBG_UNSUBSCRIBE_SECRET).' }, { status: 409 })
    const { data: opted, error: consentError } = await admin.rpc('marketing_recipients')
    if (consentError) return NextResponse.json({ error: 'Съгласията не могат да бъдат проверени.' }, { status: 503 })
    let pool = ((opted ?? []) as { user_id: string; email: string }[]).filter(p => ids.has(p.user_id))
    unsub = new Map(pool.map(p => [p.email, unsubscribeUrl(origin, p.user_id)!]))
    pool = pool.filter(p => unsub!.has(p.email))
    recipients = [...new Set(pool.map(p => p.email))]
    if (body.expectedCount !== recipients.length) return NextResponse.json({ error: 'Броят на получателите се промени. Обнови страницата.' }, { status: 409 })
  }

  if (recipients.length === 0) return NextResponse.json({ error: 'Няма получатели.' }, { status: 400 })

  const result = await sendBroadcast(recipients, subject, message, unsub)
  await recordAudit({ actorId: user.id, actorRole: role, action: 'admin.broadcast', entityType: 'email', metadata: { audience, recipients: recipients.length, consent_enforced: true } })
  return NextResponse.json({ ...result, total: recipients.length })
}
