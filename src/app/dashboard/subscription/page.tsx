'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { AlertTriangle, ArrowDown, ArrowUp, CalendarClock, CreditCard, ExternalLink, FileText, RotateCcw } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { Badge, type BadgeVariant } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { CardSkeleton, ErrorState } from '@/components/ui/States'
import { PLAN_CATALOG, catalogPlan, isPaidPlanId, limitLabel } from '@/lib/plans/catalog'
import type { SubscriptionOverview } from '@/lib/billing/overview'

// Mission 005H: the seller's subscription. Everything shown comes from the state confirmed by Stripe (webhook/reconciliation); a redirect back
// from Stripe only triggers a re-read. Card data is entered only on Stripe pages (Checkout, hosted invoice, Customer Portal).
const RANK: Record<string, number> = { free: 0, build: 1, pro: 2, business: 3 }
const eur = (cents: number | null | undefined) => cents === null || cents === undefined ? '—' : (cents / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const day = (v: string | number | null | undefined) => v ? new Date(typeof v === 'number' ? v * 1000 : v).toLocaleDateString('bg-BG', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'
const STATUS: Record<string, [string, BadgeVariant]> = {
  active: ['Активен', 'success'], past_due: ['Неплатена фактура', 'warning'], unpaid: ['Неплатен', 'danger'], incomplete: ['Очаква плащане', 'warning'],
  incomplete_expired: ['Неуспешно плащане', 'muted'], canceled: ['Прекратен', 'muted'], trialing: ['Пробен', 'info'], paused: ['Спрян', 'muted'],
}
const INVOICE: Record<string, string> = { paid: 'Платена', open: 'Очаква плащане', void: 'Анулирана', uncollectible: 'Несъбираема' }

type Preview = {
  changeId: string; kind: 'upgrade' | 'downgrade'; amountDue: number; nextAmount: number; nextPaymentAt: string; effectiveAt: string; affected: number
  current: { name: string; amount: number; maxListings: number | null }; target: { plan: string; name: string; amount: number; maxListings: number | null }
}

async function post(path: string, body: object = {}) {
  const res = await fetch('/api/billing/subscription/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Действието не е изпълнено. Опитай отново.')
  return data
}

function SubscriptionPage() {
  const router = useRouter()
  const params = useSearchParams()
  const [data, setData] = useState<SubscriptionOverview | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // a Stripe payment page is opened by the seller's own click: browsers block windows opened after a request
  const [payLink, setPayLink] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [purchase, setPurchase] = useState<string | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [keep, setKeep] = useState<Set<string> | null>(null)
  const handled = useRef(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/billing/subscription', { cache: 'no-store' })
      const json = await res.json()
      if (res.status === 401) { router.push('/login?next=/dashboard/subscription'); return null }
      if (!res.ok) { setLoadError(json.error || 'Абонаментът не може да бъде зареден.'); return null }
      setData(json); setLoadError('')
      return json as SubscriptionOverview
    } catch { setLoadError('Абонаментът не може да бъде зареден.'); return null }
  }, [router])

  // After Stripe (Checkout, hosted invoice page, portal): ask the server to re-read Stripe. Rights change only if Stripe confirms a payment.
  const refresh = useCallback(async () => {
    try { await post('refresh') } catch { /* the state is still shown from the database */ }
    return load()
  }, [load])

  useEffect(() => {
    if (handled.current) return
    handled.current = true
    const fromStripe = params.get('purchased') || params.get('from') || params.get('paid')
    ;(async () => {
      const overview = fromStripe ? await refresh() : await load()
      if (params.get('purchased')) {
        // the refresh above already re-read Stripe: say what is true now, not what may still happen
        const paid = overview?.subscription?.status === 'active' && overview.subscription.plan
        setNotice(paid ? 'Плащането е потвърдено. Планът е активен.' : 'Проверяваме плащането в Stripe. Планът се активира веднага щом Stripe го потвърди.')
        // one more read a few seconds later (Stripe's webhook usually arrives by then); no repeated polling
        if (!paid) setTimeout(() => { void refresh().then(o => { if (o?.subscription?.status === 'active' && o.subscription.plan) setNotice('Плащането е потвърдено. Планът е активен.') }) }, 6000)
      }
      if (params.get('purchase_cancelled')) setNotice('Плащането не е завършено. Планът ти не е променен.')
      const wanted = params.get('plan')
      if (overview && wanted && isPaidPlanId(wanted)) void choose(overview, wanted)
      if (fromStripe || params.get('plan') || params.get('purchase_cancelled')) router.replace('/dashboard/subscription', { scroll: false })
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // a payment finished in another tab (hosted invoice page, 3D Secure): re-read when the seller comes back
  useEffect(() => {
    const onFocus = () => { if (data?.change?.state === 'pending_payment' || data?.subscription?.status === 'past_due' || data?.subscription?.status === 'incomplete') void refresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [data, refresh])

  async function run(name: string, action: () => Promise<void>) {
    setBusy(name); setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : 'Грешка.') }
    setBusy(null)
  }

  async function choose(overview: SubscriptionOverview, plan: string) {
    setError(''); setNotice(''); setPayLink(null)
    if (!overview.actionsEnabled || !overview.approved.includes(plan)) { setError('Плащанията за абонаменти още не са включени.'); return }
    if (!overview.subscription || ['canceled', 'incomplete_expired'].includes(overview.subscription.status)
      || (overview.subscription.status === 'incomplete' && !overview.subscription.paidUntil)) { setPurchase(plan); return }
    if (overview.subscription.plan === plan) return
    await run('preview:' + plan, async () => setPreview(await post('preview', { plan, attempt: crypto.randomUUID() })))
  }

  async function buy(plan: string) {
    await run('buy', async () => {
      const res = await fetch('/api/stripe/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: plan, interval: 'monthly', shopId: data!.shop.id }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.url) throw new Error(json.error || 'Грешка при връзка със Stripe.')
      window.location.assign(json.url)
      await new Promise(() => {}) // keep the button disabled while the browser leaves
    })
  }

  async function confirm() {
    if (!preview) return
    await run('confirm', async () => {
      const r = await post('confirm', { changeId: preview.changeId })
      setPreview(null)
      if (r.state === 'pending_payment' && r.payUrl) {
        setNotice('Банката ти изисква потвърждение или картата не беше приета. Отвори страницата на Stripe и завърши плащането. Дотогава планът ти остава непроменен.')
        setPayLink(r.payUrl)
      } else if (r.state === 'failed') setError(r.error || 'Плащането не беше прието. Планът ти остава непроменен.')
      else if (r.state === 'applied') setNotice('Плащането е потвърдено. Новият план е активен.')
      else if (r.state === 'scheduled') setNotice('Смяната е насрочена за края на платения период.')
      await load()
    })
  }

  async function simple(name: string, path: string, message: string) {
    await run(name, async () => { await post(path); setNotice(message); await load() })
  }

  async function pay() {
    await run('pay', async () => { const r = await post('pay'); setPayLink(r.url); setNotice('Отвори страницата на Stripe и плати. След плащането се върни тук: статусът се обновява автоматично.') })
  }

  async function portal() {
    await run('portal', async () => {
      const res = await fetch('/api/stripe/portal', { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.url) throw new Error(json.error || 'Управлението на плащанията не е достъпно.')
      window.location.assign(json.url)
      await new Promise(() => {})
    })
  }

  async function saveKeep() {
    if (!keep) return
    await run('keep', async () => { await post('keep', { listingIds: [...keep] }); setKeep(null); setNotice('Изборът е запазен.'); await load() })
  }

  if (loadError) return <ErrorState title="Абонаментът не е зареден" description={loadError} action={<Button onClick={() => { setLoadError(''); void load() }}>Опитай отново</Button>} />
  if (!data) return <div className="grid gap-4"><CardSkeleton /><CardSkeleton /></div>

  const s = data.subscription
  const live = s && !['canceled', 'incomplete_expired'].includes(s.status) && !(s.status === 'incomplete' && !s.paidUntil) ? s : null
  const plan = data.plan
  const status = live ? STATUS[live.status] ?? [live.status, 'muted' as BadgeVariant] : null
  const scheduled = live?.scheduledPlan ? catalogPlan(live.scheduledPlan) : null
  const pending = live?.pendingPlan ? catalogPlan(live.pendingPlan) : null
  const used = data.limits.cap === null ? `${data.limits.active} от неограничено` : `${data.limits.active} от ${data.limits.cap}`
  const disabledNote = !data.actionsEnabled ? 'Плащанията за абонаменти предстоят. Текущият ти план и обявите ти не се променят.' : null
  const keepCap = live?.scheduledCap ?? null

  return (
    <div className="max-w-4xl">
      <DashboardHeader title="Абонамент" description="Планът на магазина, плащанията и предстоящите промени." />

      {notice && <div role="status" className="mb-4 rounded-lg border border-line bg-subtle px-4 py-3 text-sm text-ink">
        <p>{notice}</p>
        {payLink && <a href={payLink} target="_blank" rel="noopener noreferrer" onClick={() => setPayLink(null)}
          className="mt-3 inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:opacity-90">Плати на страницата на Stripe</a>}
      </div>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      {disabledNote && <p className="mb-4 rounded-lg border border-dashed border-line-strong px-4 py-3 text-sm text-muted">{disabledNote}</p>}

      <section aria-labelledby="current" className="rounded-xl border border-line bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] text-muted">Текущ план</p>
            <h2 id="current" className="mt-1 text-2xl font-semibold text-ink">{plan?.name ?? 'Наследен план'}</h2>
          </div>
          {status && <Badge variant={status[1]}>{status[0]}</Badge>}
        </div>
        <dl className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-[13px] text-muted">Месечна цена</dt><dd className="mt-1 font-medium text-ink tabular-nums">{plan ? (plan.amount ? eur(plan.amount) : '0 €') : '—'}</dd></div>
          <div><dt className="text-[13px] text-muted">{live?.cancelAtPeriodEnd ? 'Платено до' : 'Следващо плащане'}</dt>
            <dd className="mt-1 font-medium text-ink">{live ? `${day(live.periodEnd)}${!live.cancelAtPeriodEnd && live.nextAmount ? ' · ' + eur(live.nextAmount) : ''}` : '—'}</dd></div>
          <div><dt className="text-[13px] text-muted">Активни обяви</dt><dd className="mt-1 font-medium text-ink tabular-nums">{used}</dd></div>
          <div><dt className="text-[13px] text-muted">Скрити заради лимит</dt><dd className="mt-1 font-medium text-ink tabular-nums">{data.limits.hiddenByLimit}</dd></div>
        </dl>

        {live && (live.status === 'past_due' || live.status === 'unpaid' || live.status === 'incomplete') && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3">
            <p className="flex items-start gap-2 text-sm text-warning"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              Последното плащане не е минало. Платеният период остава до {day(live.paidUntil)}; Stripe ще опита отново.</p>
            <Button size="sm" onClick={pay} disabled={busy !== null || !data.actionsEnabled}>Плати фактурата</Button>
          </div>
        )}
        {pending && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-subtle px-4 py-3">
            <p className="text-sm text-ink">Преминаването към {pending.name} чака потвърждение на плащането (до {day(live?.pendingExpiresAt)}). Дотогава планът ти не се променя.</p>
            <Button size="sm" variant="secondary" onClick={pay} disabled={busy !== null}>Завърши плащането</Button>
          </div>
        )}
        {live?.cancelAtPeriodEnd && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-subtle px-4 py-3">
            <p className="text-sm text-ink">Абонаментът е прекратен и няма да се поднови. Планът важи до {day(live.periodEnd)}, после магазинът минава на Free; обявите над лимита се скриват, не се изтриват.</p>
            <Button size="sm" variant="secondary" leading={<RotateCcw size={14} />} onClick={() => simple('resume', 'resume', 'Абонаментът е възстановен и ще се поднови.')} disabled={busy !== null || !data.actionsEnabled}>Възстанови</Button>
          </div>
        )}
        {scheduled && (
          <div className="mt-6 rounded-lg border border-line bg-subtle px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-start gap-2 text-sm text-ink"><CalendarClock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                От {day(live?.scheduledAt)} планът става {scheduled.name} · {eur(scheduled.priceCents)} / месец · {limitLabel(scheduled.maxListings)}.
                {data.affected > 0 ? ` Засегнати обяви: ${data.affected}.` : ''}</p>
              <div className="flex flex-wrap gap-2">
                {data.affected > 0 && <Button size="sm" variant="secondary" onClick={() => setKeep(new Set(data.keep.filter(k => k.chosen).map(k => k.id)))}>Избери кои остават</Button>}
                <Button size="sm" variant="ghost" onClick={() => simple('downgrade-cancel', 'downgrade-cancel', 'Насрочената смяна е отменена.')} disabled={busy !== null || !data.actionsEnabled}>Откажи смяната</Button>
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
          {live && <Button variant="secondary" leading={<CreditCard size={15} />} onClick={portal} disabled={busy !== null || !data.actionsEnabled}>Начин на плащане и фактури <ExternalLink size={13} aria-hidden="true" /></Button>}
          {live && !live.cancelAtPeriodEnd && <Button variant="ghost" onClick={() => setConfirmCancel(true)} disabled={busy !== null || !data.actionsEnabled}>Прекрати абонамента</Button>}
          {!live && <Link href="/plans" className={buttonClass('secondary', 'md')}>Сравни плановете</Link>}
        </div>
      </section>

      <section aria-labelledby="plans" className="mt-8">
        <h2 id="plans" className="text-lg font-semibold text-ink">Смени плана</h2>
        <p className="mt-1 text-sm text-muted">По-висок план започва веднага след плащане на разликата за оставащите дни. По-нисък план започва от следващия период; дотогава запазваш платеното.</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {PLAN_CATALOG.filter(p => p.priceCents > 0).map(p => {
            const current = live?.plan === p.id
            const higher = RANK[p.id] > RANK[live?.plan ?? 'free']
            const blocked = !data.actionsEnabled || !data.approved.includes(p.id) || !!pending || (!!live && (live.cancelAtPeriodEnd || !!scheduled) && !current) || (!!live && live.status !== 'active')
            return (
              <li key={p.id} className={`flex flex-col rounded-xl border p-5 ${current ? 'border-ink' : 'border-line'}`}>
                <div className="flex items-center justify-between"><h3 className="font-semibold text-ink">{p.name}</h3>{current && <Badge variant="success">Текущ</Badge>}</div>
                <p className="mt-2 text-xl font-semibold text-ink tabular-nums">{eur(p.priceCents)}<span className="text-sm font-normal text-muted"> / месец</span></p>
                <p className="mt-1 text-sm text-muted">{limitLabel(p.maxListings)}</p>
                <div className="mt-auto pt-4">
                  {current ? <p className="flex h-9 items-center justify-center rounded-lg border border-line bg-subtle text-[13px] text-muted">Използваш този план</p>
                    : blocked ? <p className="flex h-9 items-center justify-center rounded-lg border border-dashed border-line-strong text-[13px] text-muted">{data.actionsEnabled && data.approved.includes(p.id) ? 'Не е достъпно сега' : 'Предстои'}</p>
                    : <Button size="sm" className="w-full" variant={higher ? 'primary' : 'secondary'} leading={live ? (higher ? <ArrowUp size={14} /> : <ArrowDown size={14} />) : undefined}
                        onClick={() => choose(data, p.id)} disabled={busy !== null}>
                        {busy === 'preview:' + p.id ? 'Изчисляване…' : !live ? `Избери ${p.name}` : higher ? `Премини на ${p.name}` : `Смени на ${p.name}`}
                      </Button>}
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      {live && (
        <section aria-labelledby="invoices" className="mt-8">
          <h2 id="invoices" className="text-lg font-semibold text-ink">Фактури</h2>
          {data.invoicesError ? <p className="mt-2 text-sm text-muted">Фактурите не могат да бъдат заредени в момента.</p>
            : data.invoices.length === 0 ? <p className="mt-2 text-sm text-muted">Още няма фактури.</p> : (
            <div className="mt-3 overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead className="bg-subtle text-left text-[13px] text-muted"><tr><th className="px-4 py-2.5 font-medium">Дата</th><th className="px-4 py-2.5 font-medium">Номер</th><th className="px-4 py-2.5 text-right font-medium">Сума</th><th className="px-4 py-2.5 font-medium">Статус</th><th className="px-4 py-2.5"><span className="sr-only">Документ</span></th></tr></thead>
                <tbody>
                  {data.invoices.map(inv => (
                    <tr key={inv.id} className="border-t border-line">
                      <td className="px-4 py-2.5 whitespace-nowrap">{day(inv.created)}</td>
                      <td className="px-4 py-2.5 text-muted">{inv.number ?? '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{eur(inv.total)}</td>
                      <td className="px-4 py-2.5">{INVOICE[inv.status ?? ''] ?? inv.status}</td>
                      <td className="px-4 py-2.5 text-right">{inv.url && <a href={inv.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink underline-offset-4 hover:underline"><FileText size={14} aria-hidden="true" />Виж</a>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <p className="mt-8 text-xs text-muted">Плащанията се обработват от Stripe. Данните на картата се въвеждат само при Stripe; платформата не ги вижда и не ги съхранява. Комисионата при картово плащане е 10%, при наложен платеж 0%, за всички планове.</p>

      <Dialog open={!!preview} onClose={() => busy !== 'confirm' && setPreview(null)}
        title={preview?.kind === 'upgrade' ? `Преминаване на ${preview?.target.name}` : `Смяна на ${preview?.target.name}`}
        description={preview?.kind === 'upgrade' ? 'Сумата е изчислена от Stripe за оставащите дни от текущия период.' : 'Смяната започва в края на платения период. Сега не се плаща и не се възстановява нищо.'}
        footer={<>
          <Button variant="secondary" onClick={() => setPreview(null)} disabled={busy === 'confirm'}>Назад</Button>
          <Button onClick={confirm} disabled={busy === 'confirm'}>{busy === 'confirm' ? 'Изпълнение…' : preview?.kind === 'upgrade' ? `Плати ${eur(preview?.amountDue)}` : 'Насрочи смяната'}</Button>
        </>}>
        {preview && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-muted">Текущ план</dt><dd className="text-right text-ink">{preview.current.name} · {eur(preview.current.amount)}</dd>
            <dt className="text-muted">Нов план</dt><dd className="text-right text-ink">{preview.target.name} · {eur(preview.target.amount)}</dd>
            {preview.kind === 'upgrade'
              ? <><dt className="font-medium text-ink">Плащаш сега</dt><dd className="text-right font-semibold text-ink tabular-nums">{eur(preview.amountDue)}</dd></>
              : <><dt className="text-muted">В сила от</dt><dd className="text-right text-ink">{day(preview.effectiveAt)}</dd></>}
            <dt className="text-muted">Следващо плащане</dt><dd className="text-right text-ink">{day(preview.nextPaymentAt)} · {eur(preview.nextAmount)}</dd>
            <dt className="text-muted">Нов лимит</dt><dd className="text-right text-ink">{limitLabel(preview.target.maxListings)}</dd>
            {preview.kind === 'downgrade' && <><dt className="text-muted">Засегнати обяви</dt><dd className="text-right text-ink tabular-nums">{preview.affected}</dd></>}
          </dl>
        )}
        {preview?.kind === 'downgrade' && preview.affected > 0 && <p className="mt-4 text-xs text-muted">Обявите над новия лимит ще бъдат скрити (не изтрити) при смяната. След насрочването можеш да избереш кои да останат активни.</p>}
        {preview?.kind === 'upgrade' && <p className="mt-4 text-xs text-muted">Ако банката поиска потвърждение (3D Secure) или картата бъде отказана, планът ти остава непроменен, докато плащането не бъде потвърдено.</p>}
      </Dialog>

      <Dialog open={!!purchase} onClose={() => busy !== 'buy' && setPurchase(null)} title={`План ${catalogPlan(purchase ?? '')?.name ?? ''}`}
        description="Плащането се извършва на защитена страница на Stripe. Планът се активира след потвърждение на плащането."
        footer={<>
          <Button variant="secondary" onClick={() => setPurchase(null)} disabled={busy === 'buy'}>Назад</Button>
          <Button onClick={() => purchase && buy(purchase)} disabled={busy === 'buy'}>{busy === 'buy' ? 'Пренасочване…' : 'Продължи към плащане'}</Button>
        </>}>
        {purchase && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-muted">Месечна цена</dt><dd className="text-right font-semibold text-ink">{eur(catalogPlan(purchase)?.priceCents)}</dd>
            <dt className="text-muted">Лимит</dt><dd className="text-right text-ink">{limitLabel(catalogPlan(purchase)?.maxListings ?? null)}</dd>
            <dt className="text-muted">Подновяване</dt><dd className="text-right text-ink">автоматично всеки месец</dd>
          </dl>
        )}
      </Dialog>

      <Dialog open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Прекратяване на абонамента"
        description={`Абонаментът няма да се поднови. Планът важи до ${day(live?.periodEnd)}; не се възстановяват суми.`}
        footer={<>
          <Button variant="secondary" onClick={() => setConfirmCancel(false)}>Назад</Button>
          <Button variant="danger" onClick={async () => { setConfirmCancel(false); await simple('cancel', 'cancel', 'Абонаментът ще приключи в края на платения период.') }} disabled={busy !== null}>Прекрати</Button>
        </>}>
        <p className="text-sm text-muted">След края на периода магазинът минава на Free. Обявите над лимита се скриват, не се изтриват, и се връщат с един клик при нов план.{scheduled ? ' Насрочената смяна на плана също се отменя.' : ''}</p>
      </Dialog>

      <Dialog open={!!keep} onClose={() => setKeep(null)} title="Кои обяви остават активни"
        description={`След смяната могат да са активни до ${keepCap ?? '∞'} обяви. Избрани: ${keep?.size ?? 0}. Неизбраните над лимита ще бъдат скрити, не изтрити.`}
        footer={<>
          <Button variant="secondary" onClick={() => setKeep(null)}>Назад</Button>
          <Button onClick={saveKeep} disabled={busy !== null || (keepCap !== null && (keep?.size ?? 0) > keepCap)}>Запази избора</Button>
        </>}>
        <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
          {data.keep.map(k => (
            <li key={k.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-subtle">
                <input type="checkbox" className="size-4 accent-ink" checked={keep?.has(k.id) ?? false}
                  onChange={e => setKeep(prev => { const next = new Set(prev); if (e.target.checked) next.add(k.id); else next.delete(k.id); return next })} />
                <span className="min-w-0 flex-1 truncate text-ink">{k.title}</span>
                {!k.active && <Badge variant="muted">скрита</Badge>}
              </label>
            </li>
          ))}
        </ul>
      </Dialog>
    </div>
  )
}

export default function Page() {
  return <Suspense fallback={<CardSkeleton />}><SubscriptionPage /></Suspense>
}
