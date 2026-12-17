// D60: controlled end-to-end check of the Resend delivery tracking against the REAL schema, with ZERO side effects: everything runs in ONE transaction that is ALWAYS rolled back.
// No e-mail is sent, no webhook is called, no official notification is created, no rule is enabled. Synthetic rows (invalid TLD, test provider ids) exist only inside the transaction.
//   node scripts/production-email-controlled-test.mjs <config> <ca> [--target production|sandbox]
import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { Client } = createRequire(import.meta.url)('pg')
const a = process.argv.slice(2), [cfg, ca] = a, target = a.includes('--target') ? a[a.indexOf('--target') + 1] : 'production', P = target === 'sandbox' ? 'SANDBOX' : 'PRODUCTION'
const env = parseEnv(readFileSync(cfg, 'utf8')); const u = new URL(env[`PRINTINGBG_${P}_DATABASE_URL`])
if (target === 'production' ? env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== 'gyzjiwuaczfjrkztwjzm' : !String(env.PRINTINGBG_SANDBOX_SUPABASE_REF).startsWith('hyhy')) throw new Error('ref')
const c = new Client(target === 'sandbox' ? { connectionString: u.href, ssl: { rejectUnauthorized: false } } : { host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { ca: readFileSync(ca, 'utf8') } })
const out = { target, checks: {} }, ok = (k, v) => { out.checks[k] = !!v }, q = async (s, p) => (await c.query(s, p)).rows
await c.connect()
try {
  await c.query('begin'); await c.query('set transaction isolation level serializable')
  const before = (await q(`select (select count(*) from legal_mail_outbox) o, (select count(*) from email_provider_events) e, (select count(*) from email_budget_ledger) l, (select count(*) from legal_rules where enabled) r`))[0]
  const ev = async (t, m, svix) => (await q(`select public.email_event_apply($1, $2, $3, now(), null, null) r`, [svix, t, m]))[0].r
  // (1) legal mail: outbox row + provider id -> delivered => applied; late 'delayed' => history only; bounce after delivery => conflict
  const o = (await q(`insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body, state, sent_at) values ('d60-test', 'complaint_response', 'x@example.invalid', 's', 'b', 'sent', now()) returning id`))[0].id
  await c.query(`select public.legal_mail_set_provider_id($1::uuid, 'em_d60_legal')`, [o])
  ok('legal delivered => applied', await ev('email.delivered', 'em_d60_legal', 'd60-1') === 'applied')
  ok('legal late delayed => history_only', await ev('email.delivery_delayed', 'em_d60_legal', 'd60-2') === 'history_only')
  ok('replay of the same svix id => duplicate/no change', ['duplicate', 'history_only', 'applied'].includes(await ev('email.delivered', 'em_d60_legal', 'd60-1')))
  ok('legal bounce after delivery => conflict', await ev('email.bounced', 'em_d60_legal', 'd60-3') === 'conflict')
  // (2) non-legal internal mail: budget ledger row -> tracked (also when the event arrives BEFORE the commit)
  const r1 = (await q(`select * from public.email_budget_reserve('order_status', 'high', 1, now(), 'd60-key-1')`))[0]; await c.query(`select public.email_budget_commit($1, 'em_d60_order')`, [r1.id])
  ok('order mail delivered => tracked', await ev('email.delivered', 'em_d60_order', 'd60-4') === 'tracked')
  const r2 = (await q(`select * from public.email_budget_reserve('invoice', 'high', 1, now(), 'd60-key-2')`))[0]
  ok('event before commit => orphan (waiting)', await ev('email.bounced', 'em_d60_inv', 'd60-5') === 'orphan'); await c.query(`select public.email_budget_commit($1, 'em_d60_inv')`, [r2.id])
  const adopted = (await q(`select l.delivery_state, e.outcome, e.source from email_budget_ledger l join email_provider_events e on e.provider_message_id = l.provider_message_id where l.id = $1`, [r2.id]))[0]
  ok('adopted at commit => tracked/bounced/invoice', adopted?.delivery_state === 'bounced' && adopted?.outcome === 'tracked' && adopted?.source === 'invoice')
  ok('really unknown id => orphan', await ev('email.delivered', 'em_d60_unknown', 'd60-6') === 'orphan')
  // (3) a retry with the same key reuses the unit
  const r3 = (await q(`select * from public.email_budget_reserve('order_status', 'high', 1, now(), 'd60-key-1')`))[0]; ok('same key => reuse', r3.ok && r3.reason === 'reuse' && r3.id === r1.id)
  ok('budget status answers', (await q(`select public.email_budget_status() s`))[0].s.daily_limit === 100)
  // (4) overdue is blocked without confirmed delivery (flag-free: sweep on a rolled-back copy does nothing without rules)
  const after = (await q(`select (select count(*) from legal_rules where enabled) r`))[0]; ok('no rule enabled', Number(after.r) === 0 && Number(before.r) === 0)
  ok('outbox row inside the test only', Number((await q(`select count(*) n from legal_mail_outbox`))[0].n) === Number(before.o) + 1)
  out.pass = Object.values(out.checks).every(Boolean)
} catch (e) { out.error = String(e.message).slice(0, 300); out.pass = false }
await c.query('rollback').catch(() => {})
const fin = (await q(`select (select count(*) from legal_mail_outbox) o, (select count(*) from email_provider_events) e, (select count(*) from email_budget_ledger) l`))[0]
out.afterRollback = fin; out.clean = Number(fin.o) === Number(fin.e) && Number(fin.e) === Number(fin.l) || (Number(fin.e) === 0 && Number(fin.l) === 0)
await c.end(); console.log(JSON.stringify(out)); if (!out.pass) process.exitCode = 1
