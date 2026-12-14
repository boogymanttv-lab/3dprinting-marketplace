import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { parseEnv } from 'node:util'

const toUtc = value => value == null ? null : new Date(value).toISOString()
const sameObject = (first, last) => ['version','size','etag'].every(field =>
  String(first[field] ?? '') === String(last[field] ?? '')) && toUtc(first.updated_at) === toUtc(last.updated_at)
const objectKey = object => JSON.stringify([object.bucket, object.name])
const etagOf = etag => (etag ?? '').trim().replace(/^W\//, '').replace(/^"|"$/g, '').toLowerCase()

async function inReadOnly(client, action) {
  await client.query('begin transaction isolation level repeatable read read only')
  try { return await action() }
  finally { await client.query('rollback') }
}

function compareInventory(baseline, latest) {
  const before = new Map(baseline.map(object => [objectKey(object),object]))
  const after = new Map(latest.map(object => [objectKey(object),object]))
  return {
    changed:baseline.filter(object => after.has(objectKey(object)) && !sameObject(object,after.get(objectKey(object)))),
    removed:baseline.filter(object => !after.has(objectKey(object))),
    added:latest.filter(object => !before.has(objectKey(object))),
  }
}

export async function reconcileArchiveStorage(client, target, project, storageInventorySql) {
  const baseline = JSON.parse(await readFile(join(target,'storage-snapshot.json'),'utf8'))
  const manifest = JSON.parse(await readFile(join(target,'storage-manifest.json'),'utf8'))
  if (manifest.project !== project || baseline.length !== manifest.objects.length) throw new Error('Invalid Storage manifest')
  const latest = await inReadOnly(client, async () => (await client.query(storageInventorySql)).rows)
  const { changed, removed, added } = compareInventory(baseline,latest)
  let verified = 0
  for (const row of manifest.objects) {
    if (row.status !== 'downloaded' || !/^storage[/][a-f0-9]{64}$/.test(row.relativePath)) continue
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of createReadStream(join(target,row.relativePath))) {
      hash.update(chunk)
      size += chunk.length
    }
    if (hash.digest('hex') === row.sha256 && size === row.size) verified++
  }
  const totals = { project, checkedAt:new Date().toISOString(), snapshotObjects:baseline.length, latestObjects:latest.length,
    verified, changed:changed.length, removed:removed.length, added:added.length }
  await writeFile(join(target,'storage-verification.json'),JSON.stringify({
    ...totals, differences:{ changed, removed, added }
  },null,2) + '\n',{ flag:'wx' })
  console.log(JSON.stringify(totals))
  if (verified !== baseline.length || changed.length || removed.length || added.length) process.exitCode = 2
}

async function download(object, index, endpoint, headers, target) {
  const relativePath = 'storage/' + createHash('sha256').update(objectKey(object)).digest('hex')
  const record = { bucket:object.bucket, objectPath:object.name, relativePath, expectedSize:object.size,
    expectedETag:object.etag, version:object.version, updatedAt:object.updated_at }
  const segments = [object.bucket,...object.name.split('/')]
  if (segments.some(part => part === '.' || part === '..')) return { ...record, status:'unsafe_object_path' }
  const url = endpoint + '/storage/v1/object/authenticated/' + segments.map(encodeURIComponent).join('/')
  let response
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, { method:'GET', headers, redirect:'error', signal:AbortSignal.timeout(60000) })
      if (response.ok || response.status < 500 && response.status !== 429) break
      await response.body?.cancel()
    } catch { response = undefined }
  }
  if (!response?.ok || !response.body) {
    await response?.body?.cancel().catch(() => undefined)
    return { ...record, status:response?.status === 404 ? 'missing' : 'download_failed', httpStatus:response?.status }
  }
  const part = join(target, relativePath + '.partial-' + index)
  const sha256 = createHash('sha256')
  const md5 = createHash('md5')
  let size = 0
  const hashBytes = new Transform({ transform(chunk, _, done) {
    sha256.update(chunk)
    md5.update(chunk)
    size += chunk.length
    done(null,chunk)
  } })
  try {
    await pipeline(Readable.fromWeb(response.body), hashBytes, createWriteStream(part, { flags:'wx' }))
    const expected = etagOf(object.etag)
    const received = etagOf(response.headers.get('etag'))
    const contentMD5 = md5.digest('hex')
    const sha = sha256.digest('hex')
    const status = object.size !== null && Number(object.size) !== size ? 'size_mismatch'
      : expected && received && received !== expected ? 'etag_mismatch'
      : expected && /^[a-f0-9]{32}$/.test(expected) && contentMD5 !== expected ? 'etag_mismatch'
      : expected && !received && !/^[a-f0-9]{32}$/.test(expected) ? 'etag_unverified' : 'downloaded'
    await rename(part, join(target, relativePath))
    return { ...record, status, size, sha256:sha, receivedETag:received || null }
  } catch {
    return { ...record, status:'download_failed' }
  }
}

async function archiveMigrations(target) {
  await mkdir(join(target,'sql-migrations'))
  const files = []
  for (const [source,label] of [['supabase/migrations','baseline'],['supabase/production','prepared-production']]) {
    const directory = join(target,'sql-migrations',label)
    await mkdir(directory)
    const names = (await readdir(source, { withFileTypes:true }))
      .filter(entry => entry.isFile() && entry.name.endsWith('.sql')).map(entry => entry.name).sort()
    for (const name of names) {
      const file = join(directory,name)
      await copyFile(join(source,name),file)
      const content = await readFile(file)
      files.push({ path:'sql-migrations/' + label + '/' + name, size:content.length,
        sha256:createHash('sha256').update(content).digest('hex') })
    }
  }
  return files
}

export async function collectArchiveEvidence(client, target, project, storageInventorySql) {
  const manifest = JSON.parse(await readFile(join(target,'database-manifest.json'),'utf8'))
  const baseline = JSON.parse(await readFile(join(target,'storage-snapshot.json'),'utf8'))
  if (manifest.project !== project || manifest.missingTables.length ||
      baseline.length !== Number(manifest.counts.storage_objects)) throw new Error('Invalid database backup manifest')

  const env = parseEnv(await readFile('.env.local','utf8'))
  const endpoint = 'https://' + project + '.supabase.co'
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (env.NEXT_PUBLIC_SUPABASE_URL !== endpoint || !key) throw new Error('Production Storage key unavailable')
  const headers = { apikey:key }
  if (!key.startsWith('sb_secret_')) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url'))
    if (claims.ref !== project || claims.role !== 'service_role') throw new Error('Storage key project mismatch')
    headers.Authorization = 'Bearer ' + key
  }

  await mkdir(join(target,'storage'))
  const startedAt = new Date().toISOString()
  let cursor = 0
  const objects = []
  const worker = async () => {
    while (cursor < baseline.length) {
      const index = cursor++
      objects[index] = await download(baseline[index], index, endpoint, headers, target)
    }
  }
  await Promise.all(Array.from({ length:6 }, worker))

  let verifiedHashes = 0
  for (const object of objects) {
    if (object.status !== 'downloaded') continue
    const sha = createHash('sha256')
    for await (const chunk of createReadStream(join(target,object.relativePath))) sha.update(chunk)
    if (sha.digest('hex') === object.sha256) verifiedHashes++
    else object.status = 'sha256_mismatch'
  }

  const evidence = await inReadOnly(client, async () => {
    const { rows: latest } = await client.query(storageInventorySql)
    const { rows: buckets } = await client.query('select id,name,public,file_size_limit,allowed_mime_types from storage.buckets order by id')
    const { rows: policies } = await client.query("select tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname='storage' order by 1,2")
    const { rows: extensions } = await client.query('select extname,extversion,nspname as schema from pg_extension join pg_namespace on pg_namespace.oid=extnamespace order by extname')
    const { rows: cron } = await client.query("select jobid,jobname,schedule,active,md5(command) as command_fingerprint, command ~* '(net[.]http|http_post)' as outbound_http from cron.job order by jobid")
    const { rows: roles } = await client.query(`select rolname,rolsuper,rolcanlogin,rolbypassrls from pg_roles
      where rolname in ('anon','authenticated','service_role','authenticator','postgres','supabase_admin',
                        'supabase_auth_admin','supabase_storage_admin') order by rolname`)
    const { rows: [auth] } = await client.query(`select
      (select count(*) from auth.users) as users,
      (select count(*) from auth.identities) as identities,
      (select count(*) from auth.users where email_confirmed_at is not null) as confirmed_email_users`)
    const { rows: [security] } = await client.query(`select
      p.prosecdef as security_definer, p.proconfig as settings,
      has_function_privilege('anon',p.oid,'execute') as anon_execute,
      has_function_privilege('authenticated',p.oid,'execute') as authenticated_execute,
      pg_get_functiondef(p.oid) ~* 'v_request[.]buyer_id[[:space:]]*<>[[:space:]]*auth[.]uid' as nullable_owner_comparison,
      pg_get_functiondef(p.oid) ~* 'auth[.]uid[(][)][[:space:]]+is[[:space:]]+null' as explicit_null_gate,
      pg_get_functiondef(p.oid) ~* 'update[[:space:]]+public[.]requests' as writes_requests,
      pg_get_functiondef(p.oid) ~* 'insert[[:space:]]+into[[:space:]]+public[.]listings' as creates_listing
      from pg_proc p where p.oid='public.accept_request_offer(uuid)'::regprocedure`)
    return { latest, buckets, policies, extensions, cron, roles, auth, security }
  })

  const { changed, removed, added } = compareInventory(baseline,evidence.latest)
  const summary = { project, startedAt, finishedAt:new Date().toISOString(), snapshotObjects:baseline.length,
    afterObjects:evidence.latest.length, verifiedHashes, downloadedBytes:objects.reduce((total,row) => total + (row.size ?? 0),0),
    statuses:objects.reduce((counts,row)=>({ ...counts,[row.status]:(counts[row.status] ?? 0) + 1 }),{}),
    changed:changed.length, removed:removed.length, added:added.length }
  await writeFile(join(target,'storage-manifest.json'), JSON.stringify({ ...summary, objects, changed, removed, added },null,2) + '\n', { flag:'wx' })

  const migrations = await archiveMigrations(target)
  delete evidence.latest
  const envNames = new Set([...Object.keys(env)])
  for (const name of ['RESEND_API_KEY','CRON_SECRET','STRIPE_MODE','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET',
    'PRINTINGBG_LEGACY_STRIPE_ACCOUNT','PRINTINGBG_STRIPE_LIVE_ACCOUNT','PRINTINGBG_STRIPE_LIVE_KEY',
    'PRINTINGBG_LIVE_PRO_PRICE','PRINTINGBG_LIVE_BUSINESS_PRICE','PRINTINGBG_LIVE_PORTAL',
    'PRINTINGBG_LIVE_WEBHOOK_SECRET','PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET','PRINTINGBG_LIVE_THIN_WEBHOOK_SECRET',
    'PRINTINGBG_LIVE_PILOT_SHOPS','PRINTINGBG_ENABLE_LIVE_CONNECT','PRINTINGBG_ENABLE_LIVE_CARD',
    'PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS','PRINTINGBG_ENABLE_LIVE_CREDITS','PRINTINGBG_ENABLE_PAID_EMAIL']) envNames.add(name)
  await writeFile(join(target,'configuration-inventory.json'), JSON.stringify({
    project, capturedAt:new Date().toISOString(), gitRevision:manifest.gitRevision,
    databaseMigrationHistory:manifest.counts.database_migration_history, ...evidence, migrations,
    documentedEnvironmentNames:[...envNames].sort(),
    dashboardConfirmation:['Vercel deployed variable names and scopes','Auth providers/redirects/templates/OTP',
      'SMTP and Resend sender/domain settings','Cron command configuration with secrets omitted',
      'Stripe latest settings and signing secret references']
  },null,2) + '\n', { flag:'wx' })
  console.log(JSON.stringify({ storage:summary, migrationFiles:migrations.length,
    buckets:evidence.buckets.length, storagePolicies:evidence.policies.length, security:evidence.security,
    extensions:evidence.extensions, cronJobs:evidence.cron.length },null,2))
  if (verifiedHashes !== baseline.length || changed.length || removed.length || added.length) process.exitCode = 2
}
