// 006-02 is additive. Run explicitly with --dry-run or --apply and a fresh encrypted backup.
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { parseEnv } from 'node:util'
const { Client } = createRequire(import.meta.url)('pg')
const [config, ca, backup, mode] = process.argv.slice(2)
const ref = 'gyzjiwuaczfjrkztwjzm'
const fail = () => { throw new Error('preflight') }
if (!config || !ca || !backup || !['--dry-run','--apply'].includes(mode)) fail()
const env = parseEnv(readFileSync(config,'utf8'))
const url = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== ref || !url.hostname.endsWith('.pooler.supabase.com') ||
    decodeURIComponent(url.username) !== 'postgres.'+ref || url.port !== '5432' || url.pathname !== '/postgres') fail()
const manifest = JSON.parse(readFileSync(join(backup,'database-manifest.json'),'utf8'))
if (manifest.project !== ref || !Number.isFinite(Date.parse(manifest.timeUTC)) ||
    Date.now()-Date.parse(manifest.timeUTC) > 4*3600_000) fail()
const hash = createHash('sha256')
for await (const chunk of createReadStream(join(backup,'database.dump'))) hash.update(chunk)
if (hash.digest('hex') !== manifest.sha256) fail()
const sql = readFileSync(new URL('../supabase/production/006-02-marketing-campaigns.sql',import.meta.url),'utf8')
  .replace(/^begin;\s*$/m,'').replace(/^commit;\s*$/m,'')
const client = new Client({ host:url.hostname, port:5432, database:'postgres', user:decodeURIComponent(url.username),
  password:decodeURIComponent(url.password), ssl:{rejectUnauthorized:true,servername:url.hostname,ca:readFileSync(ca,'utf8')} })
let step = 'connect'
try {
  await client.connect()
  await client.query("begin; set local lock_timeout='5s'; set local statement_timeout='60s'")
  step='prerequisites'
  const {rows:[s]}=await client.query(`select to_regclass('public.marketing_campaigns') is null fresh,
    to_regprocedure('public.marketing_recipients()') is not null consent,
    to_regclass('public.email_provider_events') is not null events,
    to_regclass('public.profiles') is not null profiles`)
  if (!s.fresh || !s.consent || !s.events || !s.profiles) fail()
  step='migration'
  await client.query(sql)
  step='catalogue'
  const {rows:[v]}=await client.query(`select
    (select bool_and(relrowsecurity) from pg_class where oid in ('public.marketing_campaigns'::regclass,'public.marketing_campaign_recipients'::regclass)) rls,
    not has_table_privilege('authenticated','public.marketing_campaigns','select') private_table,
    not has_function_privilege('anon','public.marketing_campaign_claim(integer)','execute') private_rpc,
    has_function_privilege('service_role','public.marketing_campaign_claim(integer)','execute') worker`)
  if (!Object.values(v).every(Boolean)) fail()
  await client.query(mode==='--apply'?'commit':'rollback')
  console.log(JSON.stringify({mode,committed:mode==='--apply',checks:v}))
} catch {
  await client.query('rollback').catch(()=>{})
  console.error(JSON.stringify({error:'release stopped',step}))
  process.exitCode=1
} finally { await client.end().catch(()=>{}) }
