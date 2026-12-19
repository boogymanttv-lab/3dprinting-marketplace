import sharp from 'sharp'

const formats: Record<string, { extension: string; mime: string }> = {
  jpeg: { extension: 'jpg', mime: 'image/jpeg' },
  png: { extension: 'png', mime: 'image/png' },
  webp: { extension: 'webp', mime: 'image/webp' },
}

export async function validateListingImage(bytes: Buffer) {
  try {
    const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' })
    const { width, height, format, pages } = await image.metadata()
    if (!width || !height || Math.min(width, height) < 16 || Math.max(width, height) > 8000 ||
      (pages ?? 1) !== 1 || !format || !Object.hasOwn(formats, format)) return null

    // Decode the pixels to catch truncation that metadata parsing can miss.
    await image.resize(32, 32, { fit: 'inside' }).raw().toBuffer()
    return formats[format]
  } catch {
    return null
  }
}
