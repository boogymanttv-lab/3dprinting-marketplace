import { randomUUID } from 'node:crypto'
import { MfgHttpError, UUID, mfgContext, mfgResponse, must } from '@/lib/manufacturing/server'
import { IMAGE_EXTS, MODEL_EXTS, binaryStlSizeOk, sniffUpload } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
export const maxDuration = 30
const BUCKET = 'request-files'

/** Private upload in two steps so big models never pass through the 4.5 MB function limit:
 *  1) action "sign": the database reserves a slot (owner, open request, max 10 files / 100 MB) and the browser gets a one-time signed upload URL;
 *  2) action "confirm": the server reads the first bytes of the stored object, checks the real file type (and the binary STL size) and only then marks the file ready - otherwise the object is deleted.
 *  action "remove" deletes a file of the buyer's own open request. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mfgResponse(async () => {
    const { id } = await params
    if (!UUID.test(id)) throw new MfgHttpError(404, 'Not found')
    const { user, admin } = await mfgContext()
    const b = await request.json().catch(() => null) as { action?: string; name?: string; bytes?: number; file_id?: string; project_id?: string } | null
    if (!b) throw new MfgHttpError(400, 'Невалидна заявка.')

    if(b.action==='studio'){
      if(typeof b.project_id!=='string'||!UUID.test(b.project_id))throw new MfgHttpError(400,'Невалиден проект.')
      const file_id=must(await admin.rpc('studio_attach_request',{p_request:id,p_project:b.project_id,p_owner:user.id}))
      return {file_id}
    }
    if (b.action === 'sign') {
      const name = String(b.name ?? '').replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 120)
      const ext = name.split('.').pop()?.toLowerCase() ?? ''
      const kind = (MODEL_EXTS as readonly string[]).includes(ext) ? 'model' : (IMAGE_EXTS as readonly string[]).includes(ext === 'jpeg' ? 'jpg' : ext) ? 'image' : null
      if (!kind || !name || !Number.isInteger(b.bytes)) throw new MfgHttpError(400, 'Неподдържан тип файл. Разрешени: STL, OBJ, 3MF, STEP и снимки PNG/JPG/WebP.')
      const storedExt = ext === 'jpeg' ? 'jpg' : ext
      const path = `${id}/${randomUUID()}.${storedExt}`
      const fileId = must(await admin.rpc('request_file_register', { p_request: id, p_owner: user.id, p_kind: kind, p_ext: storedExt, p_name: name, p_bytes: b.bytes, p_path: path })) as string
      const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(path)
      if (signed.error || !signed.data) { await admin.from('request_files').delete().eq('id', fileId); throw new Error('storage') }
      return { file_id: fileId, path, token: signed.data.token, signed_url: signed.data.signedUrl }
    }

    const fileId = typeof b.file_id === 'string' && UUID.test(b.file_id) ? b.file_id : null
    if (!fileId) throw new MfgHttpError(400, 'Невалидна заявка.')
    const { data: f } = await admin.from('request_files').select('id, owner_id, request_id, ext, kind, bytes, path, state, studio_project_id').eq('id', fileId).eq('request_id', id).maybeSingle()
    if (!f || f.owner_id !== user.id) throw new MfgHttpError(404, 'Not found')

    if (b.action === 'remove') {
      if(!f.studio_project_id) await admin.storage.from(BUCKET).remove([f.path])
      must(await admin.from('request_files').delete().eq('id', f.id).select('id'))
      return { ok: true }
    }
    if (b.action === 'confirm') {
      if (f.state === 'ready') return { ok: true, id: f.id }
      const reject = async (message: string) => { await admin.storage.from(BUCKET).remove([f.path]); await admin.from('request_files').delete().eq('id', f.id); throw new MfgHttpError(400, message) }
      const url = await admin.storage.from(BUCKET).createSignedUrl(f.path, 60)
      if (url.error || !url.data) return reject('Файлът не е качен.')
      const res = await fetch(url.data.signedUrl, { headers: { Range: 'bytes=0-4095' } }).catch(() => null)
      if (!res || !(res.status === 200 || res.status === 206)) return reject('Файлът не е качен.')
      const head = new Uint8Array(await res.arrayBuffer()).slice(0, 4096)
      const total = Number((res.headers.get('content-range') ?? '').split('/')[1] ?? res.headers.get('content-length') ?? 0)
      if (!total || total > f.bytes + 1024 || total < Math.min(f.bytes, 16)) return reject('Размерът на файла не съвпада.')
      const sniff = sniffUpload(head, f.ext)
      if (!sniff || sniff.kind !== f.kind || (f.ext === 'stl' && !binaryStlSizeOk(head, total))) return reject('Съдържанието не съответства на типа файл.')
      must(await admin.from('request_files').update({ state: 'ready', bytes: total }).eq('id', f.id).select('id'))
      return { ok: true, id: f.id }
    }
    throw new MfgHttpError(400, 'Невалидно действие.')
  })
}
