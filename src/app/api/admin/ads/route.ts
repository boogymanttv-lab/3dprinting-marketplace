import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sniffImageType, validateAdInput, AD_IMAGE_MAX_BYTES } from '@/lib/ads'

// Create a campaign (operator and above). multipart/form-data: the fields of AdInput plus an `image` file.
export async function POST(request: Request) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasMinRole(role, 'operator')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 })
  const parsed = validateAdInput(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const file = form.get('image')
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'Качи изображение.' }, { status: 400 })
  if (file.size > AD_IMAGE_MAX_BYTES) return NextResponse.json({ error: 'Изображението е над 1 MB.' }, { status: 400 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniffImageType(bytes)
  if (!type) return NextResponse.json({ error: 'Допустими са само PNG, JPEG и WebP.' }, { status: 400 })

  const admin = createAdminClient()
  if (parsed.value.shop_id) {
    const { data: shop } = await admin.from('shops').select('id').eq('id', parsed.value.shop_id).maybeSingle()
    if (!shop) return NextResponse.json({ error: 'Магазинът не съществува.' }, { status: 400 })
  }

  const path = `campaigns/${randomUUID()}.${type.ext}`
  const up = await admin.storage.from('ad-images').upload(path, bytes, { contentType: type.mime, upsert: false, cacheControl: '31536000' })
  if (up.error) return NextResponse.json({ error: 'Изображението не беше качено.' }, { status: 500 })
  const { data: { publicUrl } } = admin.storage.from('ad-images').getPublicUrl(path)

  const { data, error } = await admin.from('ad_campaigns').insert({ ...parsed.value, image_url: publicUrl, created_by: user.id }).select('id').single()
  if (error) {
    await admin.storage.from('ad-images').remove([path])
    return NextResponse.json({ error: 'Кампанията не беше записана.' }, { status: 400 })
  }
  return NextResponse.json({ id: data.id })
}
