import assert from 'node:assert/strict'
import test from 'node:test'
import { isMessageRead } from '../src/lib/message-receipts.ts'

const receipt = { conversationId: 'a', unread: 2, through: '2026-12-21T12:00:00Z' }
const date = '2026-12-21T11:00:00Z'

test('only messages older than the recipient unread tail are read', () => {
  assert.equal(isMessageRead('a', date, 1, receipt), false)
  assert.equal(isMessageRead('a', date, 2, receipt), false)
  assert.equal(isMessageRead('a', date, 3, receipt), true)
  assert.equal(isMessageRead('a', date, 1, { ...receipt, unread: 0 }), true)
})

test('missing, stale, invalid or other conversation snapshots never mark read', () => {
  assert.equal(isMessageRead('a', date, 1, null), false)
  assert.equal(isMessageRead('b', date, 3, receipt), false)
  assert.equal(isMessageRead('a', '2026-12-21T13:00:00Z', 3, receipt), false)
  assert.equal(isMessageRead('a', date, 3, { ...receipt, unread: -1 }), false)
  assert.equal(isMessageRead('a', 'invalid', 3, receipt), false)
})
