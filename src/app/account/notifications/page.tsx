import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Bell, CreditCard, FileText, MessageSquare, PackageCheck, ShieldAlert } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getNotificationFeed, type NotificationKind } from '@/lib/notifications'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { EmptyState } from '@/components/ui/States'
import { Button } from '@/components/ui/Button'
import { formatRelativeTime } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const ICONS: Record<NotificationKind, typeof Bell> = { message: MessageSquare, payment: CreditCard, order: PackageCheck, moderation: ShieldAlert, offer: FileText }
const LABELS: Record<NotificationKind, string> = { message: 'Съобщение', payment: 'Плащане', order: 'Поръчка', moderation: 'Модерация', offer: 'Оферта' }

// One feed built from real records: unread messages, payment confirmations, orders waiting for the maker,
// listings returned for editing and offers on the buyer's open requests. Items disappear when the cause is handled.
export default async function NotificationsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/notifications')

  const [feed, announcements] = await Promise.all([getNotificationFeed(supabase, user.id),
    supabase.from('platform_announcements').select('id,title,body,published_at').not('published_at','is',null).order('published_at',{ ascending: false }).limit(50)])

  return (
    <div className="max-w-3xl">
      <DashboardHeader title="Известия" description={feed.count ? `${feed.count} за внимание` : 'Всичко е прегледано.'} />
      {!!announcements.data?.length && <section className="mb-6 space-y-3" aria-label="Съобщения от платформата">
        <h2 className="text-lg font-semibold">Съобщения от платформата</h2>
        {announcements.data.map(a => <article key={a.id} className="rounded-xl border border-line p-4"><h3 className="font-semibold">{a.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm">{a.body}</p></article>)}
      </section>}
      {feed.count === 0 ? (
        <EmptyState icon={<Bell size={20} aria-hidden="true" />} title="Няма нови известия"
          description="Тук се показват непрочетени съобщения, потвърдени плащания, поръчки за отговор, обяви за редакция и нови оферти." />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
          {feed.items.map(item => {
            const Icon = ICONS[item.kind]
            return (
              <li key={item.id} className="flex items-start gap-3 p-4">
                <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink"><Icon size={16} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink"><Link href={item.href} className="hover:underline">{item.title}</Link></p>
                  {item.detail && <p className="mt-0.5 line-clamp-1 text-[13px] text-muted">{item.detail}</p>}
                  <p className="mt-1 text-xs text-muted">{LABELS[item.kind]}{item.at ? ` · ${formatRelativeTime(item.at)}` : ''}</p>
                </div>
                {item.markRead && (
                  <form method="post" action="/api/orders/notification">
                    <input type="hidden" name="order" value={item.markRead.order} />
                    <input type="hidden" name="audience" value={item.markRead.audience} />
                    <Button type="submit" variant="secondary" size="sm">Отвори</Button>
                  </form>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
