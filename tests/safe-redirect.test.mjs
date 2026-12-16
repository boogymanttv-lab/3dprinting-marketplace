import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import vm from 'node:vm'

const src = readFileSync(new URL('../src/lib/safe-redirect.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
const mod = { exports: {} }
vm.runInNewContext(js, { module: mod, exports: mod.exports, URL })
const { safeInternalPath, newListingHref } = mod.exports

test('accepts internal paths', () => {
  assert.equal(safeInternalPath('/dashboard/listings/new'), '/dashboard/listings/new')
  assert.equal(safeInternalPath('/listings?page=2#x'), '/listings?page=2#x')
})
test('rejects anything that can leave the site', () => {
  for (const bad of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'evil', '/a\nb', '', null, undefined, '/' + 'a'.repeat(400)]) {
    assert.equal(safeInternalPath(bad), '/', String(bad))
  }
})
test('new listing entry points by state', () => {
  assert.match(newListingHref({ signedIn: false, hasShop: false }), /^\/login\?redirectTo=%2Fdashboard%2Flistings%2Fnew$/)
  assert.match(newListingHref({ signedIn: true, hasShop: false }), /^\/open-shop\?plan=free&next=%2Fdashboard%2Flistings%2Fnew$/)
  assert.equal(newListingHref({ signedIn: true, hasShop: true }), '/dashboard/listings/new')
})
