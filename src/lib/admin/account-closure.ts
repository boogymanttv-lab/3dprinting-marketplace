import 'server-only'
import { billing } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'

type Admin = ReturnType<typeof createAdminClient>
type Binding = { customer:string|null; subscription:string }

async function readAll<T>(read:(from:number,to:number)=>PromiseLike<{data:T[]|null}>):Promise<T[]> {
  const rows:T[]=[]
  for(let offset=0;;offset+=100) {
    const {data}=await read(offset,offset+99)
    const page=data??[]
    rows.push(...page)
    if(page.length<100) return rows
  }
}

export async function stopAccountRenewals(db:Admin, subject:string):Promise<boolean> {
  const [owned,tracked,pending] = await Promise.all([
    readAll((from,to)=>db.from('shops').select('stripe_subscription_id,stripe_live_subscription_id,stripe_live_customer_id')
      .eq('owner_id',subject).order('id').range(from,to).throwOnError()),
    readAll((from,to)=>db.from('billing_subscriptions').select('customer,subscription')
      .eq('user_id',subject).is('ended_at',null).order('subscription').range(from,to).throwOnError()),
    readAll((from,to)=>db.from('billing_checkouts').select('id,customer,session_id').eq('user_id',subject)
      .eq('kind','subscription').eq('state','pending').order('id').range(from,to).throwOnError()),
  ])
  const bindings = new Map<string,Binding>()
  for (const shop of owned) {
    if (shop.stripe_live_subscription_id) bindings.set(shop.stripe_live_subscription_id,{
      subscription:shop.stripe_live_subscription_id,customer:shop.stripe_live_customer_id,
    })
  }
  for (const row of tracked) bindings.set(row.subscription,row)
  const legacy = owned.some(shop=>shop.stripe_subscription_id && !bindings.has(shop.stripe_subscription_id))
  if (!bindings.size && !pending.length) return !legacy

  const {stripe,live} = await billing()
  let complete = !legacy
  for (const row of pending) {
    if (!row.session_id || !row.customer) { complete=false; continue }
    try {
      const session=await stripe.checkout.sessions.retrieve(row.session_id)
      if (session.livemode!==live || session.mode!=='subscription' || session.customer!==row.customer ||
        session.metadata?.printingbg_ref!==row.id) { complete=false; continue }
      if (session.status==='open') {
        await stripe.checkout.sessions.expire(row.session_id,{}, {idempotencyKey:'account-closure-expire-'+row.id})
      } else if (session.status==='complete') {
        if(typeof session.subscription==='string') bindings.set(session.subscription,{subscription:session.subscription,customer:row.customer})
        else complete=false
      } else if (session.status!=='expired') complete=false
    } catch { complete=false }
  }
  for (const bound of bindings.values()) {
    try {
      const sub=await stripe.subscriptions.retrieve(bound.subscription)
      if (!bound.customer || sub.customer!==bound.customer || sub.livemode!==live) { complete=false; continue }
      if (sub.status==='canceled' || sub.status==='incomplete_expired') continue
      if (sub.pending_update) { complete=false; continue }
      let renewalStopped=sub.cancel_at_period_end
      if (sub.schedule) {
        const scheduleId=typeof sub.schedule==='string'?sub.schedule:sub.schedule.id
        const schedule=await stripe.subscriptionSchedules.retrieve(scheduleId)
        if (schedule.customer!==bound.customer || schedule.subscription!==sub.id || schedule.livemode!==live ||
          !['active','not_started'].includes(schedule.status)) { complete=false; continue }
        await stripe.subscriptionSchedules.release(schedule.id,{}, {idempotencyKey:'release-'+schedule.id})
        const refreshed=await stripe.subscriptions.retrieve(sub.id)
        if (refreshed.customer!==bound.customer || refreshed.livemode!==live || refreshed.schedule) { complete=false; continue }
        renewalStopped=refreshed.cancel_at_period_end || refreshed.status==='canceled'
      }
      if (!renewalStopped) {
        const updated=await stripe.subscriptions.update(sub.id,{cancel_at_period_end:true,proration_behavior:'none'},
          {idempotencyKey:'account-closure-stop-renewal-'+sub.id})
        if (!updated.cancel_at_period_end) complete=false
      }
    } catch { complete=false }
  }
  return complete
}

export async function removeUnlinkedStudioInputs(db:Admin, subject:string):Promise<boolean> {
  const projects = await readAll((from,to)=>db.from('studio_projects').select('id,path,ext').eq('owner_id',subject)
    .eq('mode','image').not('path','is',null).order('id').range(from,to).throwOnError())
  let complete=true
  for (const project of projects) {
    if (!['png','jpg','webp'].includes(project.ext) || project.path!==`studio/${subject}/${project.id}.${project.ext}`) continue
    const [operations,purchases,requests]=await Promise.all([
      db.from('studio_operations').select('id',{head:true,count:'exact'}).eq('project_id',project.id).throwOnError(),
      db.from('studio_purchases').select('id',{head:true,count:'exact'}).eq('project_id',project.id).throwOnError(),
      db.from('request_files').select('id',{head:true,count:'exact'}).or('studio_project_id.eq.'+project.id+',path.eq.'+project.path).throwOnError(),
    ])
    if (operations.count || purchases.count || requests.count) continue
    if ([operations.count,purchases.count,requests.count].some(count=>count===null)) { complete=false; continue }
    const result=await db.storage.from('request-files').remove([project.path])
    if (result.error) { complete=false; continue }
    await db.from('studio_projects').update({state:'draft',path:null,ext:null,bytes:0}).eq('id',project.id)
      .eq('owner_id',subject).eq('path',project.path).throwOnError()
  }
  return complete
}
