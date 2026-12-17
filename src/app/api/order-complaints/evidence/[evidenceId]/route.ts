import { NextResponse } from 'next/server'
import { reply, uuid } from '@/lib/foundation/legal-api'
import { complaintGate } from '@/lib/foundation/order-complaints-api'

/** D51: download = a 60-second signed URL, issued only after the database confirms the caller is a party (buyer / shop owner) or staff. Never cached, never public. */
export async function GET(_request: Request, { params }: { params: Promise<{ evidenceId: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const id = uuid((await params).evidenceId); if (!id) return reply({ error: 'Not found' }, 404)
  const { data: path } = await g.admin.rpc('order_complaint_evidence_path', { p_evidence: id, p_user: g.user.id, p_staff: g.staff })
  if (typeof path !== 'string') return reply({ error: 'Not found' }, 404)
  const { data } = await g.admin.storage.from('order-complaint-evidence').createSignedUrl(path, 60)
  if (!data?.signedUrl) return reply({ error: 'unavailable' }, 503)
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { 'Cache-Control': 'no-store' } })
}
