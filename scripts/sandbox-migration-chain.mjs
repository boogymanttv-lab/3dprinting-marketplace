// 005J D37: expand/contract chain and rollback on the SANDBOX database only.
//   node scripts/sandbox-migration-chain.mjs fingerprint <file>   per-table row count + content hash of every table NOT created by 005j (+ row counts of the 005j tables)
//   node scripts/sandbox-migration-chain.mjs compare <file>       core tables must be identical (exit 1 otherwise); reports where the 005j rows went
//   node scripts/sandbox-migration-chain.mjs apply <stage>        stage: expand (00..07) | contract (08) | rollback (08 rollback + 005j-rollback) | forward (expand + contract)
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const { Client } = createRequire(process.env.PG_FROM ?? R)('pg')
const env = Object.fromEntries(readFileSync(R + '.env.development.local', 'utf8').split(/\r?\n/).filter(l => /^[A-Z_0-9]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
if (env.PRINTINGBG_SANDBOX_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm') throw new Error('Refusing: Production')
const c = new Client({ connectionString: env.PRINTINGBG_SANDBOX_DATABASE_URL, ssl: { rejectUnauthorized: false } }); await c.connect()
if (!(await c.query("select to_regclass('public.billing_sandbox') t")).rows[0].t) throw new Error('Not the Sandbox database')
const NEW = ['audit_log','consent_records','legal_declarations','legal_rules','seller_declarations','seller_profiles','shop_private','listing_gpsr','legal_documents','commission_charges','commission_events','commission_entries','billing_document_lines','billing_documents','billing_number_sequences','billing_settings','tax_regimes','billing_document_emails','billing_document_files','legal_mail_outbox','listing_legal_flags','order_withdrawals','safety_reports','seller_complaints','seller_restrictions','terms_notices','privacy_requests','retention_policies','security_incident_events','security_incidents','connect_link_archive']
const STAGES = { expand: [0, 1, 2, 3, 4, 5, 6, 7].map(i => ['005j-00-foundation', '005j-01-public-access', '005j-02-owner-id-protection', '005j-03-commission-ledger', '005j-04-invoicing-flow', '005j-05-phase4', '005j-06-privacy', '005j-07-connect'][i]),
  contract: ['005j-08-contract-shops-columns'], rollback: ['005j-08-rollback', '005j-rollback'] }
STAGES.forward = [...STAGES.expand, ...STAGES.contract]
const [cmd, arg] = process.argv.slice(2)
const q = async s => (await c.query(s)).rows
async function fingerprint() {
  const out = { core: {}, new: {}, archive: {} }
  for (const { table_name: t } of await q("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")) {
    const [r] = await q(`select count(*)::int n, coalesce(md5(string_agg(x::text, '' order by x::text)), '') h from public."${t}" x`)
    if (NEW.includes(t)) out.new[t] = r.n; else out.core[t] = r
  }
  for (const { table_schema: s, table_name: t } of await q("select table_schema, table_name from information_schema.tables where table_schema like 'rollback\\_archive%' order by 1, 2")) out.archive[t] = (out.archive[t] ?? 0) + (await q(`select count(*)::int n from ${s}."${t}"`))[0].n
  return out
}
if (cmd === 'fingerprint') { const f = await fingerprint(); writeFileSync(arg, JSON.stringify(f, null, 1)); console.log('core tables', Object.keys(f.core).length, 'new tables with rows', Object.entries(f.new).filter(([, n]) => n).map(([k, n]) => k + ':' + n).join(' ')) }
else if (cmd === 'compare') {
  const b = JSON.parse(readFileSync(arg, 'utf8')), n = await fingerprint(); let bad = 0
  for (const t of Object.keys(b.core)) { const same = n.core[t] && n.core[t].n === b.core[t].n && n.core[t].h === b.core[t].h; if (!same) { bad++; console.log('DIFF core', t, b.core[t].n, '->', n.core[t]?.n) } }
  console.log('core tables compared', Object.keys(b.core).length, 'different', bad)
  let lost = 0
  for (const [t, rows] of Object.entries(b.new)) { const where = (n.new[t] ?? 0) + (n.archive[t] ?? 0); if (where < rows) { lost++; console.log('LOST rows', t, rows, '->', where) } }
  console.log('005j tables checked', Object.keys(b.new).length, 'with lost rows', lost, '| public:', Object.keys(n.new).length, 'archive:', Object.keys(n.archive).length)
  await c.end(); process.exit(bad || lost ? 1 : 0)
} else if (cmd === 'apply') {
  for (const f of STAGES[arg] ?? (() => { throw new Error('stage') })()) { await c.query(readFileSync(R + 'supabase/production/' + f + '.sql', 'utf8')); console.log('applied', f) }
  await c.query("notify pgrst, 'reload schema'")
} else throw new Error('usage')
await c.end()
