// D50: encrypted (EFS) local backup of Production before 005k-01 + integrity check. No secrets printed. Usage: node scripts/production-d50-backup.mjs <config> <ca> <pg-bin-dir> <out-dir>
import { parseEnv } from 'node:util'
import { readFileSync, mkdirSync, writeFileSync, createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
const [cfg, ca, bin, out] = process.argv.slice(2)
const project = 'gyzjiwuaczfjrkztwjzm'; const env = parseEnv(readFileSync(cfg, 'utf8')); if (env.PRINTINGBG_PRODUCTION_SUPABASE_REF !== project) throw new Error('ref')
const u = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL)
mkdirSync(out, { recursive: true }); spawnSync('cipher', ['/e', out.replace(/\//g, '\\')], { stdio: 'ignore' })
const file = out + '/database.dump'
const conn = { PGPASSWORD: decodeURIComponent(u.password), PGSSLMODE: 'verify-full', PGSSLROOTCERT: ca }
const r = spawnSync(bin + '/pg_dump.exe', ['-h', u.hostname, '-p', '5432', '-U', decodeURIComponent(u.username), '-d', 'postgres', '-Fc', '--no-owner', '-n', 'public', '-f', file], { env: { ...process.env, ...conn }, encoding: 'utf8' })
if (r.status !== 0) { console.log('dump failed', String(r.stderr).replace(/postgres[^\s]*@/g, '').slice(0, 300)); process.exit(1) }
const l = spawnSync(bin + '/pg_restore.exe', ['-l', file], { encoding: 'utf8' }); if (l.status !== 0) throw new Error('pg_restore -l failed')
const entries = l.stdout.split('\n').filter(x => /^\d+;/.test(x)).length
const sha = await new Promise((res, rej) => { const h = createHash('sha256'); createReadStream(file).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej) })
const { Client } = createRequire(import.meta.url)('pg')
const c = new Client({ host: u.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: { rejectUnauthorized: true, ca: readFileSync(ca, 'utf8'), servername: u.hostname } })
await c.connect()
const counts = (await c.query(`select (select count(*) from public.shops) shops,(select count(*) from public.listings) listings,(select count(*) from public.orders) orders,(select count(*) from public.profiles) profiles`)).rows[0]
await c.end()
const man = { project, timeUTC: new Date().toISOString(), entries, sha256: sha, counts, hasListingsData: /TABLE DATA public listings/.test(l.stdout), hasPlanTransition: /plan_transition_apply/.test(l.stdout) }
writeFileSync(out + '/database-manifest.json', JSON.stringify(man, null, 2)); console.log(JSON.stringify(man))
