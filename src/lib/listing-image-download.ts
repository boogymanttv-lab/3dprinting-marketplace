// Bounded ranges avoid long single Storage responses on slow connections.
const CHUNK = 1024 * 1024

export async function downloadListingImage(url: string, size: number, mime: string): Promise<Buffer | null> {
  if (!Number.isSafeInteger(size) || size < 1 || size > 50_000_000) return null
  const result = Buffer.allocUnsafe(size)
  let next = 0
  async function worker() {
    while (true) {
      const start = next
      next += CHUNK
      if (start >= size) return
      const end = Math.min(start + CHUNK, size) - 1
      let complete = false
      for (let attempt = 0; attempt < 2 && !complete; attempt++) {
        try {
          const response = await fetch(url, {
            headers: { Range: `bytes=${start}-${end}` },
            redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
          })
          const expected = end - start + 1
          if (response.status !== 206 || response.headers.get('content-range') !== `bytes ${start}-${end}/${size}` ||
            response.headers.get('content-type')?.split(';')[0] !== mime ||
            response.headers.get('content-length') !== String(expected)) {
            await response.body?.cancel()
            continue
          }
          const reader = response.body?.getReader()
          if (!reader) continue
          let offset = start
          try {
            while (true) {
              const { value, done } = await reader.read()
              if (done) break
              if (offset + value.byteLength > end + 1) {
                await reader.cancel()
                throw new Error('Range overflow')
              }
              result.set(value, offset)
              offset += value.byteLength
            }
          } finally { reader.releaseLock() }
          complete = offset === end + 1
        } catch { /* Retry only the failed range. */ }
      }
      if (!complete) throw new Error('Range unavailable')
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(6, Math.ceil(size / CHUNK)) }, worker))
    return result
  } catch { return null }
}
