import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { MAX_LISTING_IMAGE_BYTES } from '@/lib/listing-image-upload'
import { validateListingImage } from '@/lib/listing-image-validation'

export const runtime = 'nodejs'

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(request: Request) {
  if (request.headers.get('content-type') !== 'application/octet-stream') {
    return fail('Неподдържан формат на заявката.', 415)
  }
  if (Number(request.headers.get('content-length')) > MAX_LISTING_IMAGE_BYTES) {
    return fail('Максималният размер е 4 MB.', 413)
  }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return fail('Влез, за да качиш снимка.', 401)

  const { data: shop, error } = await supabase.from('my_shop')
    .select('id').eq('owner_id', user.id).maybeSingle()
  if (error) return fail('Магазинът не може да бъде зареден. Опитай отново.', 503)
  if (!shop) return fail('Нямаш магазин за тази снимка.', 403)

  const reader = request.body?.getReader()
  if (!reader) return fail('Липсва файл.', 400)
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > MAX_LISTING_IMAGE_BYTES) {
        await reader.cancel().catch(() => undefined)
        return fail('Максималният размер е 4 MB.', 413)
      }
      chunks.push(value)
    }
  } catch {
    return fail('Файлът не беше получен изцяло.', 400)
  } finally {
    reader.releaseLock()
  }
  const bytes = Buffer.concat(chunks, length)
  const format = await validateListingImage(bytes)
  if (!format) return fail('Избери валидна JPEG, PNG или WebP снимка с допустима резолюция.', 422)

  const bucket = supabase.storage.from('listing-images')
  const path = `listings/${shop.id}/${randomUUID()}.${format.extension}`
  const { error: uploadError } = await bucket.upload(path, bytes, {
    contentType: format.mime, cacheControl: '3600', upsert: false,
  })
  if (uploadError) return fail('Качването не успя. Опитай отново.', 503)
  return NextResponse.json({ url: bucket.getPublicUrl(path).data.publicUrl })
}
