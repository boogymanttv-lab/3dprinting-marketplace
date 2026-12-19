import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'

function load(file, dependencies = {}) {
  const source = readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  runInNewContext(js, { exports, Intl, Date, require:name => {
    assert.ok(name in dependencies, 'Unexpected import ' + name)
    return dependencies[name]
  } })
  return exports
}
const catalog = load('lib/plans/catalog')
const f = load('lib/billing/financial-center', { '../plans/catalog':catalog })
const finance = load('lib/studio/finance', {
  '@/lib/billing/policy':{ objectId:value => typeof value === 'string' ? value : value?.id },
  './providers':{},
})
const row = (patch = {}) => ({ key:'pi_a', aliases:['ch_a'], kind:'studio', at:'2026-12-19T10:00:00Z',
  customer:'Test', service:'Standard', gross:149, refund:0, stripeFee:20, actualCost:90, reserved:100,
  credits:30, gmv:null, status:'paid', reconcile:false, stripeRef:'pi_a', ...patch })

test('Sofia calendar windows include DST and validate custom dates', () => {
  assert.equal(f.sofiaMidnight('2026-03-30') - f.sofiaMidnight('2026-03-29'), 23*3600000)
  assert.equal(f.sofiaMidnight('2026-10-26') - f.sofiaMidnight('2026-10-25'), 25*3600000)
  assert.throws(() => f.periodRange('custom', new Date(), '2026-02-31', '2026-03-02'))
  assert.throws(() => f.periodRange('custom', new Date(), '2026-12-20', '2026-12-19'))
})
test('duplicate payment aliases contribute once and refunds reduce net', () => {
  const range = f.periodRange('today', new Date('2026-12-19T12:00:00Z'))
  const s = f.summarize([row({refund:40}), row({key:'ch_a',aliases:[]})], range)
  assert.equal(s.rows.length, 1)
  assert.equal(s.gross, 149); assert.equal(s.afterRefunds,109); assert.equal(s.net,-1)
})
test('unknown fees and cost never become zero and reservations are not expenses', () => {
  const range = f.periodRange('today', new Date('2026-12-19T12:00:00Z'))
  const s = f.summarize([row({stripeFee:null,actualCost:null})], range,
    [{at:'2026-12-19T11:00:00Z',actualCost:30,reserved:80}])
  assert.equal(s.net,null); assert.equal(s.costs,30); assert.equal(s.reserved,180)
  assert.equal(s.gross,149); assert.equal(s.costMissing,1)
})
test('marketplace counts only commission as revenue and keeps GMV separate', () => {
  const range = f.periodRange('today', new Date('2026-12-19T12:00:00Z'))
  const s = f.summarize([row({kind:'marketplace',gross:250,gmv:2500,refund:50,stripeFee:null,actualCost:0,reserved:null})], range)
  assert.equal(s.gross,250); assert.equal(s.gmv,2500); assert.equal(s.afterRefunds,200)
})
test('allocated cost uses terminal Meshy usage and the operation rate; settled reserves are released', () => {
  const task = { status:'SUCCEEDED', consumed_credits:30 }
  assert.equal(finance.studioUsage(task,18685).actual_cost_micros,560550)
  assert.equal(finance.studioUsage(task,30000).actual_cost_micros,900000)
  assert.equal(finance.studioUsage(task,null).actual_cost_micros,undefined)
  assert.equal(finance.studioUsage({...task,consumed_credits:null},18685).consumed_credits,undefined)
  assert.equal(finance.studioUsage({status:'FAILED',consumed_credits:0},null).actual_cost_micros,0)
  assert.equal(f.studioOpenReserve('succeeded',null,90),90)
  assert.equal(f.studioOpenReserve('succeeded',560550,90),0)
  assert.equal(f.studioOpenReserve('failed',0,90),0)
  const range = f.periodRange('today', new Date('2026-12-19T12:00:00Z'))
  const result = f.summarize([row({ actualCost:56.055,reserved:0 })],range,
    [{ at:'2026-12-19T11:00:00Z', actualCost:90, reserved:0, administrative:true }])
  assert.equal(result.gross,149)
  assert.equal(result.reserved,0)
  assert.ok(Math.abs(result.net - (149-20-56.055-90)) < 1e-8)
})
test('Stripe fee comes from the matching balance transaction, including delayed and zero fees', async () => {
  const charge = { id:'ch_a', amount:149, balance_transaction:'txn_a' }
  const tx = { id:'txn_a', source:'ch_a', amount:149, currency:'eur', fee:27, net:122, fee_details:[] }
  const stripe = { balanceTransactions:{ retrieve:async id => { assert.equal(id,'txn_a'); return tx } } }
  assert.equal((await finance.studioChargeFee(stripe,charge)).stripe_fee_cents,27)
  assert.equal((await finance.studioChargeFee(stripe,{...charge,balance_transaction:{...tx,fee:0,net:149}})).stripe_fee_cents,0)
  assert.equal(await finance.studioChargeFee(stripe,{...charge,balance_transaction:null}),null)
  assert.equal(await finance.studioChargeFee(stripe,{...charge,balance_transaction:{...tx,source:'ch_other'}}),null)
})
test('MRR uses paid coverage and catalog prices, not prorated invoice amounts', () => {
  const c = [{ref:'a',created:100,until:300,plan:'build'},{ref:'a',created:150,until:300,plan:'pro'},
    {ref:'b',created:100,until:180,plan:'business'}]
  assert.equal(f.recurringAt(c,200000).mrr,990)
  assert.equal(f.recurringAt(c,200000).count,1)
})

test('admin page renders responsive sections and rejects non-admin access', async () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server')
  const source = readFileSync(new URL('../src/app/admin/billing/page.tsx', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions:{ module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022 } }).outputText
  let allowed = true
  const deps = {
    'next/navigation':{ redirect:() => { throw Error('redirect') } },
    'next/link':{ default:({children,href,...props}) => React.createElement('a',{href,...props},children) },
    '@/lib/admin-auth':{ getCurrentUserAndRole:async () => ({user:allowed ? {} : null,role:allowed ? 'super_admin' : 'user'}), hasMinRole:() => allowed },
    '@/lib/supabase/admin':{ createAdminClient:() => ({}) },
    '@/lib/billing/financial-center-data':{ financialCenterData:async () => ({rows:[row({at:new Date().toISOString(),stripeFee:null,actualCost:null})],expenses:[],coverage:[],docs:[],pending:[]}) },
    '@/lib/billing/financial-center-reconcile':{ reconcileCenter:async () => { throw Error('Unexpected Stripe call') } },
    '@/lib/billing/financial-center':f,
    '@/components/dashboard/PageHeader':{ DashboardHeader:({title}) => React.createElement('h1',null,title) },
    './RefreshFinancialData':{ default:() => React.createElement('button',null,'Обнови данните') },
  }
  const exports = {}
  runInNewContext(js, { exports, Date, URLSearchParams, console, require:name => {
    if (name in deps) return deps[name]
    return require(name)
  } })
  const html = renderToStaticMarkup(await exports.default({searchParams:Promise.resolve({})}))
  assert.match(html,/Финансов център/); assert.match(html,/Marketplace комисиони/)
  assert.match(html,/Очаква сверяване/); assert.match(html,/sm:grid-cols-2/)
  allowed = false
  await assert.rejects(() => exports.default({searchParams:Promise.resolve({})}), /redirect/)
})
