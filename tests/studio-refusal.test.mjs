import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { safeErrorToken,providerFailure,failureCategory,failureFinance,failureCopy } from '../src/lib/studio/errors.ts'

test('only bounded codes are retained and ambiguous refusals stay generic',()=>{
  assert.equal(safeErrorToken('raw message with customer text'),null)
  assert.deepEqual(providerFailure({code:'provider_content_refused',type:'invalid_input',message:'private'}),{
    provider_error_code:'provider_content_refused',provider_error_type:'invalid_input'
  })
  assert.equal(failureCategory('provider_content_refused','invalid_input'),'content')
  assert.equal(failureCategory(null,'moderation_blocked'),'content')
  assert.equal(failureCategory('unrecognized'),'unknown')
  assert.equal(failureCategory('moderation_blocked_nsfw'),'inappropriate')
  assert.equal(failureCategory('prompt_too_long'),'prompt')
  assert.equal(failureCategory(null,'service_unavailable'),'service')
  assert.equal(failureCategory('viewer_failed'),'viewer')
  assert.equal(Object.keys(failureCopy).length,16)
})
test('financial messages require evidence',()=>{
  const base={credits:null,administrative:false,purchaseLookupOk:false}
  assert.deepEqual(failureFinance(base),['Финансовият статус подлежи на проверка.'])
  assert.deepEqual(failureFinance({...base,credits:0,administrative:true,purchaseLookupOk:true}),[
    'Не е използвана генерация.','Няма извършено плащане.'
  ])
  const purchase={state:'paid',paid_at:'2026-01-01',price_cents:149,refunded_cents:0,refund_status:null}
  assert.deepEqual(failureFinance({...base,purchaseLookupOk:true,purchase}),['Финансовият статус подлежи на проверка.'])
  assert.deepEqual(failureFinance({...base,purchaseLookupOk:true,purchase:{...purchase,refund_status:'succeeded',refunded_cents:149}}),['Платената сума е възстановена.'])
  assert.deepEqual(failureFinance({...base,purchaseLookupOk:true,purchase:{...purchase,refund_status:'pending'}}),['Възстановяването на сумата се обработва.'])
})
test('migration keeps unknown costs reserved and checks historical evidence',async()=>{
  const sql=await readFile(new URL('../supabase/production/017-01-studio-refusal-budget.sql',import.meta.url),'utf8')
  assert.match(sql,/p_credits=0 and p_actual=0/)
  assert.match(sql,/x\.consumed_credits=0 and x\.actual_cost_micros=0/)
  assert.match(sql,/Historical refusal evidence changed/)
  assert.match(sql,/Unexpected budget definition/)
  assert.doesNotMatch(sql,/update public\.studio_purchases/i)
})
