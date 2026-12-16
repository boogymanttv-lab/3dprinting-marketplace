import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 2 (T8): financial invariants of the commission ledger and the invoice/credit-note register, on real PostgreSQL (PGlite).
// Expected Stripe behaviour comes from the real Sandbox probe (scripts/sandbox-application-fee-probe.mjs, report D31.1).
const SQL = readFileSync(new URL('../supabase/production/005j-03-commission-ledger.sql', import.meta.url), 'utf8')
const SHOP = '00000000-0000-0000-0000-0000000000a1'
const boot = async () => {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.shops(id uuid primary key);
    insert into public.shops values ('${SHOP}');
    create function public.append_only() returns trigger language plpgsql as $$ begin raise exception 'append-only'; end $$;`)
  await db.exec(SQL); await db.exec(SQL) // idempotent
  await db.exec(`update public.tax_regimes set enabled=true where code in ('no_vat_unconfirmed','vat_standard_unconfirmed');
    insert into public.billing_settings values ('issuer','{"name":"TEST ISSUER"}'::jsonb, now());`)
  return db
}
const q = async (db, sql, p) => (await db.query(sql, p)).rows
const accrue = (db, ch, total, fee, ev = 'ev_acc_' + ch) => q(db, `select public.commission_accrue($1,$2,null,$3,$4,'eur',$5) r`, [ch, SHOP, total, fee, ev])
const apply = (db, ch, ref, feeRef, kind, ev) => q(db, `select public.commission_apply($1,$2,$3,$4,$5) r`, [ch, ref, feeRef, kind, ev])
const credited = async (db, ch) => Number((await q(db, `select coalesce(-sum(amount_cents),0)::int c from commission_entries where charge_id=$1 and entry_type='credit'`, [ch]))[0].c)

test('accrual is idempotent and rejects a conflicting replay', async () => {
  const db = await boot()
  assert.equal((await accrue(db, 'ch_1', 1001, 100))[0].r, true)
  assert.equal((await accrue(db, 'ch_1', 1001, 100))[0].r, false, 'same event: no second accrual')
  assert.equal((await q(db, `select count(*)::int c from commission_entries where charge_id='ch_1'`))[0].c, 1)
  await assert.rejects(accrue(db, 'ch_1', 1001, 150, 'ev_other'), /conflicting accrual/)
  assert.equal((await accrue(db, 'ch_zero', 500, 0))[0].r, false)
  assert.equal((await q(db, `select count(*)::int c from commission_entries where charge_id='ch_zero'`))[0].c, 0, '0% (cash on delivery) creates no commission entry')
})

test('cumulative rounding: partial refunds never credit more than the commission, in any split', async () => {
  const db = await boot()
  for (const [i, [total, fee, parts]] of [[1001, 100, [333, 333, 335]], [999, 100, [1, 1, 997]], [1000, 99, [250, 250, 250, 250]], [333, 33, [111, 111, 111]], [1, 1, [1]]].entries()) {
    const ch = 'ch_c' + i; await accrue(db, ch, total, fee)
    let cum = 0
    for (const [k, p] of parts.entries()) { cum += p; await apply(db, ch, cum, 0, 'refund', `ev_${ch}_${k}`) }
    assert.equal(await credited(db, ch), fee, `${ch}: fully refunded => exactly the commission is credited (${fee})`)
    const c = (await q(db, `select * from commission_charges where charge_id=$1`, [ch]))[0]
    assert.equal(c.credited_cents, fee); assert.equal(c.reconcile_needed, false)
  }
})

test('double-refund protection: replayed, stale and over-sized events change nothing', async () => {
  const db = await boot(); await accrue(db, 'ch_d', 1000, 100)
  await apply(db, 'ch_d', 400, 0, 'refund', 'e1')
  assert.equal(await credited(db, 'ch_d'), 40)
  assert.equal((await apply(db, 'ch_d', 400, 0, 'refund', 'e1'))[0].r, 0, 'replayed event id')
  assert.equal((await apply(db, 'ch_d', 400, 0, 'refund', 'e2'))[0].r, 0, 'same cumulative total, new event id')
  assert.equal((await apply(db, 'ch_d', 100, 0, 'refund', 'e3'))[0].r, 0, 'stale (lower) cumulative total')
  assert.equal(await credited(db, 'ch_d'), 40)
  await apply(db, 'ch_d', 5000, 0, 'refund', 'e4') // absurd over-refund is capped at the charge
  assert.equal(await credited(db, 'ch_d'), 100, 'never exceeds the commission')
  await apply(db, 'ch_d', 5000, 0, 'refund', 'e5'); assert.equal(await credited(db, 'ch_d'), 100)
  await assert.rejects(apply(db, 'ch_unknown', 1, 0, 'refund', 'e6'), /unknown charge/)
})

test('credited (invoice reduction), returned by Stripe and owed-but-unreturned are kept apart', async () => {
  const db = await boot(); const st = async ch => (await q(db, `select credited_cents c, stripe_fee_refunded_cents r, unreturned_cents u, reconcile_needed f from commission_charges where charge_id=$1`, [ch]))[0]
  await accrue(db, 'ch_s', 1000, 100)
  await apply(db, 'ch_s', 1000, 100, 'refund', 's1')
  assert.deepEqual(await st('ch_s'), { c: 100, r: 100, u: 0, f: false }, 'Stripe returned everything: invoice is reduced, nothing is owed')
  await accrue(db, 'ch_p', 1000, 100)
  await apply(db, 'ch_p', 400, 40, 'refund', 'p1'); assert.deepEqual(await st('ch_p'), { c: 40, r: 40, u: 0, f: false })
  await apply(db, 'ch_p', 1000, 40, 'refund', 'p2'); assert.deepEqual(await st('ch_p'), { c: 100, r: 40, u: 60, f: false }, 'the rest is owed, NOT returned: never reported as a refund')
  await accrue(db, 'ch_l', 1000, 100); await apply(db, 'ch_l', 1000, 0, 'refund', 'l1')
  assert.deepEqual(await st('ch_l'), { c: 100, r: 0, u: 100, f: false }, 'credited but Stripe returned nothing yet')
  await apply(db, 'ch_l', 1000, 100, 'fee_refund', 'l2')
  assert.deepEqual(await st('ch_l'), { c: 100, r: 100, u: 0, f: false }, 'a later Stripe fee refund only turns owed into returned; the credit is not duplicated')
  assert.equal(await credited(db, 'ch_l'), 100)
})

test('one accrual per charge even when several events report the same payment', async () => {
  const db = await boot()
  assert.equal((await accrue(db, 'ch_m', 1000, 100, 'evt_a'))[0].r, true)
  assert.equal((await accrue(db, 'ch_m', 1000, 100, 'evt_b'))[0].r, false, 'async_payment_succeeded after completed')
  assert.equal((await q(db, `select count(*)::int c from commission_entries where charge_id='ch_m' and entry_type='accrual'`))[0].c, 1)
})

test('a lost dispute credits the whole commission once', async () => {
  const db = await boot(); await accrue(db, 'ch_x', 800, 80)
  await apply(db, 'ch_x', 0, 0, 'dispute_lost', 'x1'); assert.equal(await credited(db, 'ch_x'), 80)
  await apply(db, 'ch_x', 800, 0, 'refund', 'x2'); assert.equal(await credited(db, 'ch_x'), 80)
})

test('ledger rows are append-only; only a one-time document assignment is possible', async () => {
  const db = await boot(); await accrue(db, 'ch_a', 1000, 100)
  await assert.rejects(db.exec(`delete from commission_entries`), /append-only/)
  await assert.rejects(db.exec(`update commission_entries set amount_cents = 1`), /append-only/)
  await assert.rejects(db.exec(`delete from commission_charges`), /append-only/)
})

test('invoice register: draft -> issue is gapless, snapshots parties, immutable, regime must be enabled', async () => {
  const db = await boot()
  for (const [i, c] of ['ch_i1', 'ch_i2'].entries()) await accrue(db, c, 1000 + i, 100)
  const [inv] = (await q(db, `select public.billing_commission_draft($1, current_date - 1, current_date) ids`, [SHOP]))[0].ids
  assert.equal((await q(db, `select count(*)::int c from billing_document_lines where document_id=$1`, [inv]))[0].c, 2)
  assert.equal((await q(db, `select count(*)::int c from commission_entries where document_id is null`))[0].c, 0, 'entries are claimed once')
  assert.deepEqual((await q(db, `select public.billing_commission_draft($1, current_date - 1, current_date) ids`, [SHOP]))[0].ids, [], 'a second run finds nothing to invoice')
  await db.exec(`update tax_regimes set enabled=false where code='no_vat_unconfirmed'`)
  await assert.rejects(q(db, `select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}')`, [inv]), /regime_not_enabled/)
  await db.exec(`update tax_regimes set enabled=true where code='no_vat_unconfirmed'`)
  await assert.rejects(q(db, `select public.billing_issue_document($1,'no_vat_unconfirmed','{}')`, [inv]), /recipient_incomplete/)
  const num = (await q(db, `select public.billing_issue_document($1,'vat_standard_unconfirmed','{"name":"R"}') n`, [inv]))[0].n
  assert.match(num, /^INV-\d{4}-000001$/)
  const d = (await q(db, `select * from billing_documents where id=$1`, [inv]))[0]
  assert.equal(d.net_cents, 200); assert.equal(d.vat_cents, 40); assert.equal(d.gross_cents, 240) // configurable regime (placeholder 20%), not a confirmed rate
  assert.equal(d.issuer_snapshot.name, 'TEST ISSUER'); assert.equal(d.recipient_snapshot.name, 'R')
  await assert.rejects(q(db, `select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}')`, [inv]), /already issued/)
  await assert.rejects(db.exec(`update billing_documents set net_cents=1 where status='issued'`), /immutable/)
  await assert.rejects(db.exec(`delete from billing_documents where status='issued'`), /never deleted/)
  await assert.rejects(db.exec(`delete from billing_document_lines`), /immutable/)
})

test('a refund after issuing goes on a credit note linked to that invoice; the invoice is untouched', async () => {
  const db = await boot(); await accrue(db, 'ch_n', 1000, 100)
  const [inv] = (await q(db, `select public.billing_commission_draft($1, current_date - 1, current_date) ids`, [SHOP]))[0].ids
  await q(db, `select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}')`, [inv])
  await apply(db, 'ch_n', 250, 0, 'refund', 'n1'); await apply(db, 'ch_n', 1000, 0, 'refund', 'n2')
  const ids = (await q(db, `select public.billing_commission_draft($1, current_date - 1, current_date) ids`, [SHOP]))[0].ids
  assert.equal(ids.length, 1)
  const cn = (await q(db, `select * from billing_documents where id=$1`, [ids[0]]))[0]
  assert.equal(cn.doc_type, 'credit_note'); assert.equal(cn.related_document_id, inv)
  const num = (await q(db, `select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}') n`, [cn.id]))[0].n
  assert.match(num, /^CN-\d{4}-000001$/)
  assert.equal((await q(db, `select net_cents n from billing_documents where id=$1`, [cn.id]))[0].n, -100, 'credits sum to the full commission')
  assert.equal((await q(db, `select net_cents n from billing_documents where id=$1`, [inv]))[0].n, 100, 'original invoice unchanged')
})

test('nothing here is reachable from browser roles; only service_role may call the functions', async () => {
  const db = await boot()
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`)
    for (const tb of ['commission_charges', 'commission_entries', 'billing_documents', 'billing_settings', 'tax_regimes']) await assert.rejects(db.query(`select * from ${tb}`), /permission denied/, `${role} ${tb}`)
    await assert.rejects(db.query(`select public.commission_apply('x',1,0,'refund','e')`), /permission denied/)
    await db.exec('reset role')
  }
  await db.exec('set role service_role'); await db.query('select count(*) from commission_charges'); await db.exec('reset role')
})
