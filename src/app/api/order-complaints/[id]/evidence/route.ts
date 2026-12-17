import { createHash, randomUUID } from 'node:crypto'
import { reply } from '@/lib/foundation/legal-api'
import { complaintError, complaintGate, complaintId } from '@/lib/foundation/order-complaints-api'
import { EVIDENCE_MAX_BYTES, sniffEvidence } from '@/lib/foundation/order-complaints'

export const maxDuration = 30
const BUCKET = 'order-complaint-evidence'
/** D51: attach evidence (PNG/JPEG/WebP/PDF, <= 5 MB, max 8 per complaint). multipart/form-data with `file`. The party check and the limit are made by the database BEFORE the file stays:
 *  the object is uploaded to the PRIVATE bucket first (random name, content-sniffed type), the metadata row then claims it; if the row is refused the object is removed. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await complaintGate(); if ('res' in g) return g.res
  const id = await complaintId(params); if (!id) return reply({ error: 'Not found' }, 404)
  const { data: view } = await g.admin.rpc('order_complaint_view', { p_id: id, p_user: g.user.id, p_staff: g.staff })
  if (!view) return reply({ error: 'Not found' }, 404)
  const form = await request.formData().catch(() => null); const file = form?.get('file')
  if (!(file instanceof File) || file.size === 0 || file.size > EVIDENCE_MAX_BYTES) return reply({ error: 'invalid' }, 400)
  const bytes = new Uint8Array(await file.arrayBuffer()); const type = sniffEvidence(bytes)
  if (!type) return reply({ error: 'invalid_type' }, 400)
  const path = `${id}/${randomUUID()}.${type.ext}`
  const up = await g.admin.storage.from(BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false, cacheControl: '0' })
  if (up.error) return reply({ error: 'unavailable' }, 503)
  const { data, error } = await g.admin.rpc('order_complaint_evidence_add', { p_id: id, p_actor: g.user.id, p_staff: g.staff, p_path: path, p_mime: type.mime, p_bytes: bytes.length, p_sha: createHash('sha256').update(bytes).digest('hex') })
  if (error || !data) { await g.admin.storage.from(BUCKET).remove([path]); return error ? complaintError(error.message) : reply({ error: 'unavailable' }, 503) }
  return reply({ ok: true, id: data })
}
