import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getNotificationFeed } from '@/lib/notifications'
import { NotificationList } from '@/components/nav/NotificationList'

export const dynamic = 'force-dynamic'

export default async function NotificationsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?redirectTo=/account/notifications')
  return <NotificationList initial={await getNotificationFeed(supabase, user.id)} />
}
