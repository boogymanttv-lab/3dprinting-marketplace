// Incremental service queue migration. Does not reapply 007-01 through 007-05.
import { Client } from 'pg'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
const [config, ca, backup, mode] = process.argv.slice(2)
const project='gyzjiwuaczfjrkztwjzm'
const check=v=>{if(!v)throw Error('preflight')}
check(config && ca && backup && ['--apply','--verify'].includes(mode))
const env=parseEnv(readFileSync(config,'utf8')), url=new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
check(env.PRINTINGBG_PRODUCTION_SUPABASE_REF===project && ['postgres:','postgresql:'].includes(url.protocol) &&
  /^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(url.hostname) && decodeURIComponent(url.username)==='postgres.'+project &&
  url.port==='5432' && url.pathname==='/postgres')
if(mode==='--apply'){
  const m=JSON.parse(readFileSync(join(backup,'database-manifest.json'),'utf8')), age=Date.now()-Date.parse(m.timeUTC)
  check(m.project===project && Number.isFinite(age) && age>=0 && age<4*3600_000)
  const h=createHash('sha256'); for await(const c of createReadStream(join(backup,'database.dump')))h.update(c)
  check(h.digest('hex')===m.sha256)
}
const db=new Client({host:url.hostname,port:5432,database:'postgres',user:decodeURIComponent(url.username),
  password:decodeURIComponent(url.password),ssl:{rejectUnauthorized:true,servername:url.hostname,ca:readFileSync(ca,'utf8')}})
let step='connect'
try{
  await db.connect()
  await db.query(mode==='--apply'?"begin; set local lock_timeout='3s'; set local statement_timeout='30s'":"begin read only")
  if(mode==='--apply'){
    step='prerequisites'
    const {rows:[r]}=await db.query("select to_regclass('public.service_notice_recipients') is not null ready, to_regprocedure('public.growth_service_claim(integer,timestamptz)') is null fresh, current_database()='postgres' correct")
    check(Object.values(r).every(Boolean))
    step='migration'
    const sql=readFileSync(new URL('../supabase/production/007-06-service-queue-worker.sql',import.meta.url),'utf8')
    check(/^begin;\r?$/m.test(sql) && /^commit;\r?$/m.test(sql))
    await db.query(sql.replace(/^begin;\r?$/m,'').replace(/^commit;\r?$/m,''))
  }
  step='catalogue'
  const {rows:[r]}=await db.query(`select
    not has_function_privilege('anon','public.growth_service_claim(integer,timestamptz)','execute') anon_denied,
    not has_function_privilege('authenticated','public.growth_service_claim(integer,timestamptz)','execute') user_denied,
    has_function_privilege('service_role','public.growth_service_claim(integer,timestamptz)','execute') worker_allowed`)
  check(Object.values(r).every(Boolean))
  if(mode==='--apply')await db.query("notify pgrst, 'reload schema'")
  await db.query(mode==='--apply'?'commit':'rollback')
  console.log(JSON.stringify({committed:mode==='--apply',checks:r}))
}catch{
  await db.query('rollback').catch(()=>{})
  console.error(JSON.stringify({error:'release stopped',step})); process.exitCode=1
}finally{await db.end().catch(()=>{})}
