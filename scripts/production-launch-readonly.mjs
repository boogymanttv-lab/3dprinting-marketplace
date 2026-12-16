import { parseEnv } from 'node:util'
import { readFileSync, writeFileSync, createReadStream, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { collectArchiveEvidence, reconcileArchiveStorage } from './production-archive-evidence.mjs'

const project = 'gyzjiwuaczfjrkztwjzm'
const mode = process.argv[2]
const approvedFile = process.argv[3]
const backupDirectory = process.argv[4]
const approvedCa = process.argv[5]
const catalog = new URL('../supabase/production/preflight-readonly.sql', import.meta.url)
const require = createRequire(import.meta.url)

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function credentials() {
  assert(approvedFile && existsSync(approvedFile), 'Configuration file missing')
  const env = parseEnv(readFileSync(approvedFile, 'utf8'))
  assert(env.PRINTINGBG_PRODUCTION_SUPABASE_REF === project, 'Production project reference mismatch')
  return env
}

function database(env) {
  let url
  try { url = new URL(env.PRINTINGBG_PRODUCTION_DATABASE_URL) } catch { throw new Error('Invalid PostgreSQL connection') }
  const user = decodeURIComponent(url.username)
  assert((url.protocol === 'postgresql:' || url.protocol === 'postgres:') && url.pathname === '/postgres',
    'Unexpected PostgreSQL scheme or database')
  const direct = url.hostname === 'db.' + project + '.supabase.co'
  const pool = /^[a-z0-9-]+[.]pooler[.]supabase[.]com$/.test(url.hostname) && user.endsWith('.' + project)
  assert((direct || pool) && (!url.port || url.port === '5432') && url.password, 'Use the exact Production Direct or Session Pooler endpoint')
  // Only take checked fields. URL options such as sslmode, hostaddr or options never enter libpq or pg.
  return { host: url.hostname, port: 5432, database: 'postgres', user, password: decodeURIComponent(url.password) }
}

function libpq(db) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)))
  return { ...clean, PGHOST: db.host, PGPORT: String(db.port), PGDATABASE: db.database, PGUSER: db.user,
    PGPASSWORD: db.password, PGSSLMODE: 'verify-full', PGSSLROOTCERT: approvedCa || 'system',
    PGOPTIONS: '-c default_transaction_read_only=on', PGCONNECT_TIMEOUT: '10' }
}

const identitySql = `select current_database() as database, current_setting('server_version') as version,
  current_setting('transaction_read_only') as read_only,
  (select ssl from pg_stat_ssl where pid=pg_backend_pid()) as postgres_tls,
  to_regclass('public.shops') is not null as shops_present,
  to_regclass('public.billing_sandbox') is not null as sandbox_marker`

const countSql = `select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.shops) as shops,
  (select count(*) from public.listings) as listings,
  (select count(*) from public.orders) as orders,
  (select count(*) from public.order_items) as order_items,
  (select count(*) from public.messages) as messages,
  (select count(*) from public.credit_transactions) as credit_transactions,
  (select count(*) from storage.objects) as storage_objects,
  (select count(*) from storage.buckets) as storage_buckets,
  to_regclass('supabase_migrations.schema_migrations') is not null as database_migration_history`

const storageInventorySql = `select bucket_id as bucket, name, version, updated_at,
  metadata->>'size' as size, coalesce(metadata->>'eTag',metadata->>'etag') as etag
  from storage.objects order by bucket_id,name`

function postgresClient(db) {
  let Client
  try { ({ Client } = require('pg')) }
  catch {
    try { ({ Client } = require('../.stripe-sandbox/tools/node_modules/pg')) }
    catch { throw new Error('PostgreSQL pg client unavailable') }
  }
  return new Client({ ...db, ssl: { rejectUnauthorized: true, servername: db.host,
    ...(approvedCa ? { ca: readFileSync(approvedCa, 'utf8') } : {}) },
    options: '-c default_transaction_read_only=on', connectionTimeoutMillis: 10000, query_timeout: 30000 })
}

function pgTool(name, args, env) {
  const cmd = process.env.PRINTINGBG_PG_BIN_DIR ? join(process.env.PRINTINGBG_PG_BIN_DIR, name + '.exe') : name
  const result = spawnSync(cmd, args, { env, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
  assert(result.status === 0, name + ' failed or is unavailable (details withheld)')
  return result.stdout
}

async function databaseWork(env) {
  const db = database(env)
  const client = postgresClient(db)
  await client.connect()
  try {
    await client.query('begin transaction isolation level repeatable read read only')
    const { rows: [identity] } = await client.query(identitySql)
    assert(identity.read_only === 'on' && identity.shops_present && !identity.sandbox_marker, 'Database identity or read-only check failed')
    console.log(JSON.stringify({ project, tls: 'certificate and hostname checked', ...identity }))
    if (mode === 'database') {
      // The audited SQL file owns its own explicit READ ONLY transaction.
      await client.query('rollback')
      const result = await client.query(readFileSync(catalog, 'utf8'))
      console.log(JSON.stringify(result.filter(item => item.command === 'SELECT').map(item => item.rows), null, 2))
      return
    }

    assert(backupDirectory && existsSync(backupDirectory), 'Protected backup directory required')
    const archive = join(backupDirectory, 'database.dump')
    const manifest = join(backupDirectory, 'database-manifest.json')
    assert(!existsSync(archive) && !existsSync(manifest), 'Use a fresh protected subdirectory')
    const { rows: [snapshot] } = await client.query('select pg_export_snapshot() as id')
    const { rows: [counts] } = await client.query(countSql)
    const { rows: storageInventory } = await client.query(storageInventorySql)
    assert(storageInventory.length === Number(counts.storage_objects), 'Storage snapshot count mismatch')
    assert(/^[a-fA-F0-9-]+$/.test(snapshot.id), 'Snapshot identifier not recognized')
    const childEnv = libpq(db)
    const nativeVersion = pgTool('pg_dump', ['--version'], childEnv).trim()
    const archiveVersion = Number(nativeVersion.match(/([0-9]+)[.]/)?.[1])
    assert(archiveVersion >= Number(identity.version.match(/^([0-9]+)/)?.[1]), 'pg_dump major version must be at least the source version')
    pgTool('pg_dump', ['--format=custom', '--snapshot=' + snapshot.id, '--file=' + archive, '--no-password'], childEnv)
    await client.query('rollback')

    const toc = pgTool('pg_restore', ['--list', archive], childEnv)
    const required = ['auth users','public profiles','public shops','public listings','public orders',
      'public order_items','public messages','public credit_transactions','storage objects','storage buckets']
    if (counts.database_migration_history) required.push('supabase_migrations schema_migrations')
    const missing = required.filter(table => !new RegExp('TABLE DATA ' + table + ' ').test(toc))
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: new URL('..', import.meta.url), encoding: 'utf8', windowsHide: true,
    }).stdout?.trim()
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(archive)) hash.update(chunk)
    const report = { project, timeUTC: new Date().toISOString(), nativeVersion, counts, sha256: hash.digest('hex'),
      gitRevision: /^[a-f0-9]{40,64}$/.test(revision ?? '') ? revision : null,
      archiveEntries: toc.split(/\r?\n/).filter(line => /^\d+;/.test(line)).length,
      entries: { policies: / POLICY /.test(toc), functions: / FUNCTION /.test(toc), triggers: / TRIGGER /.test(toc) },
      missingTables: missing }
    writeFileSync(manifest, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    writeFileSync(join(backupDirectory, 'storage-snapshot.json'), JSON.stringify(storageInventory) + '\n', { flag: 'wx' })
    console.log(JSON.stringify(report, null, 2))
    assert(!missing.length && report.entries.policies && report.entries.functions && report.entries.triggers, 'Archive inventory incomplete')
  } finally { await client.end() }
}

function safeEndpoint(raw) {
  try {
    const url = new URL(raw)
    if (url.origin === 'https://www.3dprintingbg.com' && /^[/]api[/]stripe(?:[/][a-z-]+)*$/.test(url.pathname)) {
      return url.origin + url.pathname
    }
  } catch { /* Do not print arbitrary destination URLs. */ }
  return 'other destination'
}

async function stripeWork(env) {
  const key = env.PRINTINGBG_STRIPE_LIVE_READONLY_KEY
  assert(/^rk_live_[A-Za-z0-9]+$/.test(key ?? ''), 'Restricted Live Stripe key required')
  async function get(path, version) {
    const headers = { Authorization: 'Bearer ' + key, ...(version ? { 'Stripe-Version': version } : {}) }
    let response
    try { response = await fetch('https://api.stripe.com/' + path, { method:'GET', headers, redirect:'error', signal:AbortSignal.timeout(10000) }) }
    catch { return { status: 'unreachable', data: null } }
    return { status: response.status, data: response.ok ? await response.json() : null }
  }
  async function collect(path, query = {}) {
    const rows = []
    let startingAfter
    for (let page = 0; page < 20; page++) {
      const params = new URLSearchParams({ limit: '100', ...query, ...(startingAfter ? { starting_after: startingAfter } : {}) })
      const response = await get(path + '?' + params)
      if (!response.data) return { status: response.status, complete: false, rows }
      rows.push(...response.data.data)
      if (!response.data.has_more) return { status: response.status, complete: true, rows }
      startingAfter = rows.at(-1)?.id
      if (!startingAfter) break
    }
    return { status: 'page limit', complete: false, rows }
  }
  const [account, balance] = await Promise.all([get('v1/account'), get('v1/balance')])
  const a = account.data
  console.log(JSON.stringify({ accountStatus: account.status, balanceStatus: balance.status,
    accountId: a?.id, live: balance.data?.livemode, country: a?.country, currency: a?.default_currency,
    chargesEnabled: a?.charges_enabled, payoutsEnabled: a?.payouts_enabled,
    payoutSchedule: a?.settings?.payouts?.schedule?.interval, cards: a?.capabilities?.card_payments }))
  assert(/^acct_[A-Za-z0-9]+$/.test(a?.id ?? '') && a.id !== 'acct_1UhCsLPRwYpkvvAO' && balance.data?.livemode === true,
    'Live account and mode unconfirmed')
  if (env.PRINTINGBG_STRIPE_LIVE_ACCOUNT) assert(a.id === env.PRINTINGBG_STRIPE_LIVE_ACCOUNT, 'Live account mismatch')

  const [products, portals, hooks, destinations] = await Promise.all([
    collect('v1/products', { active:'true' }), collect('v1/billing_portal/configurations'),
    collect('v1/webhook_endpoints'), get('v2/core/event_destinations', '2026-11-18.endive'),
  ])
  for (const [plan, amount, names] of [['Build',499,['Build']],['Pro',990,['Pro','Build Pro']],['Business',2490,['Business']]]) {
    const found = products.rows.filter(p => p.livemode && names.some(name => p.name === '3DPrintingBG ' + name))
    const prices = await Promise.all(found.map(product => collect('v1/prices', { active:'true', product:product.id })))
    const valid = prices.flatMap(set => set.rows).filter(p => p.livemode && p.active && p.currency === 'eur' &&
      p.unit_amount === amount && p.billing_scheme === 'per_unit' && !p.transform_quantity &&
      p.recurring?.interval === 'month' && p.recurring.interval_count === 1 && p.recurring.usage_type === 'licensed')
    console.log(JSON.stringify({ plan, status:products.status, priceStatuses:prices.map(page => page.status), products:found.map(p=>p.id), priceIds:valid.map(p=>p.id),
      complete: products.complete && prices.every(page=>page.complete) }))
  }
  console.log(JSON.stringify({ portalStatus:portals.status, portalComplete:portals.complete,
    portal:portals.rows.map(p=>({ id:p.id, live:p.livemode, active:p.active, default:p.is_default,
      cancelEnabled:p.features?.subscription_cancel?.enabled, cancelMode:p.features?.subscription_cancel?.mode,
      updateEnabled:p.features?.subscription_update?.enabled })) }))
  console.log(JSON.stringify({ snapshotStatus:hooks.status, snapshotComplete:hooks.complete,
    snapshot:hooks.rows.map(h=>({ id:h.id, live:h.livemode, status:h.status, apiVersion:h.api_version,
      url:safeEndpoint(h.url), events:h.enabled_events })),
    destinationStatus:destinations.status, destinationComplete:!!destinations.data && !destinations.data.next_page_url,
    destinations:destinations.data?.data?.map(d=>({ id:d.id, live:d.livemode, status:d.status, eventPayload:d.event_payload,
      url:safeEndpoint(d.webhook_endpoint?.url), events:d.enabled_events })) }))
}

try {
  assert(['database','backup','stripe','evidence','reconcile-storage'].includes(mode), 'Unsupported PowerShell launcher mode')
  const env = credentials()
  if (mode === 'stripe') await stripeWork(env)
  else if (mode === 'evidence' || mode === 'reconcile-storage') {
    const client = postgresClient(database(env))
    await client.connect()
    try {
      const action = mode === 'evidence' ? collectArchiveEvidence : reconcileArchiveStorage
      await action(client, backupDirectory, project, storageInventorySql)
    }
    finally { await client.end() }
  }
  else await databaseWork(env)
} catch (error) {
  // Library exceptions can include connection details. Report only fixed local messages.
  const allowed = /^(Configuration file missing|Production project reference mismatch|Invalid PostgreSQL connection|Unexpected PostgreSQL scheme or database|Use the exact Production Direct or Session Pooler endpoint|PostgreSQL pg client unavailable|Database identity or read-only check failed|Protected backup directory required|Use a fresh protected subdirectory|Storage snapshot count mismatch|Snapshot identifier not recognized|pg_dump major version must be at least the source version|Archive inventory incomplete|Restricted Live Stripe key required|Live account and mode unconfirmed|Live account mismatch|pg_dump failed or is unavailable [(]details withheld[)]|pg_restore failed or is unavailable [(]details withheld[)]|Use the PowerShell launcher with database, backup or stripe)$/
  console.error(allowed.test(error?.message ?? '') ? error.message : 'Read-only verification failed. Sensitive connection details withheld.')
  process.exitCode = 1
}
