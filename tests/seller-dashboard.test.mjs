import test from 'node:test'
import assert from 'node:assert/strict'
import { sofiaMonthStart } from '../src/lib/seller-overview.ts'
import { navFor, isActive, areasFor } from '../src/components/dashboard/navigation.ts'

test('calendar month starts at Sofia midnight in winter and summer', () => {
  assert.equal(sofiaMonthStart(new Date('2026-12-19T12:00:00Z')), '2026-11-30T22:00:00.000Z')
  assert.equal(sofiaMonthStart(new Date('2026-07-12T12:00:00Z')), '2026-06-30T21:00:00.000Z')
  assert.equal(sofiaMonthStart(new Date('2026-12-31T22:30:00Z')), '2026-12-31T22:00:00.000Z')
})

test('seller navigation retains gated routes and identifies listing details', () => {
  const context = { name: 'Test', email: '', role: 'user', shop: { name: 'Test', slug: 'test', plan: 'Free' }, unread: 0 }
  const groups = navFor('maker', context)
  const items = groups.flatMap(group => group.items)
  assert.ok(items.some(item => item.href === '/dashboard/payments#card-payments'))
  assert.ok(items.some(item => item.href === '/dashboard/complaints'))
  assert.ok(!items.some(item => item.href === '/dashboard/ads'))
  assert.ok(!items.some(item => item.href === '/dashboard/production'))
  assert.ok(isActive(items.find(item => item.href === '/dashboard/listings'), '/dashboard/listings/123/edit', ''))
  assert.deepEqual(areasFor(context), ['buyer', 'maker'])
  assert.ok(areasFor({ ...context, role: 'super_admin' }).includes('admin'))
  assert.ok(navFor('maker', { ...context, ads: true, manufacturing: true }).flatMap(g => g.items).some(i => i.href === '/dashboard/production'))
})
