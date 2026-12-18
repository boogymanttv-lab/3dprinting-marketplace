import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/components/dashboard/navigation.ts', import.meta.url), 'utf8')
const module = { exports: {} }
runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { module, exports: module.exports, require })
const { navFor, isActive, areasFor } = module.exports
const base = { name: 'Test', email: '', role: 'user', shop: { name: 'Shop', slug: 'test', plan: 'Free' }, unread: 2 }

test('workspace menus contain unique destinations and preserve role and feature gates', () => {
  for (const role of ['user', 'moderator', 'operator', 'super_admin']) {
    for (const enabled of [false, true]) {
      const context = { ...base, role, ads: enabled, manufacturing: enabled }
      for (const area of areasFor(context)) {
        const links = Array.from(navFor(area, context)).flatMap(group => Array.from(group.items, item => item.href))
        assert.equal(new Set(links).size, links.length)
        if (area === 'maker') {
          assert.equal(links.includes('/dashboard/ads'), enabled)
          assert.equal(links.includes('/dashboard/production'), enabled)
        }
        if (area === 'admin') {
          assert.equal(links.includes('/admin/studio'), role === 'super_admin')
          assert.equal(links.includes('/admin/users'), ['operator', 'super_admin'].includes(role))
        }
      }
    }
  }
})

test('buyer paths and selected navigation remain available', () => {
  const links = Array.from(navFor('buyer', base)).flatMap(group => Array.from(group.items, item => item.href))
  for (const path of ['/dashboard/my-orders', '/account/requests', '/studio#projects', '/favorites', '/account/growth', '/messages', '/account/privacy']) assert.ok(links.includes(path))
  assert.equal(isActive({ href: '/admin/listings?status=flagged' }, '/admin/listings', 'status=flagged'), true)
  assert.equal(isActive({ href: '/admin/listings' }, '/admin/listings', 'status=flagged'), false)
})
