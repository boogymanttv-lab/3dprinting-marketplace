import Link from 'next/link'
import type { ReactNode } from 'react'
import { parseContent } from '@/lib/blog'

// **удебелено** и [текст](линк) — рендерира се като React елементи (без HTML инжектиране)
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const rx = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = rx.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) {
      out.push(<strong key={i++} style={{ color: 'var(--text)' }}>{m[1]}</strong>)
    } else {
      const href = m[3]
      const safe = href.startsWith('/') || /^https?:\/\//i.test(href)
      if (!safe) out.push(m[2])
      else if (href.startsWith('/')) out.push(<Link key={i++} href={href} style={{ color: 'var(--accent)' }} className="underline">{m[2]}</Link>)
      else out.push(<a key={i++} href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }} className="underline">{m[2]}</a>)
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function RichText({ content }: { content: string }) {
  const blocks = parseContent(content)
  const muted = { color: 'var(--muted)' }
  return (
    <div className="space-y-4">
      {blocks.map((b, i) => {
        if (b.type === 'h2') return <h2 key={i} className="text-lg font-bold mt-8 mb-2">{b.text}</h2>
        if (b.type === 'h3') return <h3 key={i} className="text-base font-bold mt-6 mb-1">{b.text}</h3>
        if (b.type === 'ul') {
          return <ul key={i} className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed" style={muted}>
            {b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}
          </ul>
        }
        if (b.type === 'ol') {
          return <ol key={i} className="list-decimal pl-5 space-y-1.5 text-sm leading-relaxed" style={muted}>
            {b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}
          </ol>
        }
        return <p key={i} className="text-sm leading-relaxed" style={muted}>{inline(b.text)}</p>
      })}
    </div>
  )
}
