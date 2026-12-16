import { notFound } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false, follow: false } }

// Only a document whose status is "published" is shown. Drafts are never served here (404), whoever asks.
export default async function LegalDocument({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) notFound()
  const { data } = await createAdminClient().from('legal_documents').select('title, body, version, published_at')
    .eq('slug', slug).eq('status', 'published').order('version', { ascending: false }).limit(1).maybeSingle()
  if (!data) notFound()
  return (
    <div className="max-w-3xl mx-auto px-4 py-10">
      <h1 className="text-3xl font-black mb-2">{data.title}</h1>
      <p className="mb-8 text-sm text-muted">Версия {data.version}</p>
      <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{data.body}</div>
    </div>
  )
}
