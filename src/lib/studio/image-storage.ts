import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { STUDIO_IMAGE_LIMIT, validateStudioImage } from './image-validation'

export class StudioImageError extends Error {
  constructor(public readonly reason: 'unavailable' | 'invalid') {
    super(reason === 'invalid' ? 'Невалидно изображение или размер.' : 'Изображението е временно недостъпно. Опитай отново.')
  }
}

// Bound both Storage I/O and the bytes read, even when Content-Length is absent.
export async function loadStudioImage(path: string, ext: string, expectedBytes?: number) {
  let bytes: Buffer
  try {
    const admin = createAdminClient()
    let timer: ReturnType<typeof setTimeout> | undefined
    const signed = await Promise.race([
      admin.storage.from('request-files').createSignedUrl(path, 60),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new StudioImageError('unavailable')), 15000)
      }),
    ]).finally(() => clearTimeout(timer))
    if (signed.error || !signed.data) throw new StudioImageError('unavailable')
    const response = await fetch(signed.data.signedUrl, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30000),
    })
    if (!response.ok || !response.body) throw new StudioImageError('unavailable')
    const length = response.headers.get('content-length')
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > STUDIO_IMAGE_LIMIT ||
      (expectedBytes !== undefined && Number(length) !== expectedBytes))) {
      void response.body.cancel().catch(() => {})
      throw new StudioImageError('invalid')
    }
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    try {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        total += part.value.byteLength
        if (total > STUDIO_IMAGE_LIMIT) {
          void reader.cancel().catch(() => {})
          throw new StudioImageError('invalid')
        }
        chunks.push(Buffer.from(part.value))
      }
    } finally { reader.releaseLock() }
    if (expectedBytes !== undefined && total !== expectedBytes) throw new StudioImageError('invalid')
    bytes = Buffer.concat(chunks, total)
  } catch (error) {
    if (error instanceof StudioImageError) throw error
    throw new StudioImageError('unavailable')
  }
  try {
    return { ...await validateStudioImage(bytes, ext), originalSize: bytes.length }
  } catch {
    throw new StudioImageError('invalid')
  }
}
