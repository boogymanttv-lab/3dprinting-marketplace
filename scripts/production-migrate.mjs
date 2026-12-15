// Apply a production SQL migration file using the same credential and TLS pattern
// as production-launch-readonly.mjs. Must be invoked through production-migrate.ps1.
//
// Usage: node production-migrate.mjs <sql-file> <config-file> [<ca-cert>]
//   sql-file   — absolute path to the .sql migration file
//   config-file — absolute path to the production .env credential file
//   ca-cert     — optional path to PEM root certificate (defaults to system trust store)

import { parseEnv } from 'node:util'
import { readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const project = 'gyzjiwuaczfjrkztwjzm'
const liveAccount = 'acct_1UmJusA0wL1SSeuB'
const sqlFile = process.argv[2]
const approvedFile = process.argv[3]
const approvedCa = process.argv[4]

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

assert(sqlFile && existsSync(sqlFile), 'SQL migration file not found')
assert(approvedFile && existsSync(approvedFile), 'Configuration file missing')

const env = parseEnv(readFileSync(approvedFile, 'utf8'))
assert(env.PRINTINGBG_PRODUCTION_SUPABASE_REF === project, 'Production project reference mismatch')

let url
try { url = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL) } catch { throw new Error('Invalid PostgreSQL connection') }
assert((url.protocol === 'postgresql:' || url.protocol === 'postgres:') && url.pathname === '/postgres',
  'Unexpected PostgreSQL scheme or database')
const direct = url.hostname === 'db.' + project + '.supabase.co'
const pool = /^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(url.hostname)
assert((direct || pool) && (!url.port || url.port === '5432') && url.password,
  'Use the exact Production Direct or Session Pooler endpoint')

const pgEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)))
Object.assign(pgEnv, {
  PGHOST: url.hostname,
  PGPORT: '5432',
  PGDATABASE: 'postgres',
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGSSLMODE: 'verify-full',
  PGSSLROOTCERT: approvedCa ?? 'system',
  PGCONNECT_TIMEOUT: '10',
})

// SET commands run before the migration file in the same psql session.
// current_setting() in the SQL reads these PostgreSQL GUC session parameters.
const setCmd = `SET "printingbg.supabase_project_ref" = '${project}'; SET "printingbg.live_account" = '${liveAccount}';`

const pgBin = process.env.PRINTINGBG_PG_BIN_DIR ? join(process.env.PRINTINGBG_PG_BIN_DIR, 'psql.exe') : 'psql'
const result = spawnSync(pgBin, ['-v', 'ON_ERROR_STOP=1', '-c', setCmd, '-f', sqlFile],
  { env: pgEnv, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 })

if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)

assert(result.status === 0, 'psql failed or is unavailable (details withheld)')
console.log('Migration applied successfully.')
