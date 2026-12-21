import test from 'node:test'
import assert from 'node:assert/strict'
import { uploadStudioImage } from '../src/lib/studio/resumable-upload.ts'

test('signed Studio uploads use the signed endpoint and preserve chunk offsets', async () => {
  const original = { fetch: globalThis.fetch, xhr: globalThis.XMLHttpRequest, url: process.env.NEXT_PUBLIC_SUPABASE_URL }
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.supabase.co'
  const chunks = []
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://fixture.storage.supabase.co/storage/v1/upload/resumable/sign')
    assert.equal(options.headers['x-signature'], 'fixture-token')
    assert.match(options.headers['Upload-Metadata'], /bucketName /)
    return new Response(null, { status: 201, headers: { Location: url + '/session' } })
  }
  globalThis.XMLHttpRequest = class {
    upload = {}
    headers = {}
    open(method) { assert.equal(method, 'PATCH') }
    setRequestHeader(key, value) { this.headers[key] = value }
    getResponseHeader() { return String(Number(this.headers['Upload-Offset']) + chunks.at(-1)) }
    send(body) { chunks.push(body.size); this.status = 204; this.onload() }
  }
  try {
    let progress = 0
    await uploadStudioImage('studio/test/image.png', 'fixture-token',
      new File([new Uint8Array(7 * 1024 * 1024)], 'image.png', { type: 'image/png' }), n => { progress = n })
    assert.deepEqual(chunks, [6 * 1024 * 1024, 1024 * 1024])
    assert.equal(progress, 100)
    await assert.rejects(uploadStudioImage('x', 't', new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'x.png', { type: 'image/png' }), () => {}), /Невалидно/)
    globalThis.fetch = async () => new Response('Invalid Compact JWS', { status: 400 })
    await assert.rejects(uploadStudioImage('x', 't', new File([new Uint8Array(32)], 'x.png', { type: 'image/png' }), () => {}), /Разрешението/)
  } finally {
    globalThis.fetch = original.fetch
    globalThis.XMLHttpRequest = original.xhr
    if (original.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = original.url
  }
})
