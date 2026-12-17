// D51.1: Sandbox-only. N concurrent legal-mail workers against one outbox with a small daily cap: how many mails are marked sent in total?
// Usage: E2E_CRON=<secret> node scripts/sandbox-mail-budget-race.mjs <cap> <workers>   (the server must run with PRINTINGBG_MAIL_DAILY_CAP=<cap>)
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parseEnv } from 'node:util'
const { Client } = createRequire(import.meta.url)('pg')
const env = parseEnv(readFileSync('.env.development.local', 'utf8')); const ref = env.PRINTINGBG_SANDBOX_SUPABASE_REF
if (!ref || ref === 'gyzjiwuaczfjrkztwjzm' || !ref.startsWith('hyhy')) throw new Error('Refusing: not the Sandbox')
const [cap, workers] = [Number(process.argv[2] ?? 3), Number(process.argv[3] ?? 4)], BASE = process.env.E2E_BASE ?? 'http://127.0.0.1:3300'
const db = new Client({ connectionString: env.PRINTINGBG_SANDBOX_DATABASE_URL, ssl: { rejectUnauthorized: false } }); await db.connect()
const saved = (await db.query(`select enabled from legal_rules where key = 'legal_mail'`)).rows[0].enabled
await db.query(`delete from legal_mail_outbox where dedupe_key like 'race-d51:%'`)
await db.query(`insert into legal_mail_outbox(dedupe_key, kind, to_email, subject, body) select 'race-d51:' || g, 'complaint_response', 'race' || g || '@example.test', 'race', 'race' from generate_series(1, 20) g`)
const before = (await db.query(`select count(*)::int n from legal_mail_outbox where state = 'sent' and sent_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'`)).rows[0].n
await db.query(`update legal_rules set enabled = true where key = 'legal_mail'`)
const res = await Promise.all(Array.from({ length: workers }, () => fetch(BASE + '/api/cron/legal-mail', { headers: { authorization: 'Bearer ' + process.env.E2E_CRON } }).then(r => r.json())))
const sent = (await db.query(`select count(*)::int n from legal_mail_outbox where dedupe_key like 'race-d51:%' and state = 'sent'`)).rows[0].n
const dup = (await db.query(`select count(*)::int n from legal_mail_outbox where dedupe_key like 'race-d51:%' and attempts > 1`)).rows[0].n
console.log(JSON.stringify({ cap, workers, sentBeforeToday: before, sentByRace: sent, attemptsOver1: dup, perWorker: res.map(r => r.testSent ?? r.budgetExhausted ?? r) }))
await db.query(`delete from legal_mail_outbox where dedupe_key like 'race-d51:%'`); await db.query(`update legal_rules set enabled = $1 where key = 'legal_mail'`, [saved]); await db.end()
