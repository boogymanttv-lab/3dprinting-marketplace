import { formatDate } from '@/lib/utils'
import { STAGES, STAGE_LABELS, type Stage } from '@/lib/manufacturing/spec'

export interface ProductionData { stage: Stage; due_at: string | null; events: { id: number; stage: Stage; note: string | null; at: string }[]; photos: { id: string; url: string; event_id: number | null }[] }

/** Stage bar + history + photos. Read-only (used for the buyer; the maker's controls are in the production board). */
export function ProductionView({ data }: { data: ProductionData }) {
  const at = STAGES.indexOf(data.stage)
  return (
    <section aria-label="Производство" className="rounded-xl border border-line bg-white p-5">
      <div className="flex items-baseline justify-between gap-3"><h2 className="text-base font-semibold text-ink">Производство</h2>{data.due_at && <span className="text-[13px] text-muted">Очакван срок: {formatDate(data.due_at)}</span>}</div>
      <ol className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-8" aria-label="Етапи">
        {STAGES.map((s, i) => (
          <li key={s} aria-current={i === at ? 'step' : undefined} className="min-w-0">
            <span className={`block h-1.5 rounded-full ${i <= at ? 'bg-ink' : 'bg-line'}`} />
            <span className={`mt-1.5 block text-[11px] leading-tight ${i === at ? 'font-medium text-ink' : 'text-muted'}`}>{STAGE_LABELS[s]}</span>
          </li>
        ))}
      </ol>
      {data.events.length > 0 && (
        <ul className="mt-5 space-y-2 border-t border-line pt-4 text-sm">
          {[...data.events].reverse().map(e => (
            <li key={e.id}>
              <span className="font-medium text-ink">{STAGE_LABELS[e.stage] ?? e.stage}</span> <span className="text-muted">· {formatDate(e.at)}</span>
              {e.note && <p className="text-[13px] text-muted">{e.note}</p>}
            </li>
          ))}
        </ul>
      )}
      {data.photos.length > 0 && (
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived signed URLs are not eligible for the image optimiser */}
          {data.photos.map(p => <a key={p.id} href={p.url} target="_blank" rel="noopener noreferrer"><img src={p.url} alt="Снимка от производството" loading="lazy" className="aspect-square w-full rounded-lg border border-line object-cover" /></a>)}
        </div>
      )}
    </section>
  )
}
