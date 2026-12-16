import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 3: invoice flow helpers, webhook->ledger glue (switch, kinds, idempotent delegation) and subscription draft documents.
const load = (file, modules = {}) => {
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + file + '.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}; runInNewContext(code, { exports, require: n => { assert.ok(n in modules, n); return modules[n] } }); return exports
}
const fmt = load('billing/invoice-format'), ledger = load('billing/ledger')

test('money and billing period', () => {
  assert.equal(fmt.eur(5), '0.05'); assert.equal(fmt.eur(-1234), '-12.34'); assert.equal(fmt.eur(100), '1.00')
  assert.equal(JSON.stringify(fmt.previousMonth(new Date('2027-01-15T10:00:00Z'))), '{"start":"2026-12-01","end":"2026-12-31"}')
  assert.equal(JSON.stringify(fmt.previousMonth(new Date('2028-03-01T00:00:00Z'))), '{"start":"2028-02-01","end":"2028-02-29"}')
})

test('U7 recipient snapshot: declared private data wins, nothing is invented, unnamed recipient is refused', () => {
  const shop = { name: 'S', company_name: 'Стара ЕООД', eik: '111', vat_number: 'BG111', company_address: 'стар адрес' }
  assert.equal(JSON.stringify(fmt.recipientSnapshot(shop, { legal_name: 'Нова ООД', tin: '222', contact_email: 'a@b.bg' }, 'acc@x.bg')),
    JSON.stringify({ name: 'Нова ООД', address: 'стар адрес', tax_id: '222', vat_number: 'BG111', email: 'a@b.bg' }))
  assert.equal(fmt.recipientSnapshot({ name: 'S' }, null, 'acc@x.bg'), null, 'no legal name => no document')
  assert.equal(fmt.recipientSnapshot({ name: 'S', company_name: 'X' }, null, 'acc@x.bg').vat_number, null)
})

test('accounting CSV: header, BOM, quoting, decimal amounts and formula-injection protection', () => {
  const doc = { number: 'INV-2026-000001', doc_type: 'invoice', status: 'issued', issued_at: '2026-12-02', related_number: null, shop_id: 's1', recipient_snapshot: { name: '=HYPERLINK("x")', tax_id: '1' },
    tax_regime_code: 'r', period_start: '2026-12-01', period_end: '2026-12-31', net_cents: 1000, vat_cents: 0, gross_cents: 1000, currency: 'eur',
    lines: [{ line_no: 1, description: 'Комисионна, "10%"', charge_id: 'ch_1', amount_cents: 1000 }] }
  const csv = fmt.accountingCsv([doc])
  assert.ok(csv.startsWith('\uFEFFdocument_number,'))
  const [head, row] = csv.trim().split('\r\n'); assert.equal(head.split(',').length, 20)
  assert.ok(row.includes(`'=HYPERLINK`), 'formula prefix neutralised'); assert.ok(row.includes('"Комисионна, ""10%"""'))
  assert.ok(row.includes(',10.00,10.00,0.00,10.00,eur'))
  assert.equal(fmt.accountingCsv([]).trim().split('\r\n').length, 1)
})

const fakeAdmin = (enabled, calls) => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: enabled == null ? null : { enabled }, error: enabled === undefined ? { message: 'x' } : null }) }) }) }),
  rpc: (name, args) => { calls.push([name, args]); return { throwOnError: async () => ({ data: name === 'commission_accrue' ? true : 3 }) } },
})
test('webhook ledger glue: OFF by default and on read failure; ON delegates exactly the verified amounts', async () => {
  for (const state of [false, null, undefined]) {
    const calls = []; const a = fakeAdmin(state, calls)
    assert.equal(await ledger.ledgerAccrue(a, { charge: 'ch_1', shop: 's', amount: 1000, fee: 100, event: 'e' }), false)
    assert.equal(await ledger.ledgerApply(a, { charge: 'ch_1', shop: 's', refunded: 1, feeRefunded: 0, kind: 'refund', event: 'e' }), 0)
    assert.equal(await ledger.subscriptionDraft(a, { shop: 's', invoice: 'in_1', paid: 100, start: 1, end: 2 }), null)
    assert.equal(calls.length, 0, 'no RPC while the switch is off / unreadable')
  }
  const calls = []; const on = fakeAdmin(true, calls)
  assert.equal(await ledger.ledgerAccrue(on, { charge: 'ch_1', shop: 's', amount: 1000, fee: 100, event: 'e1' }), true)
  assert.equal(await ledger.ledgerApply(on, { charge: 'ch_1', shop: 's', refunded: 400, feeRefunded: 40, kind: 'refund', event: 'e2' }), 3)
  assert.equal(JSON.stringify(calls[1]), JSON.stringify(['commission_apply', { p_charge: 'ch_1', p_refunded_cents: 400, p_stripe_fee_refunded_cents: 40, p_kind: 'refund', p_event: 'e2' }]))
  assert.equal(await ledger.ledgerAccrue(on, { charge: 'bad', shop: 's', amount: 1, fee: 0, event: 'e' }), false, 'not a charge id')
  assert.equal(await ledger.ledgerAccrue(on, { charge: 'ch_1', shop: null, amount: 1, fee: 0, event: 'e' }), false)
  assert.equal(ledger.disputeLedgerKind('lost'), 'dispute_lost'); assert.equal(ledger.disputeLedgerKind('won'), null); assert.equal(ledger.disputeLedgerKind('needs_response'), null)
})

test('the real webhook wires the ledger only for verified order payments and never creates a Stripe refund', () => {
  const src = readFileSync(new URL('../src/lib/billing/webhook.ts', import.meta.url), 'utf8')
  assert.ok(/snapshot\.action === 'pay' && b\.kind === 'order_payment'/.test(src))
  assert.ok(/ledgerApply\(ctx\.admin/.test(src) && /subscriptionDraft\(ctx\.admin/.test(src))
  assert.ok(!/refunds\.create|applicationFees\.createRefund|transfers\.create|payouts\.create/.test(src + readFileSync(new URL('../src/lib/billing/ledger.ts', import.meta.url), 'utf8')), 'no refund/transfer/payout call')
})

test('subscription draft documents (D22): idempotent per Stripe invoice, validated, service_role only', async () => {
  const db = new PGlite(); const SHOP = '00000000-0000-0000-0000-0000000000a1'
  await db.exec(`create role anon; create role authenticated; create role service_role; create table public.shops(id uuid primary key); insert into public.shops values ('${SHOP}');
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb default '{}', description text not null, updated_at timestamptz default now(), updated_by uuid);
    create function public.append_only() returns trigger language plpgsql as $$ begin raise exception 'append-only'; end $$;`)
  for (const f of ['03-commission-ledger', '04-invoicing-flow']) { const sql = readFileSync(new URL(`../supabase/production/005j-${f}.sql`, import.meta.url), 'utf8'); await db.exec(sql); await db.exec(sql) }
  assert.equal((await db.query(`select count(*)::int c from legal_rules where enabled`)).rows[0].c, 0, 'both switches are installed OFF')
  const draft0 = async (inv = 'in_Abc1', amt = 599) => (await db.query(`select public.billing_subscription_draft($1,$2,$3,'2026-12-01','2026-12-31','Абонамент') d`, [SHOP, inv, amt])).rows[0].d
  assert.equal(await draft0(), null, 'default: Stripe invoices the subscription, the register creates NOTHING (no double invoicing)')
  await db.exec(`insert into billing_settings values ('subscription_invoicing','{"source":"register"}'::jsonb, now())`)
  const draft = async (inv = 'in_Abc1', amt = 599) => (await db.query(`select public.billing_subscription_draft($1,$2,$3,'2026-12-01','2026-12-31','Абонамент') d`, [SHOP, inv, amt])).rows[0].d
  const a = await draft(); assert.equal(await draft(), a, 'same Stripe invoice => same document')
  assert.equal((await db.query(`select count(*)::int c from billing_document_lines where document_id=$1`, [a])).rows[0].c, 1)
  assert.notEqual(await draft('in_Other2'), a)
  await assert.rejects(draft('not-an-invoice'), /invalid subscription invoice/); await assert.rejects(draft('in_Zero', 0), /invalid subscription invoice/)
  // issuing is refused again the moment the source is switched back to Stripe
  await db.exec(`update tax_regimes set enabled=true where code='no_vat_unconfirmed'; insert into billing_settings values ('issuer','{"name":"X"}'::jsonb, now())`)
  await db.exec(`update billing_settings set value='{"source":"stripe"}' where key='subscription_invoicing'`)
  await assert.rejects(db.query(`select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}')`, [a]), /subscription_invoiced_by_stripe/)
  await db.exec(`update billing_settings set value='{"source":"register"}' where key='subscription_invoicing'`)
  assert.match((await db.query(`select public.billing_issue_document($1,'no_vat_unconfirmed','{"name":"R"}') n`, [a])).rows[0].n, /^INV-/)
  assert.equal(await draft('in_Abc1'), a, 'the same Stripe invoice after issuing returns the issued document: never a second one')
  await db.exec('set role authenticated'); await assert.rejects(db.query(`select public.billing_subscription_draft('${SHOP}','in_X',1,'2026-12-01','2026-12-01','x')`), /permission denied/)
  await assert.rejects(db.query('select * from billing_document_emails'), /permission denied/); await db.exec('reset role')
})
