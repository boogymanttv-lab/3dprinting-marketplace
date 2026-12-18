// Explicit, backup-gated release of the additive Mission 007 schema.
// Usage: node scripts/production-apply-007.mjs CONFIG CA BACKUP --apply|--verify
import { Client } from 'pg'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

const [config, ca, backup, mode] = process.argv.slice(2)
const project = 'gyzjiwuaczfjrkztwjzm'
const check = value => { if (!value) throw new Error('preflight') }
check(config && ca && backup && ['--apply','--verify'].includes(mode))
const env = parseEnv(readFileSync(config, 'utf8'))
const url = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
check(env.PRINTINGBG_PRODUCTION_SUPABASE_REF === project && ['postgres:','postgresql:'].includes(url.protocol) &&
  /^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(url.hostname) &&
  decodeURIComponent(url.username) === 'postgres.'+project && url.port === '5432' && url.pathname === '/postgres')
if (mode === '--apply') {
  const manifest = JSON.parse(readFileSync(join(backup,'database-manifest.json'),'utf8'))
  const age = Date.now() - Date.parse(manifest.timeUTC)
  check(manifest.project === project && Number.isFinite(age) && age >= 0 && age < 4*3600_000)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(join(backup,'database.dump'))) hash.update(chunk)
  check(hash.digest('hex') === manifest.sha256)
}
const files = ['007-01-growth.sql','007-02-growth-metrics.sql','007-03-consented-growth-views.sql',
  '007-04-communications.sql','007-05-seller-growth.sql']
const client = new Client({host:url.hostname,port:5432,database:'postgres',user:decodeURIComponent(url.username),
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true,servername:url.hostname,ca:readFileSync(ca,'utf8')}})
let step='connect'
try {
  await client.connect()
  await client.query(mode === '--apply' ? "begin; set local lock_timeout='3s'; set local statement_timeout='60s'" :
    "begin read only; set local statement_timeout='30s'")
  if (mode === '--apply') {
    step='prerequisites'
    const {rows:[r]}=await client.query(`select
      to_regclass('public.growth_referral_codes') is null fresh,
      to_regclass('public.commission_charges') is not null ledger,
      to_regclass('public.ad_daily_stats') is not null ads,
      to_regclass('public.billing_documents') is not null documents,
      to_regprocedure('public.email_direct_enqueue(text,text,jsonb,timestamptz)') is not null mail,
      current_database()='postgres' database`)
    check(Object.values(r).every(Boolean))
    for (const file of files) {
      step=file
      const sql=readFileSync(new URL('../supabase/production/'+file,import.meta.url),'utf8')
      check(/^begin;\r?$/m.test(sql) && /^commit;\r?$/m.test(sql))
      await client.query(sql.replace(/^begin;\r?$/m,'').replace(/^commit;\r?$/m,''))
    }
  }
  step='catalogue'
  const {rows:[r]}=await client.query(`select
    (select bool_and(relrowsecurity) from pg_class where oid in
      ('public.growth_referral_codes'::regclass,'public.growth_referrals'::regclass,'public.shop_follows'::regclass,
       'public.saved_searches'::regclass,'public.growth_daily_views'::regclass,'public.platform_announcements'::regclass,
       'public.service_notices'::regclass,'public.service_notice_recipients'::regclass)) rls,
    not has_table_privilege('anon','public.platform_announcements','select') private_announcements,
    not has_table_privilege('authenticated','public.service_notices','select') private_notices,
    not has_function_privilege('anon','public.growth_my_referral()','execute') private_referral,
    not has_function_privilege('authenticated','public.growth_admin_metrics(integer)','execute') private_metrics,
    not has_function_privilege('authenticated','public.growth_record_view(uuid,uuid)','execute') private_views,
    has_function_privilege('service_role','public.growth_admin_metrics(integer)','execute') admin_metrics,
    has_function_privilege('authenticated','public.growth_recommendations()','execute') own_recommendations`)
  check(Object.values(r).every(Boolean))
  step='aggregate smoke'
  await client.query("select public.growth_admin_metrics(7), public.growth_seller_metrics('00000000-0000-0000-0000-000000000000',7), public.admin_service_notice_history()")
  if (mode === '--apply') await client.query("notify pgrst, 'reload schema'")
  await client.query(mode === '--apply' ? 'commit' : 'rollback')
  console.log(JSON.stringify({mode,committed:mode==='--apply',checks:r}))
} catch {
  await client.query('rollback').catch(()=>{})
  console.error(JSON.stringify({error:'release stopped',step}))
  process.exitCode=1
} finally { await client.end().catch(()=>{}) }
