import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const src = readFileSync(new URL('../src/lib/shop-badges.ts', import.meta.url), 'utf8')

test('"verified" is granted only by the administration, never by Stripe Connect', () => {
  const line = src.split('\n').find(l => l.includes("out.push('verified')"))
  assert.ok(line, 'verified rule exists')
  assert.match(line, /verified_at/)
  assert.doesNotMatch(line, /stripe_connect/)
})

test('"top" depends only on top_at and no badge reads a plan', () => {
  const line = src.split('\n').find(l => l.includes("out.push('top')"))
  assert.match(line, /top_at/)
  assert.doesNotMatch(src, /plan_id|plan\b.*=/)
})
