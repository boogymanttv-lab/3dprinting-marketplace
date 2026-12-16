import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { recordAudit } from '@/lib/foundation/audit'
import { renderDocumentPdf, pdfHash, type PdfDoc } from '@/lib/billing/pdf'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Protected download of an ISSUED document: its own shop's owner, or super_admin. The first download archives the PDF (immutable, with its SHA-256);
 *  every later download serves the archived bytes and refuses to serve them if the hash no longer matches. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const admin = createAdminClient()
  const { data: doc } = await admin.from('billing_documents').select('id,shop_id,status,number,doc_type,issued_at,period_start,period_end,currency,tax_regime_code,net_cents,vat_cents,gross_cents,issuer_snapshot,recipient_snapshot,related_document_id').eq('id', id).maybeSingle()
  if (!doc || doc.status !== 'issued' || !doc.number) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: mine } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).eq('id', doc.shop_id).maybeSingle()
  let staff = false
  if (!mine) { const { role } = await getCurrentUserAndRole(); staff = hasMinRole(role, 'super_admin') }
  if (!mine && !staff) return NextResponse.json({ error: 'Not found' }, { status: 404 }) // same answer as a missing document: no existence leak
  const headers = { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${doc.number}.pdf"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  const { data: file } = await admin.from('billing_document_files').select('pdf,sha256').eq('document_id', id).maybeSingle()
  let bytes: Uint8Array
  if (file) {
    bytes = Uint8Array.from(Buffer.from(String(file.pdf).replace(/^\\x/, ''), 'hex'))
    if (pdfHash(bytes) !== file.sha256) return NextResponse.json({ error: 'Archive mismatch' }, { status: 503 })
  } else {
    const [{ data: lines }, rel] = await Promise.all([
      admin.from('billing_document_lines').select('line_no,description,amount_cents').eq('document_id', id).order('line_no'),
      doc.related_document_id ? admin.from('billing_documents').select('number').eq('id', doc.related_document_id).maybeSingle() : Promise.resolve({ data: null })])
    bytes = await renderDocumentPdf({ ...(doc as unknown as PdfDoc), related_number: rel.data?.number ?? null, lines: lines ?? [] })
    const hex = '\\x' + Buffer.from(bytes).toString('hex')
    await admin.from('billing_document_files').upsert({ document_id: id, sha256: pdfHash(bytes), pdf: hex }, { onConflict: 'document_id', ignoreDuplicates: true })
  }
  if (staff) await recordAudit({ actorId: user.id, actorRole: 'super_admin', action: 'admin.read.billing_pdf', entityType: 'billing_document', entityId: id })
  return new NextResponse(Buffer.from(bytes), { headers })
}
