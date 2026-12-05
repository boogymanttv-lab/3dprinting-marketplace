import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Увеличава брояча на прегледи на активна обява
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false }, { status: 400 })

  const admin = createAdminClient()
  const { data } = await admin.from('listings').select('view_count').eq('id', id).eq('is_active', true).maybeSingle()
  if (data) {
    await admin.from('listings').update({ view_count: (data.view_count ?? 0) + 1 }).eq('id', id)
  }
  return NextResponse.json({ ok: true })
}
