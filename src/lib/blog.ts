import { cache } from 'react'
import { createAdminClient } from '@/lib/supabase/admin'

export interface BlogPost {
  id: string
  slug: string
  title: string
  excerpt: string
  content: string
  cover_url: string | null
  is_published: boolean
  published_at: string
  updated_at: string
}

export type Block =
  | { type: 'h2'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }

// Формат на съдържанието (прост, без HTML):
//   ## Заглавие    ### Подзаглавие
//   - точка от списък   1. номериран списък
//   празен ред между абзаците; **удебелено**; [текст](линк)
export function parseContent(content: string): Block[] {
  const blocks: Block[] = []
  for (const raw of content.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const chunk = raw.trim()
    if (!chunk) continue
    const lines = chunk.split('\n').map(l => l.trim()).filter(Boolean)

    if (lines.length === 1 && lines[0].startsWith('### ')) { blocks.push({ type: 'h3', text: lines[0].slice(4) }); continue }
    if (lines.length === 1 && lines[0].startsWith('## ')) { blocks.push({ type: 'h2', text: lines[0].slice(3) }); continue }
    if (lines.every(l => /^[-*] /.test(l))) { blocks.push({ type: 'ul', items: lines.map(l => l.slice(2)) }); continue }
    if (lines.every(l => /^\d+\. /.test(l))) { blocks.push({ type: 'ol', items: lines.map(l => l.replace(/^\d+\. /, '')) }); continue }
    blocks.push({ type: 'p', text: lines.join(' ') })
  }
  return blocks
}

export function readMinutes(content: string): number {
  const words = content.split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 200))
}

// The blog is optional on deployments that have not installed its schema.
export function isBlogSchemaUnavailable(error: { code: string; message: string }): boolean {
  return error.code === 'PGRST205' && error.message.includes("'public.blog_posts'")
}

export const getPublishedPosts = cache(async (): Promise<BlogPost[]> => {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('blog_posts')
    .select('*')
    .eq('is_published', true)
    .lte('published_at', new Date().toISOString())
    .order('published_at', { ascending: false })
  if (error && !isBlogSchemaUnavailable(error)) throw error
  return (data ?? []) as BlogPost[]
})

export const getPublishedPost = cache(async (slug: string): Promise<BlogPost | null> => {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('blog_posts')
    .select('*')
    .eq('slug', slug)
    .eq('is_published', true)
    .lte('published_at', new Date().toISOString())
    .maybeSingle()
  if (error && !isBlogSchemaUnavailable(error)) throw error
  return (data as BlogPost | null) ?? null
})
