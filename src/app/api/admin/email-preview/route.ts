import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { emailFragment, normalizeEmailBody } from '@/lib/email-html'
import { brandedMail } from '@/lib/email-composition'
import { CAMPAIGN_BODY_LIMIT, CAMPAIGN_SUBJECT_LIMIT, EMAIL_HTML_PREFIX } from '@/lib/marketing-content'

export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return NextResponse.json({ error: 'Достъпът е отказан.' }, { status: 403 })
  const p = await request.json().catch(() => null)
  if (typeof p?.body !== 'string' || p.body.length > CAMPAIGN_BODY_LIMIT + EMAIL_HTML_PREFIX.length ||
    typeof p.subject !== 'string' || p.subject.length > CAMPAIGN_SUBJECT_LIMIT) return NextResponse.json({ error: 'Невалидно съдържание.' }, { status: 400 })
  const body = normalizeEmailBody(p.body)
  return NextResponse.json({ body, fragment: emailFragment(body), html: brandedMail(p.subject, body) },
    { headers: { 'Cache-Control': 'private, no-store' } })
}
