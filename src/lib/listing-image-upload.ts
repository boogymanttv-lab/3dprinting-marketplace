export const MAX_LISTING_IMAGE_BYTES = 4 * 1024 * 1024
export const LISTING_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp'

export function listingImagePreviews(files: File[]): Promise<string[]> {
  return Promise.all(files.map(file => new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Снимките не могат да бъдат прочетени.'))
    reader.readAsDataURL(file)
  })))
}

export async function uploadListingImages(files: File[]): Promise<string[]> {
  const uploaded: string[] = []
  for (const [index, file] of files.entries()) {
    if (!file.size || file.size > MAX_LISTING_IMAGE_BYTES) {
      throw new Error(`Снимка ${index + 1} трябва да е до 4 MB.`)
    }

    const response = await fetch('/api/listings/images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    })
    const result = await response.json().catch(() => null)
    if (!response.ok || typeof result?.url !== 'string') {
      throw new Error(`Снимка ${index + 1}: ${result?.error ?? 'Качването не успя.'}`)
    }
    uploaded.push(result.url)
  }
  return uploaded
}
