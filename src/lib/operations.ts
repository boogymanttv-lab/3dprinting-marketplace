import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { expectedTasks } from '@/lib/billing/health'

export const taskLabels: Record<string, string> = {
  reconcile: 'Сверяване на абонаменти', limits: 'Абонаментни лимити', notify: 'Абонаментни известия',
  'email-queue': 'Служебна поща', 'paid-email': 'Поръчкови имейли', 'legal-mail': 'Правна поща',
  ads: 'Рекламни кампании', manufacturing: 'Производствени заявки и оферти',
  'order-complaints': 'Рекламации', 'seller-verification': 'Проверка на производители',
}
export async function operationsSnapshot(db: SupabaseClient, now = new Date()) {
  const cutoff = new Date(now.getTime() - 48*3600_000).toISOString()
  const day = new Date(now); day.setUTCHours(0,0,0,0)
  const month = new Date(day); month.setUTCDate(1)
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    try { const r = await q; return r.error ? null : r.count } catch { return null }
  }
  const [orders, requests, offers, complaints, runs, audit, resources, budget, daily, monthly, health] = await Promise.all([
    count(db.from('orders').select('id', { count: 'exact', head: true }).in('status', ['new','accepted','processing']).lt('updated_at', cutoff)),
    count(db.from('requests').select('id', { count: 'exact', head: true }).eq('status','open').lt('deadline', now.toISOString().slice(0,10))),
    count(db.from('request_offers').select('id', { count: 'exact', head: true }).eq('status','pending').lt('created_at', cutoff)),
    count(db.from('order_complaints').select('id', { count: 'exact', head: true }).eq('status','escalated')),
    db.from('billing_cron_runs').select('task,last_success_at,consecutive_failures,runs'),
    db.from('audit_log').select('at,action,entity_type,outcome').order('at',{ascending:false}).limit(15),
    db.rpc('scale_resource_summary'),
    db.from('email_budget_settings').select('daily_limit,monthly_limit').eq('singleton',true).maybeSingle(),
    db.rpc('email_budget_used',{p_since:day.toISOString(),p_now:now.toISOString()}),
    db.rpc('email_budget_used',{p_since:month.toISOString(),p_now:now.toISOString()}),
    db.rpc('billing_health_summary'),
  ])
  return {
    attention: [
      { label: 'Поръчки без промяна над 48 ч.', count: orders, href: '/admin/orders' },
      { label: 'Заявки с изтекъл срок', count: requests, href: '/admin/requests' },
      { label: 'Оферти без отговор над 48 ч.', count: offers, href: '/admin/requests' },
      { label: 'Ескалирани рекламации', count: complaints, href: '/admin/order-complaints' },
    ],
    tasks: Object.entries(expectedTasks(process.env)).map(([task, seconds]) => {
      const row = runs.error ? null : runs.data?.find(r => r.task === task)
      const age = row?.last_success_at ? (now.getTime()-Date.parse(row.last_success_at))/1000 : null
      return { task, label: taskLabels[task] ?? task, seconds, last: row?.last_success_at ?? null,
        failures: row?.consecutive_failures ?? null, late: age === null || age > seconds*3 }
    }),
    audit: audit.error ? null : audit.data,
    resources: resources.error ? null : resources.data as { database_bytes: number; buckets: {bucket:string;files:number;bytes:number|null;unknown_size:number}[]; public_unlinked_candidates:number } | null,
    budget: budget.error || daily.error || monthly.error || !budget.data ? null : {
      daily: daily.data as number, monthly: monthly.data as number, dailyLimit: budget.data.daily_limit as number, monthlyLimit: budget.data.monthly_limit as number,
    },
    queues: health.error ? null : health.data as { direct_queue?: {pending?:number;failed_24h?:number}; order_emails?: {pending?:number;failed_24h?:number}; plan_notifications?: {pending?:number;failed_final_24h?:number} } | null,
  }
}
export function formatBytes(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return 'Няма налични данни'
  return n >= 1024**3 ? (n/1024**3).toFixed(2)+' GiB' : (n/1024**2).toFixed(2)+' MiB'
}
