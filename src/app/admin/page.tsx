import { DashboardHeader, StatCard } from '@/components/dashboard/PageHeader'
import { createAdminClient } from '@/lib/supabase/admin'

export default async function AdminDashboardPage() {
  const admin = createAdminClient()

  const [
    { data: usersPage },
    { count: listingsCount },
    { count: activeShopsCount },
    { count: totalShopsCount },
    { count: flaggedCount },
    { count: ordersCount },
  ] = await Promise.all([
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
    admin.from('listings').select('*', { count: 'exact', head: true }),
    admin.from('shops').select('*', { count: 'exact', head: true }).eq('is_active', true),
    admin.from('shops').select('*', { count: 'exact', head: true }),
    admin.from('listings').select('*', { count: 'exact', head: true }).eq('moderation_status', 'flagged'),
    admin.from('orders').select('*', { count: 'exact', head: true }),
  ])

  const users = usersPage?.users ?? []
  const totalUsers = users.length
  const verifiedUsers = users.filter(u => !!u.email_confirmed_at).length
  const unverifiedUsers = totalUsers - verifiedUsers

  const groups: { title: string; items: { label: string; value: string | number; href: string; hint?: string }[] }[] = [
    { title: 'Изисква внимание', items: [
      { label: 'Обяви за преглед', value: flaggedCount ?? 0, href: '/admin/listings?status=flagged', hint: 'Свалени от модератор, чакат редакция' },
      { label: 'Непотвърдени имейли', value: unverifiedUsers, href: '/admin/users' },
    ] },
    { title: 'Платформа', items: [
      { label: 'Потребители', value: totalUsers, href: '/admin/users', hint: `${verifiedUsers} с потвърден имейл` },
      { label: 'Активни магазини', value: `${activeShopsCount ?? 0} / ${totalShopsCount ?? 0}`, href: '/admin/shops' },
      { label: 'Обяви', value: listingsCount ?? 0, href: '/admin/listings' },
      { label: 'Поръчки', value: ordersCount ?? 0, href: '/admin/orders' },
    ] },
  ]

  return (
    <div>
      <DashboardHeader title="Администрация" description="Модерация, потребители, магазини и поръчки на едно място." />
      <div className="space-y-8">
        {groups.map(g => (
          <section key={g.title} aria-labelledby={`g-${g.title}`}>
            <h2 id={`g-${g.title}`} className="mb-3 border-b border-line pb-3 text-lg font-semibold text-ink">{g.title}</h2>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {g.items.map(i => <StatCard key={i.label} label={i.label} value={i.value} href={i.href} hint={i.hint} />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
