import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'

const src = readFileSync(new URL('../src/lib/ads.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
const mod = { exports: {} }
vm.runInNewContext(js, { module: mod, exports: mod.exports, URL, Map, Date, String, Uint8Array })
const { validateTargetUrl, sniffImageType, validateAdInput, createRateLimiter } = mod.exports

test('target url: https public hosts only', () => {
  assert.equal(validateTargetUrl('https://example.com/shop?a=1'), 'https://example.com/shop?a=1')
  for (const bad of ['http://example.com', 'javascript:alert(1)', 'data:text/html,x', '//example.com', 'https://user:pw@example.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://intranet/x', 'https://a.local/x', 'https://exa mple.com', '', null, 42, 'https://example.com/' + 'a'.repeat(600)]) {
    assert.equal(validateTargetUrl(bad), null, String(bad).slice(0, 40))
  }
})

test('image sniffing ignores the declared type and rejects other formats and oversize files', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0])
  const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
  const webp = Uint8Array.from([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP'), 0])
  assert.equal(sniffImageType(png).mime, 'image/png')
  assert.equal(sniffImageType(jpg).mime, 'image/jpeg')
  assert.equal(sniffImageType(webp).mime, 'image/webp')
  assert.equal(sniffImageType(Uint8Array.from(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))), null)
  assert.equal(sniffImageType(Uint8Array.from(Buffer.from('GIF89a......'))), null)
  assert.equal(sniffImageType(new Uint8Array(1024 * 1024 + 1)), null)
})

test('ad input: text is stripped of markup, dates and slots validated', () => {
  const ok = validateAdInput({ title: '  <b>Тест</b> реклама ', advertiser: 'Магазин', slot: 'home_left', image_alt: '<img onerror=x>', target_url: 'https://example.com', status: 'draft', starts_at: '2026-01-01T00:00', ends_at: '2026-02-01T00:00', shop_id: null })
  assert.ok(ok.value)
  assert.equal(ok.value.title, 'bТест/b реклама')
  assert.ok(!/[<>]/.test(ok.value.image_alt))
  assert.ok(validateAdInput({ title: 'Тест', advertiser: 'M', slot: 'home_left', target_url: 'https://example.com', status: 'draft', starts_at: '2026-01-01', ends_at: '2026-02-01' }).error)
  assert.ok(validateAdInput({ title: 'Тест реклама', advertiser: 'Магазин', slot: 'header', target_url: 'https://example.com', status: 'draft', starts_at: '2026-01-01', ends_at: '2026-02-01' }).error)
  assert.ok(validateAdInput({ title: 'Тест реклама', advertiser: 'Магазин', slot: 'home_left', target_url: 'https://example.com', status: 'draft', starts_at: '2026-02-01', ends_at: '2026-01-01' }).error)
  assert.ok(validateAdInput({ title: 'Тест реклама', advertiser: 'Магазин', slot: 'home_left', target_url: 'javascript:alert(1)', status: 'draft', starts_at: '2026-01-01', ends_at: '2026-02-01' }).error)
})

test('rate limiter caps events per key and window', () => {
  const allow = createRateLimiter(3, 1000)
  assert.deepEqual([1, 2, 3, 4].map(() => allow('a', 100)), [true, true, true, false])
  assert.equal(allow('b', 100), true)
  assert.equal(allow('a', 2000), true)
})

test('measurement follows consent: with analytics configured only an explicit "granted" counts', () => {
  const { adMeasurementAllowed } = mod.exports
  assert.equal(adMeasurementAllowed(true, 'granted'), true)
  for (const c of ['denied', null, undefined, '', 'yes']) assert.equal(adMeasurementAllowed(true, c), false, String(c))
  assert.equal(adMeasurementAllowed(false, null), true, 'no analytics configured: nothing identifying is stored')
})
