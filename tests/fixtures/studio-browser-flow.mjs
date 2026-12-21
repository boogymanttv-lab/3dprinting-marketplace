// Local browser fixture: real Studio handlers and Storage, synthetic auth/DB, no Meshy calls.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'
import ts from 'typescript'
import { createClient } from '@supabase/supabase-js'
import { validateStudioImage } from '../../src/lib/studio/image-validation.ts'
import { verifyHostedSandbox, sandboxDatabase } from '../../src/lib/billing/sandbox-db.ts'

if (process.env.STUDIO_TEST_STORAGE !== '1') throw Error('Explicit storage test opt-in required')
process.loadEnvFile('.env.development.local')
if (!sandboxDatabase(process.env)?.ref || !await verifyHostedSandbox(process.env)) throw Error('Verified hosted Sandbox required')
const require = createRequire(import.meta.url)
const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
}).storage
const owner = '00000000-0000-4000-8000-000000000000'
const projects = new Map(), operations = new Map(), paths = []
let providerCalls = 0
const env = { ...process.env, MESHY_API_KEY: 'fixture', MESHY_STUDIO_GENERATION_ENABLED: 'true', STUDIO_PROVIDER_TERMS_CONFIRMED: 'true' }
function compile(path, modules) {
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(source, {
    module: mod, exports: mod.exports, require: name => name in modules ? modules[name] : require(name),
    process: { env }, fetch, Request, Response, URL, Buffer, Date, Number, Error, Promise,
    Uint8Array, TextDecoder, TextEncoder, AbortSignal, setTimeout, clearTimeout, console,
  })
  return mod.exports
}
const admin = {
  storage,
  async rpc(name, args) {
    if (name === 'studio_allocate') {
      const id = randomUUID(), path = 'studio/' + owner + '/' + id + '.' + args.p_ext
      paths.push(path)
      projects.set(id, { id, owner_id: owner, mode: args.p_mode, description: args.p_description,
        path, ext: args.p_ext, bytes: args.p_bytes, state: 'pending', moderation: 'approved', archived_at: null })
      return { data: { id, path } }
    }
    if (name === 'admin_privilege_active') return { data: [{ id: 'fixture-grant', config: { tiers: ['premium'], count: null } }] }
    if (name === 'studio_privilege_reserve') {
      const p = projects.get(args.p_project)
      if (!p || p.owner_id !== args.p_owner || p.state !== 'ready' || args.p_tier !== 'premium') return { error: true }
      if (!operations.has(args.p_key)) operations.set(args.p_key, {
        id: randomUUID(), project: args.p_project, owner_id: owner, administrative: true, state: 'reserved',
        generation_options: { model: 'meshy-7.5', texture: true, resolution: 'standard', formats: ['glb'] },
      })
      return { data: { id: operations.get(args.p_key).id } }
    }
    if (name === 'studio_privilege_claim') {
      const op = [...operations.values()].find(x => x.id === args.p_id)
      if (!op || op.state !== 'reserved' || args.p_owner !== owner) return { data: false }
      op.state = 'running'; return { data: true }
    }
    throw Error('Unexpected RPC')
  },
  from(table) {
    const filters = []; let patch
    const result = () => {
      const rows = table === 'studio_projects' ? [...projects.values()] : table === 'studio_operations' ? [...operations.values()] : []
      const row = rows.find(x => filters.every(([k, v]) => x[k] === v))
      if (!row) return { data: null, error: null }
      if (patch) Object.assign(row, patch)
      return { data: { ...row }, error: null }
    }
    return {
      select() { return this }, eq(k, v) { filters.push([k, v]); return this },
      is(k, v) { filters.push([k, v]); return this }, update(p) { patch = p; return this },
      async maybeSingle() { return result() }, then(a, b) { return Promise.resolve(result()).then(a, b) },
    }
  },
}
const baseModules = { 'server-only': {}, '@/lib/supabase/admin': { createAdminClient: () => admin },
  '@/lib/supabase/server': {}, '@/lib/manufacturing/spec': {} }
const spec = compile('src/lib/manufacturing/spec.ts', {})
baseModules['@/lib/manufacturing/spec'] = spec
const server = compile('src/lib/studio/server.ts', baseModules)
server.studioContext = async () => ({ user: { id: owner }, admin, isSuperAdmin: false })
const imageStorage = compile('src/lib/studio/image-storage.ts', {
  ...baseModules, './image-validation': { STUDIO_IMAGE_LIMIT: 20 * 1024 * 1024, validateStudioImage },
})
const options = compile('src/lib/studio/meshy-options.ts', {})
const provider = {
  class: null, ProviderRejected: class extends Error {},
  meshy: { async create(input, authorization, opts) {
    if (input.kind !== 'image' || !/^data:image\/(png|jpeg);base64,/.test(input.imageDataUri) ||
      !authorization.adminAndReserved || !options.parseMeshyOptions(opts)) throw Error('Invalid provider input')
    providerCalls++
    return { id: 'fixture-task', status: 'PENDING', progress: 0 }
  } },
}
const generation = compile('src/lib/studio/generation.ts', {
  ...baseModules, './providers': provider, './meshy-options': options, './finance': {}, './image-storage': imageStorage,
})
const modules = {
  ...baseModules, '@/lib/studio/server': server, '@/lib/studio/image-validation': { validateStudioImage },
  '@/lib/studio/image-storage': imageStorage, './image-storage': imageStorage,
  './server': server, './generation': generation, './providers': provider, './meshy-options': options,
  './purchase': { FORMATS: options.MESHY_FORMATS, TIERS: ['standard', 'premium', 'ultra'] },
}
const projectRoute = compile('src/app/api/studio/projects/route.ts', modules)
const finalize = compile('src/app/api/studio/projects/[id]/route.ts', modules)
const generate = compile('src/lib/studio/admin-generation.ts', modules)
const http = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:3123')
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const request = new Request(url, { method: req.method, headers: req.headers,
      ...(['GET', 'HEAD'].includes(req.method) ? {} : { body }) })
    let response
    if (url.pathname === '/api/studio/generations' && req.method === 'GET') {
      response = Response.json({ canGenerateDirect: true, privilege: { remaining: null, expires: null, tiers: ['premium'] },
        tiers: [{ id: 'premium', label: 'Premium', price: 149, resolution: '2k', texture: true, textureResolution: '2k', pbr: true }],
        purchases: [], generations: [] })
    } else if (/^\/api\/studio\/generations\/[a-f0-9-]+$/.test(url.pathname)) {
      const op = [...operations.values()].find(x => x.id === url.pathname.split('/').at(-1))
      response = op ? Response.json({ generation: { id: op.id, project: op.project, state: 'running',
        status: 'PENDING', progress: 0, stage: 'queued', files: [], sizes: {}, recoverable: false } }) : new Response(null, { status: 404 })
    } else if (url.pathname === '/api/studio/projects' && req.method === 'GET') {
      response = Response.json({ projects: [...projects.values()] })
    } else if (url.pathname === '/api/studio/projects') response = await projectRoute[req.method](request)
    else if (/^\/api\/studio\/projects\/[a-f0-9-]+$/.test(url.pathname))
      response = await finalize.POST(request, { params: Promise.resolve({ id: url.pathname.split('/').at(-1) }) })
    else if (url.pathname === '/api/studio/admin-generate') response = await generate.adminGenerate(request)
    else if (url.pathname === '/test/stats') response = Response.json({ providerCalls, operations: operations.size,
      ready: [...projects.values()].filter(p => p.state === 'ready').length })
    else if (url.pathname === '/test/cleanup') {
      const results = await Promise.all(paths.map(path => storage.from('request-files').remove([path])))
      response = Response.json({ ok: results.every(r => !r.error) })
    } else if (url.pathname.startsWith('/image/')) {
      const size = url.pathname.endsWith('large') ? 1600 : 64
      const { default: sharp } = await import('sharp')
      const { randomBytes } = await import('node:crypto')
      const format = url.pathname.endsWith('jpeg') ? 'jpeg' : url.pathname.endsWith('webp') ? 'webp' : 'png'
      const image = await sharp(randomBytes(size * size * 3), { raw: { width: size, height: size, channels: 3 } })
        .toFormat(format, format === 'png' ? { compressionLevel: 0 } : {}).toBuffer()
      response = new Response(image, { headers: { 'content-type': 'image/' + format } })
    } else response = new Response(null, { status: 404 })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch { res.writeHead(500); res.end('Fixture failed') }
})
http.listen(3123, '127.0.0.1', () => console.log('Local Studio flow fixture ready'))
