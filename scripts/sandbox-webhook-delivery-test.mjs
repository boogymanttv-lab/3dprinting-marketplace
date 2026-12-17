// 005J D37: DIRECT Stripe -> app webhook delivery test against the Stripe SANDBOX (test mode) using the official free Stripe CLI.
// Prerequisite (the owner must approve the download of the official CLI): `stripe` in PATH. NOT run yet: the CLI is not installed.
//   PowerShell (Sandbox build already built, nothing else on :3300):
//     $env:STRIPE_API_KEY = <the Sandbox sk_test_ key from .env.development.local>   # environment only, never on a command line
//     node scripts/sandbox-webhook-delivery-test.mjs            # runs the 3 rounds: platform, connect, thin
// Why 3 rounds: the CLI signs everything with ONE secret, but the app (deliberately) refuses identical platform/connect/thin secrets. Each round starts the
// app with the CLI secret as exactly ONE of the three secrets (the others random) and forwards only that endpoint's events.
// Proves: Stripe itself signs and delivers -> real signature check -> 2xx; a tampered body -> 400. Test mode only; refuses a live key. Nothing is printed that is secret.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
const R = new URL('../', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')
const key = process.env.STRIPE_API_KEY ?? ''
if (!/^sk_test_/.test(key)) { console.error('Set STRIPE_API_KEY to the Sandbox sk_test_ key (test mode only).'); process.exit(2) }
if (spawnSync('stripe', ['--version'], { shell: true }).status !== 0) { console.error('Stripe CLI not found: install the official CLI first (needs approval). Nothing was done.'); process.exit(3) }
const require = createRequire(R)
require('@next/env').loadEnvConfig(R, true)
if (process.env.STRIPE_MODE !== 'sandbox') { console.error('Refusing: not the Sandbox env'); process.exit(2) }
const secret = spawnSync('stripe', ['listen', '--print-secret'], { shell: true, env: process.env, encoding: 'utf8' }).stdout.trim()
if (!/^whsec_/.test(secret)) { console.error('Could not obtain the CLI signing secret'); process.exit(4) }
const rnd = () => 'whsec_' + randomBytes(24).toString('hex'), app = 'http://127.0.0.1:3300'
const ROUNDS = {
  platform: { env: 'PRINTINGBG_SANDBOX_WEBHOOK_SECRET', flags: ['--forward-to', app + '/api/stripe/webhook'], triggers: [['trigger', 'checkout.session.completed'], ['trigger', 'customer.subscription.updated']], path: '/api/stripe/webhook' },
  connect: { env: 'PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET', flags: ['--forward-connect-to', app + '/api/stripe/connect/webhook'], triggers: [['trigger', 'charge.succeeded', '--stripe-account', process.env.PRINTINGBG_STRIPE_SANDBOX_CONNECTED ?? '']], path: '/api/stripe/connect/webhook' },
  thin: { env: 'PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET', flags: ['--forward-thin-to', app + '/api/stripe/connect/thin-webhook', '--thin-events', 'v2.core.account*'], triggers: [], path: '/api/stripe/connect/thin-webhook' },
}
const next = require.resolve('next/dist/bin/next'); let failed = 0
for (const [name, r] of Object.entries(ROUNDS)) {
  const env = { ...process.env, NODE_ENV: 'production', PRINTINGBG_SANDBOX_WEBHOOK_SECRET: rnd(), PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET: rnd(), PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET: rnd(), [r.env]: secret }
  const server = spawn(process.execPath, [next, 'start', '-p', '3300', '-H', '127.0.0.1'], { cwd: R, env, stdio: 'ignore' })
  await new Promise(res => setTimeout(res, 9000))
  const listen = spawn('stripe', ['listen', ...r.flags], { shell: true, env: process.env }); const seen = []
  listen.stdout.on('data', d => { for (const l of String(d).split('\n')) if (/\[\d{3}\]/.test(l)) { seen.push(l.trim()); console.log(name, l.trim()) } })
  await new Promise(res => setTimeout(res, 6000))
  for (const t of r.triggers.filter(t => !t.includes(''))) spawnSync('stripe', t, { shell: true, env: process.env })
  if (name === 'thin') console.log('thin: trigger a v2 account event from the Sandbox dashboard/API (e.g. update a connected test account) while this round waits 20 s')
  await new Promise(res => setTimeout(res, name === 'thin' ? 20000 : 8000)); listen.kill()
  const codes = seen.map(l => (l.match(/\[(\d{3})\]/) ?? [])[1]).filter(Boolean)
  const bad = await fetch(app + r.path, { method: 'POST', headers: { 'stripe-signature': 't=1,v1=00', 'content-type': 'application/json' }, body: '{"id":"evt_x"}' })
  const pass = codes.length > 0 && codes.every(c => c.startsWith('2')) && bad.status === 400
  if (!pass) failed++
  console.log(pass ? 'PASS' : 'FAIL', name, 'deliveries', codes.length, 'non-2xx', codes.filter(c => !c.startsWith('2')).length, '| tampered ->', bad.status)
  server.kill()
}
process.exit(failed ? 1 : 0)
