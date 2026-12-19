import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { getCurrentUserAndRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { notifyIndexNow } from '@/lib/indexnow'

function publicBlogPath(post: { slug: string; is_published: boolean; published_at: string } | null) {
  return post?.is_published && new Date(post.published_at).getTime() <= Date.now() ? [`/blog/${post.slug}`] : []
}

async function requireSuperAdmin() {
  const { user, role } = await getCurrentUserAndRole()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
  if (role !== 'super_admin') return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { user }
}

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya',
}

function slugify(input: string): string {
  return input.toLowerCase()
    .split('').map(c => CYR[c] ?? c).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function clean(b: Record<string, unknown>) {
  const title = String(b.title ?? '').trim().slice(0, 200)
  const excerpt = String(b.excerpt ?? '').trim().slice(0, 400)
  const content = String(b.content ?? '').trim()
  const slug = slugify(String(b.slug ?? '').trim() || title)
  const coverRaw = String(b.cover_url ?? '').trim()
  const cover_url = /^https?:\/\//i.test(coverRaw) ? coverRaw : null
  const published = b.published_at ? new Date(String(b.published_at)) : new Date()
  return {
    title, excerpt, content, slug, cover_url,
    is_published: !!b.is_published,
    published_at: isNaN(published.getTime()) ? new Date().toISOString() : published.toISOString(),
  }
}

function refresh(slug?: string) {
  revalidatePath('/blog')
  revalidatePath('/sitemap.xml')
  if (slug) revalidatePath(`/blog/${slug}`)
}

export async function POST(request: Request) {
  const auth = await requireSuperAdmin()
  if (auth.error) return auth.error

  const b = await request.json().catch(() => null)
  if (!b) return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  const d = clean(b)
  if (!d.title || !d.slug || !d.content) {
    return NextResponse.json({ error: 'Заглавие и съдържание са задължителни.' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data, error } = await admin.from('blog_posts').insert(d).select('id').single()
  if (error) {
    return NextResponse.json({ error: error.code === '23505' ? 'Вече има статия с този адрес (slug).' : error.message }, { status: 400 })
  }
  refresh(d.slug)
  notifyIndexNow(publicBlogPath(d))
  return NextResponse.json({ ok: true, id: data.id })
}

export async function PATCH(request: Request) {
  const auth = await requireSuperAdmin()
  if (auth.error) return auth.error

  const b = await request.json().catch(() => null)
  if (!b?.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })
  const d = clean(b)
  if (!d.title || !d.slug || !d.content) {
    return NextResponse.json({ error: 'Заглавие и съдържание са задължителни.' }, { status: 400 })
  }

  const admin = createAdminClient()
  const { data: old } = await admin.from('blog_posts').select('slug,is_published,published_at').eq('id', b.id).maybeSingle()
  const { error } = await admin.from('blog_posts').update({ ...d, updated_at: new Date().toISOString() }).eq('id', b.id)
  if (error) {
    return NextResponse.json({ error: error.code === '23505' ? 'Вече има статия с този адрес (slug).' : error.message }, { status: 400 })
  }
  if (old?.slug && old.slug !== d.slug) revalidatePath(`/blog/${old.slug}`)
  refresh(d.slug)
  if (old) notifyIndexNow([...publicBlogPath(old), ...publicBlogPath(d)])
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const auth = await requireSuperAdmin()
  if (auth.error) return auth.error

  const b = await request.json().catch(() => null)
  if (!b?.id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  const admin = createAdminClient()
  const { data: old } = await admin.from('blog_posts').select('slug,is_published,published_at').eq('id', b.id).maybeSingle()
  const { error } = await admin.from('blog_posts').delete().eq('id', b.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  refresh(old?.slug)
  if (old) notifyIndexNow(publicBlogPath(old))
  return NextResponse.json({ ok: true })
}
