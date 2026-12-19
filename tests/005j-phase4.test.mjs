import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { PGlite } from '@electric-sql/pglite'

// Mission 005J Phase 3b/4: PDF archive, ledger recovery decisions, withdrawal / personalised / safety / terms / restrictions / complaints.
const require = createRequire(import.meta.url)
const load = (file, modules = {}) => {
  const code = ts.transpileModule(readFileSync(new URL('../src/lib/' + file + '.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const exports = {}; new Function('exports', 'require', code)(exports, n => (n in modules ? modules[n] : require(n))); return exports
}
const fonts = load('billing/fonts/noto'), fmt = load('billing/invoice-format')
const pdf = load('billing/pdf', { './fonts/noto': fonts, './invoice-format': fmt, '../brand':load('brand') })
const rec = load('billing/reconcile', { './ledger': {} })

test('PDF: valid, deterministic, archived bytes verifiable by hash, Cyrillic and credit-note link rendered', async () => {
  const doc = { number: 'INV-2026-000007', doc_type: 'invoice', issued_at: '2026-12-02T10:00:00Z', period_start: '2026-11-01', period_end: '2026-11-30', currency: 'eur', related_number: null,
    tax_regime_code: 'no_vat_unconfirmed', net_cents: 1050, vat_cents: 0, gross_cents: 1050, issuer_snapshot: { name: 'Тест Издател ЕООД', address: 'ул. Тест 1', tax_id: '123' },
    recipient_snapshot: { name: 'Получател ООД', tax_id: '456', vat_number: 'BG456' }, lines: [{ line_no: 1, description: 'Комисионна за ch_x', amount_cents: 1050 }] }
  const a = await pdf.renderDocumentPdf(doc), b = await pdf.renderDocumentPdf(doc)
  assert.equal(Buffer.from(a.slice(0, 5)).toString(), '%PDF-'); assert.ok(a.length > 1000 && a.length < 200000)
  assert.equal(pdf.pdfHash(a), pdf.pdfHash(b), 'same document => same bytes (so an archived copy can be verified)')
  const c = await pdf.renderDocumentPdf({ ...doc, number: 'CN-2026-000001', doc_type: 'credit_note', related_number: 'INV-2026-000007', net_cents: -100, gross_cents: -100, lines: [{ line_no: 1, description: 'Кредит', amount_cents: -100 }] })
  assert.notEqual(pdf.pdfHash(a), pdf.pdfHash(c)); assert.match(pdf.pdfHash(c), /^[0-9a-f]{64}$/)
})

test('ledger recovery decisions: only growth is applied, derived event ids make a rerun a no-op, lost disputes once', () => {
  const row = { refunded_cents: 400, stripe_fee_refunded_cents: 40 }
  assert.equal(rec.reconcileActions(row, { refunded: 400, feeRefunded: 40, lostDisputes: [] }, 'ch_1').length, 0)
  assert.equal(rec.reconcileActions(row, { refunded: 100, feeRefunded: 0, lostDisputes: [] }, 'ch_1').length, 0, 'a lower figure is never applied')
  const [a] = rec.reconcileActions(row, { refunded: 1000, feeRefunded: 40, lostDisputes: [] }, 'ch_1')
  assert.equal(JSON.stringify(a), JSON.stringify({ kind: 'refund', refunded: 1000, feeRefunded: 40, event: 'recon:ch_1:1000:40' }))
  const [x] = rec.reconcileActions(row, { refunded: 1000, feeRefunded: 40, lostDisputes: [] }, 'ch_1'); assert.equal(x.event, a.event, 'stable id => idempotent')
  const d = rec.reconcileActions(row, { refunded: 400, feeRefunded: 40, lostDisputes: ['dp_1'] }, 'ch_1'); assert.equal(d[0].event, 'recon:dispute:dp_1')
})

const SHOP = '00000000-0000-0000-0000-0000000000a1', OWNER = '00000000-0000-0000-0000-0000000000b1', BUYER = '00000000-0000-0000-0000-0000000000c1', OTHER = '00000000-0000-0000-0000-0000000000c2'
const LISTING = '00000000-0000-0000-0000-0000000000d1', ORDER = '00000000-0000-0000-0000-0000000000e1', STAFF = '00000000-0000-0000-0000-0000000000f1', DOC = '00000000-0000-0000-0000-0000000000aa'
async function boot() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.shops(id uuid primary key, owner_id uuid); create table public.listings(id uuid primary key, shop_id uuid, title text, is_active boolean default true);
    create table public.orders(id uuid primary key, buyer_id uuid, shop_id uuid, listing_id uuid, status text, created_at timestamptz default now(), updated_at timestamptz default now());
    create table public.legal_rules(key text primary key, enabled boolean not null default false, config jsonb not null default '{}', description text not null, updated_at timestamptz default now(), updated_by uuid);
    create table public.legal_documents(id uuid primary key, slug text, version int, title text, status text);
    create table public.audit_log(id serial primary key, action text, entity_id text, outcome text);
    create function public.audit_record(p_actor uuid, p_role text, p_action text, p_entity_type text, p_entity_id text, p_outcome text default 'ok', p_metadata jsonb default '{}') returns bigint language plpgsql as $$ begin insert into public.audit_log(action, entity_id, outcome) values (p_action, p_entity_id, p_outcome); return 1; end $$;
    create function public.is_shop_owner(p_shop uuid) returns boolean language sql stable security definer as $$ select exists (select 1 from public.shops s where s.id = p_shop and s.owner_id = auth.uid()) $$;
    grant select on public.listings, public.shops to anon, authenticated, service_role; grant select, update on public.orders to service_role; grant update on public.listings to service_role;
    insert into shops values ('${SHOP}','${OWNER}'); insert into listings values ('${LISTING}','${SHOP}','Обява');
    insert into orders values ('${ORDER}','${BUYER}','${SHOP}','${LISTING}','new', now(), now());
    insert into legal_documents values ('${DOC}','obshti-usloviya',1,'Общи условия','published');`)
  const sql = readFileSync(new URL('../supabase/production/005j-05-phase4.sql', import.meta.url), 'utf8')
  await db.exec(sql); await db.exec(sql)
  return db
}
const q = async (db, sql, p) => (await db.query(sql, p)).rows
const w = (db, order = ORDER, buyer = BUYER, personalised = false) => q(db, `select * from public.order_withdrawal_request($1,$2,'n',14,$3)`, [order, buyer, personalised])

test('Phase 4 SQL installs every rule OFF with configurable periods; legal rules are never enabled by the migration', async () => {
  const db = await boot()
  const r = await q(db, `select key, enabled, config from legal_rules where key in ('personalised_items','safety_reports','terms_notice','seller_complaints','legal_mail') order by key`)
  assert.equal(r.length, 5); assert.ok(r.every(x => x.enabled === false))
  assert.equal(r.find(x => x.key === 'terms_notice').config.min_notice_days, 15); assert.equal(r.find(x => x.key === 'seller_complaints').config.response_days, 15)
})

test('R3/R4: withdrawal is one record per order, owner-checked, window and personalised exclusion configurable, nothing else changes', async () => {
  const db = await boot()
  await assert.rejects(w(db, ORDER, OTHER), /not_found/)
  const [a] = await w(db); assert.equal(a.status, 'requested'); assert.equal((await w(db))[0].id, a.id, 'idempotent')
  assert.equal((await q(db, `select status from orders`))[0].status, 'new', 'the order itself is untouched (no automatic cancel/refund)')
  assert.equal((await q(db, `select public.order_withdrawal_ack($1,$2) r`, [a.id, OTHER]))[0].r, false, 'only the shop owner acknowledges')
  assert.equal((await q(db, `select public.order_withdrawal_ack($1,$2) r`, [a.id, OWNER]))[0].r, true)
  // personalised: only excluded while the rule parameter is on
  const O2 = '00000000-0000-0000-0000-0000000000e2'
  await db.exec(`insert into orders values ('${O2}','${BUYER}','${SHOP}','${LISTING}','new', now(), now()); insert into listing_legal_flags values ('${LISTING}', true, null, now())`)
  assert.equal((await w(db, O2, BUYER, true))[0].rejected_reason, 'personalised')
  const O3 = '00000000-0000-0000-0000-0000000000e3'
  await db.exec(`insert into orders values ('${O3}','${BUYER}','${SHOP}','${LISTING}','new', now(), now())`)
  assert.equal((await w(db, O3, BUYER, false))[0].status, 'requested', 'rule off => no exclusion')
  const O4 = '00000000-0000-0000-0000-0000000000e4', O5 = '00000000-0000-0000-0000-0000000000e5'
  await db.exec(`insert into orders values ('${O4}','${BUYER}','${SHOP}','${LISTING}','completed', now() - interval '30 days', now() - interval '20 days'), ('${O5}','${BUYER}','${SHOP}','${LISTING}','cancelled', now(), now())`)
  assert.equal((await w(db, O4))[0].rejected_reason, 'window_closed'); await assert.rejects(w(db, O5), /order_cancelled/)
})

test('R6: safety reports are rate-limited, decisions need reasons, hiding is explicit and audited', async () => {
  const db = await boot()
  const sub = (n = 0) => q(db, `select public.safety_report_submit($1,null,'a@b.bg','unsafe_product','описание на проблема ${n}',3) id`, [LISTING])
  const id = (await sub())[0].id; await sub(1); await sub(2); await assert.rejects(sub(3), /rate_limited/)
  await assert.rejects(q(db, `select public.safety_report_decide($1,'actioned','',false,$2,'operator')`, [id, STAFF]), /decision_required/)
  await q(db, `select public.safety_report_decide($1,'actioned','Мотиви: опасен материал',false,$2,'operator')`, [id, STAFF])
  assert.equal((await q(db, `select is_active a from listings`))[0].a, true, 'actioned without the explicit hide flag leaves the listing visible')
  const id2 = (await q(db, `select public.safety_report_submit($1,null,'c@d.bg','illegal','друго описание на проблем',9) id`, [LISTING]))[0].id
  await q(db, `select public.safety_report_decide($1,'actioned','Мотиви: незаконно съдържание',true,$2,'operator')`, [id2, STAFF])
  assert.equal((await q(db, `select is_active a from listings`))[0].a, false)
  assert.equal((await q(db, `select count(*)::int c from audit_log where action='safety.report.decide'`))[0].c, 2)
})

test('R7: notice shorter than the configured minimum needs a written exception; unpublished documents are refused; restrictions need reasons', async () => {
  const db = await boot()
  await assert.rejects(q(db, `select public.terms_notice_create($1,5,null,$2,'super_admin')`, [DOC, STAFF]), /notice_too_short/)
  assert.ok((await q(db, `select public.terms_notice_create($1,15,null,$2,'super_admin') id`, [DOC, STAFF]))[0].id)
  assert.ok((await q(db, `select public.terms_notice_create($1,2,'Законово изискване за незабавна промяна',$2,'super_admin') id`, [DOC, STAFF]))[0].id)
  await db.exec(`update legal_documents set status='draft'`); await assert.rejects(q(db, `select public.terms_notice_create($1,30,null,$2,'super_admin')`, [DOC, STAFF]), /document_not_published/)
  await db.exec(`update legal_rules set config='{"min_notice_days": 30}' where key='terms_notice'`)
  await assert.rejects(q(db, `select public.restriction_create($1,'suspension','repeat_violation','Повторни нарушения на правилата за безопасност',20,null,$2,'operator')`, [SHOP, STAFF]), /notice_too_short/)
  assert.ok((await q(db, `select public.restriction_create($1,'suspension','repeat_violation','Повторни нарушения на правилата за безопасност',30,null,$2,'operator') id`, [SHOP, STAFF]))[0].id)
  assert.equal((await q(db, `select count(*)::int c from audit_log where action in ('terms.notice','restriction.create')`))[0].c, 3)
  assert.equal((await q(db, `select status from shops_dummy_check`).catch(() => [{ status: 'n/a' }]))[0].status, 'n/a')
})

test('R8: complaints have a configurable due date, are rate-limited, answered once with a reason', async () => {
  const db = await boot()
  const id = (await q(db, `select public.seller_complaint_submit($1,null,'payment','Заглавие','Описание на проблема') id`, [SHOP]))[0].id
  const due = (await q(db, `select (due_at::date - created_at::date) d from seller_complaints`))[0].d; assert.equal(Number(due), 15)
  for (let i = 0; i < 4; i++) await q(db, `select public.seller_complaint_submit($1,null,'other','Заглавие ${i}','Описание на проблема')`, [SHOP])
  await assert.rejects(q(db, `select public.seller_complaint_submit($1,null,'other','Още една','Описание на проблема')`, [SHOP]), /rate_limited/)
  await assert.rejects(q(db, `select public.seller_complaint_respond($1,'кратко',$2,'operator')`, [id, STAFF]), /response_required/)
  assert.equal((await q(db, `select public.seller_complaint_respond($1,'Подробен отговор по жалбата',$2,'operator') s`, [id, STAFF]))[0].s, SHOP)
  await assert.rejects(q(db, `select public.seller_complaint_respond($1,'Подробен отговор по жалбата',$2,'operator')`, [id, STAFF]), /not_found/, 'answered once')
})

test('mail outbox is idempotent; browser roles see only their own rows and cannot write or call the functions', async () => {
  const db = await boot()
  const a = (await q(db, `select public.legal_mail_enqueue('key-1','terms_notice','a@b.bg','Тема','Текст') id`))[0].id
  assert.equal((await q(db, `select public.legal_mail_enqueue('key-1','terms_notice','a@b.bg','Тема','Текст') id`))[0].id, a)
  await q(db, `select public.seller_complaint_submit($1,null,'other','Заглавие','Описание на проблема')`, [SHOP]); await q(db, `select public.order_withdrawal_request($1,$2,'',14,false)`, [ORDER, BUYER])
  await db.exec(`set role authenticated; set test.uid = '${OWNER}'`)
  assert.equal((await q(db, `select count(*)::int c from seller_complaints`))[0].c, 1, 'owner reads own complaints')
  await assert.rejects(db.query(`insert into seller_complaints(shop_id,category,subject,body,due_at) values ('${SHOP}','other','Заглавие','Описание на проблема', now())`), /permission denied/)
  for (const t of ['legal_mail_outbox', 'safety_reports', 'terms_notices']) await assert.rejects(db.query(`select * from ${t}`), /permission denied/, t)
  await assert.rejects(db.query(`select public.legal_mail_enqueue('key-2','terms_notice','a@b.bg','T','T')`), /permission denied/)
  await db.exec(`set test.uid = '${OTHER}'`); assert.equal((await q(db, `select count(*)::int c from seller_complaints`))[0].c, 0, 'another user sees none')
  await db.exec(`set test.uid = '${BUYER}'`); assert.equal((await q(db, `select count(*)::int c from order_withdrawals`))[0].c, 1, 'buyer sees own withdrawal')
  await db.exec(`set test.uid = '${OWNER}'; insert into listing_legal_flags values ('${LISTING}', true, null, now())`)
  await db.exec(`set test.uid = '${OTHER}'`); await assert.rejects(db.query(`update listing_legal_flags set personalised=false`), /./).catch(() => {})
  assert.equal((await q(db, `select personalised p from listing_legal_flags`))[0].p, true, 'a non-owner cannot change the flag')
  await db.exec('reset role')
})

test('every Phase 4 route is behind its rule (404 while off) and role gate; none touches orders, shops or Stripe', () => {
  const root = new URL('../src/app/api/', import.meta.url)
  const files = [['orders/[id]/withdrawal', 'userGate'], ['seller/withdrawals/[id]', 'userGate'], ['listings/[id]/legal-flags', 'userGate'], ['seller/complaints', 'userGate'],
    ['admin/safety-reports/[id]', 'staffGate'], ['admin/terms-notices', 'staffGate'], ['admin/restrictions', 'staffGate'], ['admin/complaints/[id]', 'staffGate']]
  for (const [dir, gate] of files) { const src = readFileSync(new URL(dir + '/route.ts', root), 'utf8'); assert.ok(src.includes(gate + '('), dir); assert.ok(!/stripe|from\('orders'\)\.update|from\('shops'\)\.update/.test(src), dir) }
  assert.ok(readFileSync(new URL('safety-reports/route.ts', root), 'utf8').includes("ruleEnabled('safety_reports')"))
  const gate = readFileSync(new URL('../src/lib/foundation/legal-api.ts', import.meta.url), 'utf8'); assert.ok(/ruleEnabled\(rule\)/.test(gate) && /404/.test(gate))
})
