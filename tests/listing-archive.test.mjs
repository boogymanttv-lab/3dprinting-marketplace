// 005F: archive vs delete vs purge — static guarantees on the code and SQL (behaviour is proved in test/005f-archive-purge-sandbox.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('archiving never touches the moderation columns', () => {
  const removal = read('src/lib/listing-removal.ts')
  const update = removal.match(/update\(\{ is_active: false, archived_at[^)]*\)/)?.[0]
  assert.ok(update, 'archive writes is_active=false and archived_at')
  assert.doesNotMatch(update, /moderation|flagged/)
  const toggle = read('src/app/api/listings/[id]/toggle-active/route.ts')
  assert.doesNotMatch(toggle, /moderation_status:|moderation_note:|flagged_by:|flagged_at:/)
})

test('a moderator-returned listing can never be published by the seller through the toggle', () => {
  const toggle = read('src/app/api/listings/[id]/toggle-active/route.ts')
  const flaggedBranch = toggle.slice(toggle.indexOf("listing.moderation_status === 'flagged'"), toggle.indexOf('const update = listing.is_active'))
  assert.match(flaggedBranch, /archived_at: null/)
  assert.doesNotMatch(flaggedBranch, /is_active: true/)
})

test('archive and delete are visually and verbally distinct', () => {
  const archive = read('src/app/dashboard/listings/ArchiveButton.tsx'), del = read('src/app/dashboard/listings/DeleteButton.tsx')
  assert.match(archive, /Архивирай/); assert.doesNotMatch(archive, /text-danger/)
  assert.match(del, /Изтрий/); assert.match(del, /text-danger/)
})

test('purge is reachable only for super_admin, in the route and again in the database', () => {
  const route = read('src/app/api/admin/listings/[id]/purge/route.ts')
  assert.match(route, /role !== 'super_admin'/)
  assert.match(route, /Forbidden/)
  const sql = read('supabase/production/005f-02-purge-test-listing.sql')
  assert.match(sql, /role = 'super_admin'/)
  assert.match(sql, /grant execute on function public\.admin_listing_purge\(uuid, uuid, text, uuid\[\]\) to service_role/)
  assert.match(sql, /revoke all on function public\.admin_listing_purge\(uuid, uuid, text, uuid\[\]\) from public, anon, authenticated/)
  const table = read('src/components/admin/AdminListingsTable.tsx')
  assert.match(table, /viewerRole === 'super_admin' && \(/)
})

test('purge SQL: no CASCADE, no foreign-key change, no TRUNCATE, requires confirmation and refuses real money/foreign records', () => {
  const sql = read('supabase/production/005f-02-purge-test-listing.sql').replace(/--.*$/gm, '')
  assert.doesNotMatch(sql, /cascade/i)
  assert.doesNotMatch(sql, /alter table[^;]*(constraint|foreign)/i)
  assert.doesNotMatch(sql, /truncate/i)
  assert.doesNotMatch(sql, /drop (table|constraint)/i)
  for (const rule of ['billing_checkouts', "payment_method = 'card'", 'stripe_payment_intent_id', 'credit_transactions', 'buyer_id is distinct from owner', 'p_confirm is distinct from'])
    assert.ok(sql.includes(rule), rule)
})

test('Production SQL is additive and stays unapplied until approval', () => {
  const sql = read('supabase/production/005f-01-listing-archive.sql').replace(/--.*$/gm, '')
  assert.match(sql, /add column if not exists archived_at/)
  assert.doesNotMatch(sql, /drop |delete from|truncate|update public\./i)
})
