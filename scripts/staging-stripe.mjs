import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'

const aliases = {
  platform: ['/api/stripe/webhook','PRINTINGBG_SANDBOX_WEBHOOK_SECRET'],
  connect: ['/api/stripe/connect/webhook','PRINTINGBG_SANDBOX_CONNECT_WEBHOOK_SECRET'],
  thin: ['/api/stripe/connect/thin-webhook','PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET'],
}
const snapshots = [
  'account.updated','checkout.session.completed','checkout.session.expired','checkout.session.async_payment_failed',
  'checkout.session.async_payment_succeeded','payment_intent.payment_failed','invoice.paid','invoice.payment_failed',
  'customer.subscription.updated','customer.subscription.deleted','charge.refunded','charge.dispute.created',
  'charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated',
  'application_fee.created','application_fee.refunded','application_fee.refund.updated',
]
const thinAccounts = [
  'v2.core.account.updated','v2.core.account.closed','v2.core.account[defaults].updated',
  'v2.core.account[identity].updated','v2.core.account[requirements].updated',
  'v2.core.account[configuration.merchant].updated',
  'v2.core.account[configuration.merchant].capability_status_updated','v2.core.account_link.returned',
]
const snapshotVersions = new Set(['2026-07-29.dahlia','2026-11-18.endive'])

export function verifyRelayEvent(stripe, role, raw, header, secret) {
  if (!Object.hasOwn(aliases,role) || !secret) throw new Error('Unconfigured relay')
  const event = role === 'thin'
    ? stripe.parseEventNotification(raw,header,secret)
    : Stripe.webhooks.constructEvent(raw,header,secret)
  if (event.livemode !== false) throw new Error('Unexpected Live event')
  if (role === 'thin') {
    if (event.object !== 'v2.core.event' || !thinAccounts.includes(event.type)) throw new Error('Unexpected thin event')
  } else if (Boolean(event.account) !== (role === 'connect') || !snapshotVersions.has(event.api_version) ||
      !snapshots.includes(event.type)) throw new Error('Unexpected snapshot scope or version')
  return event.type
}

async function start() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const env = parseEnv(readFileSync(join(root,'.env.development.local'),'utf8').replace(/^\uFEFF/,''))
  const ref = 'hyhystfcjefqafteuhlo'
  const supabase = 'https://' + ref + '.supabase.co'
  const app = 'http://127.0.0.1:3300'
  if (env.NEXT_PUBLIC_SUPABASE_URL !== supabase || env.PRINTINGBG_SANDBOX_SUPABASE_REF !== ref ||
      env.NEXT_PUBLIC_APP_URL !== app || env.STRIPE_MODE !== 'sandbox' ||
      env.NEXT_PUBLIC_GA4_STREAM_VERIFIED !== 'false' || !/^sk_test_[A-Za-z0-9]+$/.test(env.PRINTINGBG_STRIPE_SANDBOX_KEY)) {
    throw new Error('Expected the verified Staging and Sandbox settings.')
  }
  const db = createClient(supabase,env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}})
  const { data:marker }=await db.from('billing_sandbox').select('platform,supabase_project_ref').single()
  if (marker?.supabase_project_ref !== ref || marker.platform !== env.PRINTINGBG_STRIPE_SANDBOX_ACCOUNT) {
    throw new Error('Staging marker mismatch.')
  }
  const stripe = new Stripe(env.PRINTINGBG_STRIPE_SANDBOX_KEY,{timeout:15000})
  if ((await stripe.accounts.retrieveCurrent()).id !== marker.platform || (await stripe.balance.retrieve()).livemode !== false) {
    throw new Error('Stripe Sandbox account mismatch.')
  }
  const names = Object.keys(aliases)
  const privateSecrets = Object.fromEntries(names.map(role=>[role,'whsec_'+randomBytes(32).toString('hex')]))
  const upstreamSecrets = {}
  const forwarded = createServer(async (req,res)=>{
    const role = req.url?.slice(1)
    if (req.method !== 'POST' || !Object.hasOwn(aliases,role)) return res.writeHead(404).end()
    try {
      req.setEncoding('utf8')
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (Buffer.byteLength(raw)>1048576) return res.writeHead(413).end()
      }
      const type = verifyRelayEvent(stripe,role,raw,req.headers['stripe-signature'],
        upstreamSecrets[role === 'thin' ? 'thin' : 'snapshot'])
      const result = await fetch(app+aliases[role][0],{
        method:'POST',body:raw,redirect:'error',signal:AbortSignal.timeout(20000),headers:{
          'Content-Type':'application/json','Stripe-Signature':Stripe.webhooks.generateTestHeaderString({
            payload:raw,secret:privateSecrets[role],
          }),
        },
      })
      await result.body?.cancel()
      console.log(role, type, result.status)
      return res.writeHead(result.status).end()
    } catch { return res.writeHead(400).end() }
  })
  const children = []
  const stop = () => {
    for (const child of children) child.kill()
    forwarded.closeAllConnections()
    forwarded.close()
  }
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  try {
    forwarded.listen(0,'127.0.0.1')
    await once(forwarded,'listening')
    const relay='http://127.0.0.1:'+forwarded.address().port
    const next = spawn(process.execPath,['node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','3300'],{
      cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,...env,
        NEXT_TELEMETRY_DISABLED:'1',NEXT_PUBLIC_TURNSTILE_SITE_KEY:'',RESEND_API_KEY:'',CRON_SECRET:'',
        ...Object.fromEntries(names.map(role=>[aliases[role][1],privateSecrets[role]])),
      },
    })
    children.push(next)
    next.stdout.resume()
    next.stderr.resume()
    const exited = [once(next,'exit')]
    const bundled = join(root,'.stripe-sandbox','tools','node_modules','@stripe','cli-win32-x64','bin','stripe.exe')
    const cli = process.platform==='win32'&&existsSync(bundled)?bundled:'stripe'
    function listen(name,args) {
      const child=spawn(cli,['listen','--skip-update',...args],{cwd:root,windowsHide:true,
        env:{...process.env,STRIPE_API_KEY:env.PRINTINGBG_STRIPE_SANDBOX_KEY,STRIPE_NO_AUTO_UPDATE:'1'}})
      children.push(child)
      exited.push(once(child,'exit'))
      return new Promise((ok,fail)=>{
        const timeout=setTimeout(()=>fail(new Error(name+' listener timed out')),15000)
        let buffer=''
        for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{
          buffer=(buffer+data).slice(-4096).replace(/\u001b\[[0-?]*[ -/]*[@-~]/g,'')
          const secret=buffer.match(/webhook signing secret is (whsec_[A-Za-z0-9]+)(?=\s|[.)])/i)?.[1]
          if(secret){upstreamSecrets[name]=secret;clearTimeout(timeout);ok()}
        })
        child.once('error',()=>{clearTimeout(timeout);fail(new Error(name+' listener unavailable'))})
        child.once('exit',()=>{clearTimeout(timeout);fail(new Error(name+' listener stopped'))})
      })
    }
    await Promise.race([
      Promise.all([
        listen('snapshot',['--events',snapshots.join(','),'--forward-to',relay+'/platform','--forward-connect-to',relay+'/connect']),
        listen('thin',['--events-from','all','--events',thinAccounts.join(','),'--forward-to',relay+'/thin']),
      ]),
      exited[0].then(()=>{throw new Error('Local app stopped during startup')}),
    ])
    console.log('Stripe CLI listeners ready. Local app: '+app)
    await Promise.race(exited)
  } finally { stop() }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  await start().catch(()=>{
    console.error('Staging app or Stripe CLI startup failed. Sensitive process output withheld.')
    process.exitCode=1
  })
}
