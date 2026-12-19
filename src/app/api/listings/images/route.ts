import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { MAX_LISTING_IMAGE_BYTES, LISTING_IMAGE_ACCEPT } from '@/lib/listing-image-upload'
import { downloadListingImage } from '@/lib/listing-image-download'
import { validateListingImage } from '@/lib/listing-image-validation'

export const runtime = 'nodejs'
export const maxDuration = 300
const quarantine = 'listing-image-quarantine'
const publicBucket = 'listing-images'
const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fail = (error: string, status: number) => NextResponse.json({ error }, { status })
const publicPath = (row: { shop_id: string; id: string; mime: string }) =>
  `listings/${row.shop_id}/${row.id}.${extensions[row.mime]}`

export async function POST(request: Request) {
  if (Number(request.headers.get('content-length')) > 2048) return fail('Невалидна заявка.', 413)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Влез, за да качиш снимка.', 401)
  const { data: shop, error: shopError } = await supabase.from('my_shop')
    .select('id').eq('owner_id', user.id).maybeSingle()
  if (shopError) return fail('Магазинът не може да бъде зареден.', 503)
  if (!shop) return fail('Нямаш магазин за тази снимка.', 403)
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Невалидна заявка.', 400)
  const admin = createAdminClient()
  const table = admin.from('listing_image_uploads')
  const temp = admin.storage.from(quarantine)
  const dest = admin.storage.from(publicBucket)

  if (body.action === 'init') {
    if (!LISTING_IMAGE_ACCEPT.split(',').includes(body.mime) || !Number.isSafeInteger(body.size) ||
      body.size < 1 || body.size > MAX_LISTING_IMAGE_BYTES) return fail('Невалиден размер или формат.', 422)

    // Opportunistic cleanup only for this owner's old, unreferenced uploads.
    const { data: stale } = await admin.rpc('stale_listing_image_uploads', { p_owner: user.id })
    for (const row of stale ?? []) await abandon(admin, row, user.id)

    const { data: row, error } = await table.insert({
      owner_id: user.id, shop_id: shop.id, mime: body.mime, expected_bytes: body.size,
    }).select('id').single()
    if (error || !row) return fail('Не може да се подготви качването.', 503)
    const { data: signed, error: signError } = await temp.createSignedUploadUrl(row.id, { upsert: false })
    if (signError || !signed) {
      await abandon(admin, { id: row.id, shop_id: shop.id, mime: body.mime }, user.id)
      return fail('Не може да се подготви качването.', 503)
    }
    return NextResponse.json({ id: row.id, path: signed.path, token: signed.token })
  }
  if (!uuid.test(String(body.id)) || !['finalize', 'abandon'].includes(body.action)) return fail('Невалидна заявка.', 400)
  const { data: row, error } = await table.select('*').eq('id', body.id)
    .eq('owner_id', user.id).eq('shop_id', shop.id).maybeSingle()
  if (error) return fail('Не може да се провери качването.', 503)
  if (!row) return fail('Качването не е намерено.', 404)
  if (body.action === 'abandon') {
    await abandon(admin, row, user.id)
    return NextResponse.json({ ok: true })
  }
  if (row.state === 'ready') return NextResponse.json({ url: row.public_url })
  if (row.state !== 'pending') return fail('Качването е прекратено.', 409)
  const { data: signed, error: downloadError } = await temp.createSignedUrl(row.id, 120)
  if (downloadError || !signed) return fail('Файлът още не е наличен.', 409)
  if (new URL(signed.signedUrl).origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin)
    return fail('Невалиден източник на файла.', 503)
  const bytes = await downloadListingImage(signed.signedUrl, Number(row.expected_bytes), row.mime)
  if (!bytes) return fail('Файлът не може да бъде проверен. Опитай отново.', 503)
  const format = await validateListingImage(bytes)
  if (!format || format.mime !== row.mime) return fail('Снимката е невалидна или с неподдържана резолюция.', 422)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const path = publicPath(row)
  // Copy the validated, immutable quarantine object inside Storage. Never overwrite.
  const { error: publishError } = await temp.copy(row.id, path, { destinationBucket: publicBucket })
  if (publishError) {
    const { data: existing } = await dest.createSignedUrl(path, 120)
    const previous = existing && await downloadListingImage(existing.signedUrl, Number(row.expected_bytes), row.mime)
    if (!previous || createHash('sha256').update(previous).digest('hex') !== sha256)
      return fail('Снимката не можа да бъде запазена.', 503)
  }
  const url = dest.getPublicUrl(path).data.publicUrl
  const { data: ready, error: readyError } = await admin.from('listing_image_uploads')
    .update({ state: 'ready', public_url: url, sha256 }).eq('id', row.id).eq('state', 'pending').select('id').maybeSingle()
  if (readyError || !ready) {
    const { data: current } = await admin.from('listing_image_uploads').select('state,public_url').eq('id', row.id).maybeSingle()
    if (current?.state === 'ready' && current.public_url === url) return NextResponse.json({ url })
    // Only delete after the database has prevented future publication.
    const { data: claimed } = await admin.rpc('abandon_listing_image_upload', { p_id: row.id, p_owner: user.id })
    if (claimed) await dest.remove([path])
    return fail('Не може да се финализира снимката.', 503)
  }
  await temp.remove([row.id])
  return NextResponse.json({ url })
}

async function abandon(admin: ReturnType<typeof createAdminClient>, row: { id: string; shop_id: string; mime: string }, owner: string) {
  const { data: claimed, error } = await admin.rpc('abandon_listing_image_upload', { p_id: row.id, p_owner: owner })
  if (error || !claimed) return
  await admin.storage.from(publicBucket).remove([publicPath(row)])
  // Signed upload tokens can remain valid for two hours; remove staging only after expiry.
  const { data: record } = await admin.from('listing_image_uploads').select('created_at').eq('id', row.id).maybeSingle()
  if (record && Date.now() - Date.parse(record.created_at) > 24 * 3600_000) {
    await admin.storage.from(quarantine).remove([row.id])
    await admin.from('listing_image_uploads').delete().eq('id', row.id).eq('state', 'abandoned')
  }
}
