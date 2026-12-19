import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { formatBytes, operationsSnapshot } from '@/lib/operations'
import { DashboardHeader } from '@/components/dashboard/PageHeader'

export const dynamic = 'force-dynamic'
const number = (n: number | null) => n === null ? 'Няма налични данни' : n.toLocaleString('bg-BG')
export default async function OperationsPage() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'operator')) redirect('/admin')
  const s = await operationsSnapshot(createAdminClient())
  return <main className="space-y-8">
    <DashboardHeader title="Оперативно управление" description="Изключения, състояние на задачите и инфраструктурата. Данните се обновяват при отваряне." />
    <section className="rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="mb-3 text-xl font-semibold">Изисква внимание</h2>
      <ul className="grid gap-3 sm:grid-cols-2">{s.attention.map(a => <li className="rounded-xl border border-line bg-subtle p-4 text-sm" key={a.label}><Link className="underline" href={a.href}>{a.label}</Link> · {number(a.count)}</li>)}</ul>
    </section>
    <section className="rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="mb-3 text-xl font-semibold">Автоматизации</h2>
      <p className="mb-3 text-sm text-muted">Показани са включените задачи от съществуващия scheduler. Финансовите и правните правила остават под отделен контрол.</p>
      {s.tasks.length ? <ul className="divide-y divide-line">{s.tasks.map(t => <li className="py-3 text-sm" key={t.task}>{t.label} · {t.late ? 'Провери изпълнението' : 'Работи'} · неуспехи {number(t.failures)} · последен успех {t.last ? new Date(t.last).toLocaleString('bg-BG',{timeZone:'Europe/Sofia'}) : 'няма данни'}</li>)}</ul> : <p>Няма включени задачи.</p>}
    </section>
    <section className="rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="mb-3 text-xl font-semibold">Инфраструктура</h2>
      <p className="rounded-lg bg-subtle p-3 text-sm">PostgreSQL: {formatBytes(s.resources?.database_bytes)}</p>
      {s.resources ? <><ul className="my-3 space-y-1">{s.resources.buckets.map(b => <li key={b.bucket}>{b.bucket}: {number(b.files)} файла · {formatBytes(b.bytes)}{b.unknown_size > 0 && ' (частичен размер)'}</li>)}</ul>
        <p>Публични файлове без открита връзка: {number(s.resources.public_unlinked_candidates)}. Кандидати за ръчен преглед.</p></> : <p>Storage: няма налични данни.</p>}
      <p className="mt-3">Resend бюджет (локален): {s.budget ? `ден ${s.budget.daily}/${s.budget.dailyLimit}, месец ${s.budget.monthly}/${s.budget.monthlyLimit}` : 'Няма налични данни'}</p>
      <p>Vercel usage: Няма налични данни.</p>
      <p>Неуспешна поща за 24 ч.: {s.queues ? number((s.queues.direct_queue?.failed_24h ?? 0)+(s.queues.order_emails?.failed_24h ?? 0)+(s.queues.plan_notifications?.failed_final_24h ?? 0)) : 'Няма налични данни'}</p>
    </section>
    <section className="rounded-2xl border border-line bg-white p-5 shadow-sm"><h2 className="mb-3 text-xl font-semibold">Последни административни действия</h2>
      {s.audit ? <ul>{s.audit.map((a,i) => <li key={i}>{a.at} · {a.action} · {a.entity_type} · {a.outcome}</li>)}</ul> : <p>Няма налични данни.</p>}
    </section>
  </main>
}
