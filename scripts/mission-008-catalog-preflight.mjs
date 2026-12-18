import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import pg from 'pg'

const ref = 'gyzjiwuaczfjrkztwjzm'
const env = parseEnv(readFileSync(process.argv[2], 'utf8'))
if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== ref) throw new Error('Project mismatch')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
const user = decodeURIComponent(u.username)
if (!['postgres:', 'postgresql:'].includes(u.protocol) || u.pathname !== '/postgres' ||
    !((u.hostname === 'db.'+ref+'.supabase.co') || (/^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(u.hostname) && user.endsWith('.'+ref))) ||
    (u.port && u.port !== '5432')) throw new Error('Endpoint mismatch')
const ca = process.argv[3] ? readFileSync(process.argv[3], 'utf8') : undefined
const db = new pg.Client({host:u.hostname,port:5432,database:'postgres',user,password:decodeURIComponent(u.password),
  ssl:{rejectUnauthorized:true,servername:u.hostname,...(ca ? {ca} : {})},options:'-c default_transaction_read_only=on',connectionTimeoutMillis:10000})
try {
  await db.connect()
  await db.query('begin read only')
  const {rows:[r]} = await db.query(`select
    (select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls,
    current_setting('transaction_read_only') as read_only,
    (select jsonb_agg(jsonb_build_object('table',table_name,'column',column_name) order by table_name,column_name)
      from information_schema.columns where table_schema='public' and
      ((table_name='listings' and column_name in ('images','is_active','is_request_order','created_at','id'))
       or (table_name='shops' and column_name in ('logo_url','banner_url','rating','is_active','id'))
       or (table_name='requests' and column_name in ('image_url','status','created_at','id'))
       or (table_name='ad_campaigns' and column_name='image_url'))) as columns,
    (select jsonb_agg(jsonb_build_object('name',extname,'version',extversion,'schema',nspname))
      from pg_extension join pg_namespace on extnamespace=pg_namespace.oid where extname in ('pg_trgm','unaccent')) as extensions,
    (select jsonb_agg(indexname) from pg_indexes where schemaname='public' and indexname like 'scale_%') as existing_scale_indexes`)
  if (!db.connection.stream.encrypted || !db.connection.stream.authorized || r.read_only !== 'on') throw new Error('TLS/read-only verification failed')
  console.log(JSON.stringify({project:ref,client_tls_verified:true,...r}))
  await db.query('rollback')
} catch (e) { console.error('Catalog preflight failed:', e.code ?? (e.message === 'TLS/read-only verification failed' ? e.message : e.name)); process.exitCode = 1 }
finally { await db.end().catch(()=>{}) }
