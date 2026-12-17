import { randomUUID } from 'node:crypto'
import { adResponse, AdHttpError, must, sellerContext } from '@/lib/ads-server'
import { AD_IMAGE_MAX_BYTES, createRateLimiter, sniffImageType, validateSellerCampaign } from '@/lib/ads'

export const dynamic = 'force-dynamic'
const perUser = createRateLimiter(20, 3600_000)

// Create a DRAFT campaign. Nothing is charged and nothing is shown: the price is a snapshot of the published placement price (computed in the database).
// multipart/form-data: kind, slot, start (YYYY-MM-DD), days, listing_id | title, image_alt, target_url + `image` (banners).
export async function POST(request: Request) {
  return adResponse(async () => {
    const { user, shop, admin } = await sellerContext()
    if (!perUser(user.id)) throw new AdHttpError(429, 'Твърде много опити. Опитай по-късно.')
    const form = await request.formData().catch(() => null)
    if (!form) throw new AdHttpError(400, 'Невалидна заявка.')
    const parsed = validateSellerCampaign(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')))
    if ('error' in parsed) throw new AdHttpError(400, parsed.error)
    const v = parsed.value
    let imageUrl: string | null = null, path: string | null = null
    if (v.kind === 'banner') {
      const file = form.get('image')
      if (!(file instanceof File) || file.size === 0) throw new AdHttpError(400, 'Качи изображение за банера.')
      if (file.size > AD_IMAGE_MAX_BYTES) throw new AdHttpError(400, 'Изображението е над 1 MB.')
      const bytes = new Uint8Array(await file.arrayBuffer())
      const type = sniffImageType(bytes)
      if (!type) throw new AdHttpError(400, 'Допустими са само PNG, JPEG и WebP.')
      path = `campaigns/${randomUUID()}.${type.ext}`
      const up = await admin.storage.from('ad-images').upload(path, bytes, { contentType: type.mime, upsert: false, cacheControl: '31536000' })
      if (up.error) throw new AdHttpError(500, 'Изображението не беше качено.')
      imageUrl = admin.storage.from('ad-images').getPublicUrl(path).data.publicUrl
    }
    let title = v.title
    if (v.kind === 'shop') title = shop.name
    if (v.kind === 'listing') {
      const { data: l } = await admin.from('listings').select('title').eq('id', v.listing_id!).eq('shop_id', shop.id).maybeSingle()
      title = l?.title ?? title
    }
    const res = await admin.rpc('ad_campaign_create', {
      p_owner: user.id, p_shop: shop.id, p_kind: v.kind, p_slot: v.slot, p_listing: v.listing_id, p_title: title,
      p_image_url: imageUrl, p_image_alt: v.image_alt, p_target_url: v.target_url, p_start: v.start + 'T00:00:00.000Z', p_days: v.days,
    })
    if (res.error && path) await admin.storage.from('ad-images').remove([path])
    return { id: must(res) as string }
  })
}
