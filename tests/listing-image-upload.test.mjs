import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import sharp from 'sharp'
import ts from 'typescript'

function load(filename, globals = {}) {
  const file = new URL(`../src/lib/${filename}.ts`, import.meta.url)
  const source = readFileSync(file, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  const exports = {}
  runInNewContext(outputText, { exports, require: createRequire(file), ...globals })
  return exports
}

test('validation reads the real format and rejects tiny, corrupt and unsupported content', async () => {
  const { validateListingImage } = load('listing-image-validation')
  const input = { create: { width: 64, height: 48, channels: 3, background: '#634290' } }
  for (const [type, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const bytes = await sharp(input).toFormat(type).toBuffer()
    assert.equal((await validateListingImage(bytes))?.mime, mime)
    assert.equal(await validateListingImage(bytes.subarray(0, Math.floor(bytes.length * .8))), null)
  }
  const pixel = await sharp({ create: { ...input.create, width: 2, height: 2 } }).jpeg().toBuffer()
  assert.equal(await validateListingImage(pixel), null)
  assert.equal(await validateListingImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"/>')), null)
})

test('upload returns references in selection order and never returns partial results', async () => {
  const requests = []
  const { uploadListingImages, MAX_LISTING_IMAGE_BYTES } = load('listing-image-upload', {
    fetch: async (_url, init) => {
      requests.push(init.body.name)
      return Response.json({ url: init.body.name }, { status: init.body.name === 'bad.jpg' ? 503 : 200 })
    },
  })
  const file = name => new File(['bytes'], name)
  assert.deepEqual(Array.from(await uploadListingImages([file('a.png'), file('b.webp')])), ['a.png', 'b.webp'])
  requests.length = 0
  await assert.rejects(uploadListingImages([file('a.png'), file('bad.jpg'), file('c.png')]), /Снимка 2/)
  assert.deepEqual(requests, ['a.png', 'bad.jpg'])
  await assert.rejects(uploadListingImages([{ size: MAX_LISTING_IMAGE_BYTES + 1 }]), /4 MB/)
})
