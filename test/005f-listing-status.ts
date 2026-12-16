// Mission 005F: the three listing states, with the moderation flag kept apart from the seller's archive.
import assert from 'node:assert/strict'
import { listingStatusKey, listingStatusBadges } from '../src/lib/listing-status'

const t = (name: string, fn: () => void) => { fn(); console.log('PASS ', name) }
const base = { is_active: false, archived_at: null as string | null, moderation_status: 'active' as string | null }

t('active', () => assert.equal(listingStatusKey({ ...base, is_active: true }), 'active'))
t('moderator-returned, not archived → За редакция', () => assert.equal(listingStatusKey({ ...base, moderation_status: 'flagged' }), 'needs_edit'))
t('archived by the seller → Архивирана', () => assert.equal(listingStatusKey({ ...base, archived_at: '2026-12-16T10:00:00Z' }), 'archived'))
t('moderator-returned AND archived → Архивирана (the reported bug), flag still shown as a second badge', () => {
  const l = { ...base, moderation_status: 'flagged', archived_at: '2026-12-16T10:00:00Z' }
  assert.equal(listingStatusKey(l), 'archived')
  assert.deepEqual(listingStatusBadges(l).map(b => b.label), ['Архивирана', 'Върната от модератор'])
})
t('older inactive listing without the marker → Архивирана', () => assert.equal(listingStatusKey(base), 'archived'))
t('archived flag-free listing has no moderator badge', () => assert.deepEqual(listingStatusBadges({ ...base, archived_at: 'x' }).map(b => b.label), ['Архивирана']))
t('missing archived_at (old rows/columns) behaves as before', () => assert.equal(listingStatusKey({ is_active: true }), 'active'))
console.log('\nall passed')
