import { randomUUID } from 'node:crypto'
import { MfgHttpError, UUID, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'
import { sniffUpload } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const BUCKET = 'production-photos'
const MAX = 4 * 1024 * 1024
/** A production photo (PNG/JPEG/WebP, up to 4 MB, 16 per order) from the seller of the order. The type is decided by the bytes; the object goes into the PRIVATE bucket first and is removed if the database refuses the row. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mfgResponse(async () => {
    const { id } = await params
    if (!UUID.test(id)) throw new MfgHttpError(404, 'Not found')
    const { user, admin } = await mfgContext()
    const form = await request.formData().catch(() => null); const file = form?.get('file')
    if (!(file instanceof File) || file.size < 100 || file.size > MAX) throw new MfgHttpError(400, 'Снимка до 4 MB.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
    const sniff = sniffUpload(bytes, ext); if (!sniff || sniff.kind !== 'image') throw new MfgHttpError(400, 'Разрешени са PNG, JPG и WebP.')
    const mime = sniff.ext === 'png' ? 'image/png' : sniff.ext === 'webp' ? 'image/webp' : 'image/jpeg'
    const eventRaw = form?.get('event_id'); const eventId = typeof eventRaw === 'string' && /^\d{1,12}$/.test(eventRaw) ? Number(eventRaw) : null
    const path = `${id}/${randomUUID()}.${sniff.ext}`
    const up = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false, cacheControl: '0' })
    if (up.error) throw new Error('storage')
    const res = await admin.rpc('production_photo_add', { p_order: id, p_owner: user.id, p_event: eventId, p_path: path, p_mime: mime, p_bytes: bytes.length })
    if (res.error) { await admin.storage.from(BUCKET).remove([path]); throw new Error(res.error.message) }
    return { id: must(res) as string }
  }, 201)
}
