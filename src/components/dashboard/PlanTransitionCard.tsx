import { AlertTriangle } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import type { ShopTransition } from '@/lib/plans/transition'

// "Предстоят промени в твоя абонамент" — shown ONLY when the grace period has really started (phase 'grace'), or when listings were hidden
// by the limit after it ended. Every number comes from the database; nothing is counted down on the page.
export function PlanTransitionCard({ planLabel, transition }: { planLabel: string; transition: ShopTransition | null }) {
  if (!transition) return null
  const t = transition
  if (t.phase === 'not_started') return null
  if (t.phase === 'enforced' && t.hiddenByLimit === 0) return null
  const grace = t.phase === 'grace'
  const left = t.daysLeft
  const endDate = t.endsAt ? new Date(t.endsAt).toLocaleDateString('bg-BG', { day: 'numeric', month: 'long', year: 'numeric' }) : null
  return (
    <section aria-labelledby="plan-transition" data-testid="plan-transition-card" className="mb-6 rounded-xl border border-warning/25 bg-warning-soft p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <h2 id="plan-transition" className="text-base font-semibold text-ink">
            {grace ? 'Предстоят промени в твоя абонамент' : 'Част от обявите са скрити заради лимита на плана'}
          </h2>
          {grace ? (
            <p className="mt-1 text-sm text-ink">
              Обявите ти остават активни до <strong>{endDate}</strong>{left !== null && <> (още {left} {left === 1 ? 'ден' : 'дни'})</>}. После важи новият лимит на плана ти.
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink">Скритите обяви не са изтрити: запазени са със снимки, цени, поръчки и отзиви и се връщат, когато планът ти позволява.</p>
          )}
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div><dt className="text-xs text-muted">Текущ план</dt><dd className="font-medium text-ink">{planLabel}</dd></div>
            <div><dt className="text-xs text-muted">Текущ лимит</dt><dd className="font-medium text-ink tabular-nums">{t.currentCap ?? 'Без лимит'}</dd></div>
            <div><dt className="text-xs text-muted">Бъдещ лимит</dt><dd className="font-medium text-ink tabular-nums">{t.futureCap ?? 'Без лимит'}</dd></div>
            <div><dt className="text-xs text-muted">Активни обяви</dt><dd className="font-medium text-ink tabular-nums">{t.active}</dd></div>
            <div><dt className="text-xs text-muted">{grace ? 'Засегнати обяви' : 'Скрити поради лимит'}</dt><dd className="font-medium text-ink tabular-nums">{grace ? t.affected : t.hiddenByLimit}</dd></div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {grace && t.affected > 0 && <ButtonLink href="/dashboard/listings/limit" variant="primary" size="sm">Избери кои обяви да останат активни</ButtonLink>}
            {!grace && <ButtonLink href="/dashboard/listings?status=limit_hidden" variant="primary" size="sm">Виж скритите обяви</ButtonLink>}
            <ButtonLink href="/plans" variant="secondary" size="sm">Разгледай абонаментите</ButtonLink>
          </div>
          {grace && t.affected === 0 && <p className="mt-3 text-xs text-muted">С текущите ти активни обяви не са засегнати обяви.</p>}
        </div>
      </div>
    </section>
  )
}
