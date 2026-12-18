import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderTransitionNotice, noticeDates } from '../src/lib/plans/transition-notice.mjs'

test('official dates are real calendar dates 30 days apart', () => {
  assert.deepEqual(noticeDates('2027-01-04'), { start:'2027-01-04', end:'2027-02-03', startLabel:'04.01.2027', endLabel:'03.02.2027' })
  assert.equal(noticeDates('2027-02-30'), null)
})

test('test notice is labeled, uses example dates and contains the approved catalog', () => {
  const n = renderTransitionNotice({ test: true, currentLimit: 10, futureLimit: 3, affected: 2 })
  for (const s of ['Free','Build','Build Pro','Business','4,99 €','9,90 €','24,90 €','01.01.2030','31.01.2030','няма да бъдат изтрити']) assert.ok(n.html.includes(s), s)
  const catalog = readFileSync(new URL('../src/lib/plans/catalog.ts', import.meta.url), 'utf8')
  for (const price of [0,499,990,2490]) assert.match(catalog, new RegExp('priceCents: '+price+'[, ]'))
  assert.match(n.subject, /ТЕСТ/)
})
test('untrusted edits are escaped and official dates are never invented', () => {
  const n = renderTransitionNotice({ intro: '<script>alert(1)</script>', currentLimit: null, futureLimit: 3 })
  assert.ok(!n.html.includes('<script>'))
  assert.ok(n.html.includes('&lt;script&gt;'))
  assert.ok(n.html.includes('след официалното'))
  assert.ok(!n.html.includes('2030'))
})
