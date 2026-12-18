import { NextResponse } from 'next/server'
import { getCurrentUserAndRole } from '@/lib/admin-auth'

// Test mail is now sent from /admin/email through the shared administrator test route.
export async function POST() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || role !== 'super_admin') return NextResponse.json({ error: 'Достъпът е отказан.' }, { status: 403 })
  return NextResponse.json({ error: 'Използвай /admin/email.' }, { status: 410 })
}
