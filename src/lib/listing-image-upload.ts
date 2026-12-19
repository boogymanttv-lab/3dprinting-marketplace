export const MAX_LISTING_IMAGE_BYTES = 50_000_000
export const LISTING_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp'

export function listingImagePreviews(files: File[]): Promise<string[]> {
  // Object URLs keep large originals out of React state and avoid base64 expansion.
  return Promise.resolve(files.map(file => URL.createObjectURL(file)))
}

type UploadResult = { id: string; path: string; token: string; url?: string; error?: string }

async function action(body: Record<string, unknown>): Promise<UploadResult> {
  const response = await fetch('/api/listings/images', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new Error(result?.error ?? 'Качването не успя.')
  return result
}

export async function abandonListingImages(ids: string[]) {
  // Server checks publication under a lock before removing any new object.
  await Promise.allSettled(ids.map(id => action({ action: 'abandon', id })))
}

export async function uploadListingImages(files: File[]): Promise<{ urls: string[]; ids: string[] }> {
  const { createClient } = await import('@/lib/supabase/client')
  const storage = createClient().storage.from('listing-image-quarantine')
  const urls: string[] = []
  const ids: string[] = []
  try {
    for (const [index, file] of files.entries()) {
      if (!file.size || file.size > MAX_LISTING_IMAGE_BYTES || !LISTING_IMAGE_ACCEPT.split(',').includes(file.type)) {
        throw new Error('Избери JPEG, PNG или WebP снимка до 50 MB.')
      }
      const ticket = await action({ action: 'init', mime: file.type, size: file.size })
      ids.push(ticket.id)
      const { error } = await storage.uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type })
      if (error) throw new Error(`Снимка ${index + 1}: качването не успя.`)
      const result = await action({ action: 'finalize', id: ticket.id })
      if (!result.url) throw new Error('Снимката не беше потвърдена.')
      urls.push(result.url)
    }
    return { urls, ids }
  } catch (error) {
    await abandonListingImages(ids)
    throw error
  }
}
