// 005C: listing statuses come only from the listing's own columns.
import { listingStatusBadges, listingStatusKey } from '../src/lib/listing-status'

let pass = 0, fail = 0
const ok = (name: string, cond: boolean, detail?: unknown) => {
  if (cond) { pass++; console.log('PASS ', name) } else { fail++; console.log('FAIL ', name, detail ?? '') }
}
const labels = (l: Parameters<typeof listingStatusBadges>[0]) => listingStatusBadges(l).map(b => b.label)

ok('active listing → Активна', listingStatusKey({ is_active: true, moderation_status: 'active' }) === 'active')
ok('archived listing → Архивирана, never "За редакция"', JSON.stringify(labels({ is_active: false, moderation_status: 'active' })) === JSON.stringify(['Архивирана']))
ok('flagged (hidden by moderator) → За редакция', listingStatusKey({ is_active: false, moderation_status: 'flagged' }) === 'needs_edit')
ok('flagged but active → За редакция', listingStatusKey({ is_active: true, moderation_status: 'flagged' }) === 'needs_edit')
ok('null moderation status counts as not flagged', listingStatusKey({ is_active: false, moderation_status: null }) === 'archived')
ok('active with quantity 0 adds Без наличност', labels({ is_active: true, quantity: 0 }).includes('Без наличност'))
ok('archived with quantity 0 does not add stock badge', !labels({ is_active: false, quantity: 0 }).includes('Без наличност'))

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
