import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { MfgHttpError, UUID, mfgResponse, must } from '@/lib/manufacturing/server'
import { manufacturingEnabled } from '@/lib/manufacturing/spec'

export const dynamic = 'force-dynamic'
/** Moderation of the manufacturing area (operator and above): hide / show a request, disable / enable a shop's custom-order capability, remove a private file. All reversible except the file removal,
 *  and none of them touches orders, payments or the existing offer history. */
export async function POST(request: Request) {
  return mfgResponse(async () => {
    if (!manufacturingEnabled()) throw new MfgHttpError(404, 'Not found')
    const { user, role } = await getCurrentUserAndRole()
    if (!user) throw new MfgHttpError(401, 'Unauthorized')
    if (!hasMinRole(role, 'operator')) throw new MfgHttpError(403, 'Forbidden')
    const admin = createAdminClient()
    const b = await request.json().catch(() => null) as { action?: string; id?: string; note?: string } | null
    if (!b || typeof b.id !== 'string' || !UUID.test(b.id)) throw new MfgHttpError(400, 'Невалидна заявка.')
    const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 500) : null
    switch (b.action) {
      case 'hide_request': must(await admin.from('request_ops').update({ moderation: 'hidden', moderation_note: note, updated_at: new Date().toISOString() }).eq('request_id', b.id).select('request_id').single()); break
      case 'show_request': must(await admin.from('request_ops').update({ moderation: 'visible', moderation_note: null, updated_at: new Date().toISOString() }).eq('request_id', b.id).select('request_id').single()); break
      case 'disable_shop': must(await admin.from('shop_capabilities').update({ admin_disabled: true, updated_at: new Date().toISOString() }).eq('shop_id', b.id).select('shop_id').single()); break
      case 'enable_shop': must(await admin.from('shop_capabilities').update({ admin_disabled: false, updated_at: new Date().toISOString() }).eq('shop_id', b.id).select('shop_id').single()); break
      case 'remove_file': {
        const { data: f } = await admin.from('request_files').select('id, path').eq('id', b.id).maybeSingle()
        if (!f) throw new MfgHttpError(404, 'Not found')
        await admin.storage.from('request-files').remove([f.path]); must(await admin.from('request_files').delete().eq('id', f.id).select('id')); break
      }
      default: throw new MfgHttpError(400, 'Невалидно действие.')
    }
    return { ok: true }
  })
}
