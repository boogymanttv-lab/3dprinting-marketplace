import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function load(file, modules = {}) {
  const source = readFileSync(new URL(`../src/lib/${file}.ts`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(code, { exports, URL, AbortSignal, setTimeout, process, console, require: name => modules[name] })
  return exports
}

test('IndexNow accepts only clean canonical public paths', async () => {
  const { indexableUrl, pingIndexNow } = load('indexnow', { 'next/server': { after() {} } })
  for (const path of ['https://evil.example/blog/test', '/admin/email', '/stores/a?ref=x', '/blog/../admin', '/listings/abc', '/dashboard']) {
    assert.equal(indexableUrl(path), null, path)
  }
  assert.equal(indexableUrl('/stores/test-shop'), 'https://www.3dprintingbg.com/stores/test-shop')
  const calls = []
  const send = async (_url, init) => { calls.push(JSON.parse(init.body)); return { ok: true } }
  await pingIndexNow(['/stores/test-shop', '/stores/test-shop', '/admin/email'], send)
  await pingIndexNow(['/stores/test-shop'], send)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].host, 'www.3dprintingbg.com')
  assert.equal(calls[0].urlList.length, 1)
})

test('metadata retains real content and respects length limit', () => {
  const { shopMetaDescription, editorialDescription } = load('seo')
  const description = shopMetaDescription('Тестов магазин', 'Изделия от PLA', 'Варна')
  assert.match(description, /Тестов магазин/)
  assert.match(description, /Изделия от PLA/)
  assert.ok(description.length <= 155)
  assert.match(editorialDescription('PLA или PETG', ''), /PLA или PETG/)
})
