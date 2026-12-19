import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getCurrentUserAndRole, hasMinRole } from '@/lib/admin-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { financialCenterData } from '@/lib/billing/financial-center-data'
import { reconcileCenter } from '@/lib/billing/financial-center-reconcile'
import { periodRange, periods, periodLabels, recurringAt, revenueKinds, revenueLabels, summarize, type Period, type RevenueKind } from '@/lib/billing/financial-center'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import RefreshFinancialData from './RefreshFinancialData'

export const dynamic = 'force-dynamic'
const sections = ['overview','transactions','subscriptions','studio','ads','marketplace','expenses','documents','reconciliation','privileges'] as const
const labels = ['Общ преглед','Транзакции','Абонаменти','AI Studio','Рекламни приходи','Marketplace комисиони','Разходи и възстановявания','Финансови документи','Сверяване','Предоставени услуги']
const money = (v: number | null) => v == null ? 'Очаква сверяване' : (v / 100).toLocaleString('bg-BG', { minimumFractionDigits:2, maximumFractionDigits:4 }) + ' €'
const date = (v: string) => new Date(v).toLocaleString('bg-BG', { timeZone:'Europe/Sofia', dateStyle:'short', timeStyle:'short' })
const stripeUrl = (id: string | null) => !id ? null : /^in_[A-Za-z0-9]+$/.test(id) ? 'https://dashboard.stripe.com/invoices/' + id :
  /^(pi|ch|py)_[A-Za-z0-9]+$/.test(id) ? 'https://dashboard.stripe.com/payments/' + id : null
type Params = Record<string, string | string[] | undefined>
export default async function FinancialCenter({ searchParams }: { searchParams: Promise<Params> }) {
  const { user, role } = await getCurrentUserAndRole()
  if (!user || !hasMinRole(role, 'super_admin')) redirect('/admin')
  const p = await searchParams, get = (k: string) => typeof p[k] === 'string' ? p[k] as string : ''
  const section = sections.find(s => s === get('section')) ?? 'overview'
  const period = periods.find(s => s === get('period')) ?? 'month'
  const now = new Date()
  let range: ReturnType<typeof periodRange>
  try { range = periodRange(period as Period, now, get('from'), get('to')) }
  catch { return <div className="rounded-xl border p-5">Невалиден период. <Link href="/admin/billing" className="underline">Изчисти филтрите</Link></div> }
  if(section==='privileges'){
    const db=createAdminClient()
    const end = new Date(range.to).toISOString()
    const start = Number.isFinite(range.from) ? new Date(range.from).toISOString() : null
    const loadGrants = async () => {
      const rows = []
      for (let offset=0;;offset+=500) {
        let q = db.from('admin_privileges').select('id,kind,config,starts_at,ends_at,revoked_at')
          .lt('starts_at',end).order('id').range(offset,offset+499)
        if(start) q=q.or('ends_at.is.null,ends_at.gt.'+start).or('revoked_at.is.null,revoked_at.gt.'+start)
        const {data} = await q.throwOnError()
        rows.push(...(data??[]))
        if((data??[]).length<500) return rows
      }
    }
    const loadOperations = async () => {
      const rows = []
      for (let offset=0;;offset+=500) {
        let q = db.from('studio_operations').select('id,admin_nominal_cents,actual_cost_micros')
          .not('admin_privilege_id','is',null).lt('created_at',end).order('id').range(offset,offset+499)
        if(start) q=q.gte('created_at',start)
        const {data} = await q.throwOnError()
        rows.push(...(data??[]))
        if((data??[]).length<500) return rows
      }
    }
    const [grantsResult,opsResult] = await Promise.allSettled([loadGrants(),loadOperations()])
    const grants = grantsResult.status==='fulfilled' ? grantsResult.value : []
    const ops = opsResult.status==='fulfilled' ? opsResult.value : []
    const unavailable = grantsResult.status==='rejected' || opsResult.status==='rejected'
    const asOf = Math.min(now.getTime(),range.to-1)
    const knownCosts=(ops??[]).filter(o=>o.actual_cost_micros!=null)
    const costs=ops==null||((ops.length>0)&&knownCosts.length===0)?null:knownCosts.reduce((sum,o)=>sum+Number(o.actual_cost_micros),0)
    const incompleteCosts=knownCosts.length<(ops??[]).length
    const aiNominal=(ops??[]).filter(o=>typeof o.admin_nominal_cents==='number').reduce((n,o)=>n+Number(o.admin_nominal_cents),0)
    const monthlyPlans=(grants??[]).filter(g=>g.kind==='plan'&&(!g.revoked_at||Date.parse(g.revoked_at)>asOf)&&Date.parse(g.starts_at)<=asOf&&(!g.ends_at||Date.parse(g.ends_at)>asOf))
      .reduce((n,g)=>n+(typeof g.config?.monthly_nominal_cents==='number'?g.config.monthly_nominal_cents:0),0)
    const adNominal=(grants??[]).filter(g=>g.kind==='ad'&&typeof g.config?.nominal_cents==='number')
      .reduce((sum,g)=>sum+Number(g.config.nominal_cents),0)
    const unknownAds=(grants??[]).filter(g=>g.kind==='ad'&&typeof g.config?.nominal_cents!=='number').length
    return <div className="space-y-4"><DashboardHeader title="Предоставени услуги" description="Административни права и действителна AI себестойност"/>
      <Link href="/admin/billing" className="underline">Финансов център</Link>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="section" value="privileges"/>
        <label>Период <select name="period" defaultValue={period} className="rounded border p-2">
          {periods.map(value=><option key={value} value={value}>{periodLabels[value]}</option>)}
        </select></label>
        <label>От <input name="from" type="date" defaultValue={get('from')} className="rounded border p-2"/></label>
        <label>До <input name="to" type="date" defaultValue={get('to')} className="rounded border p-2"/></label>
        <button className="rounded border px-3 py-2">Приложи</button>
      </form>
      {unavailable?<p role="alert">Регистърът е недостъпен.</p>:<>
        <p>Права с валидност в периода · {grants.length}</p>
        {['plan','ad','ai','commission','listing_limit'].map(kind=><p key={kind}>{({plan:'Планове',ad:'Реклами',ai:'AI права',commission:'Комисиони',listing_limit:'Лимити'} as Record<string,string>)[kind]} · {(grants??[]).filter(g=>g.kind===kind).length}</p>)}
        <p>Номинална стойност на целите рекламни кампании · {unknownAds===(grants??[]).filter(g=>g.kind==='ad').length&&unknownAds>0?'Очаква тарифа':money(adNominal)}{unknownAds?' · частично':''} · Административна отстъпка · {money(adNominal)}</p>
        <p>Месечна номинална тарифа на активните предоставени планове · {money(monthlyPlans)}</p>
        <p>Номинална стойност на AI операциите с тарифа · {money(aiNominal)}</p>
        <p>Получен приход от предоставените услуги · 0 €</p>
        <p>Потвърдена AI себестойност за периода · {money(costs==null?null:costs/10000)}{incompleteCosts?' · частично':''}</p>
        <p className="text-sm text-muted">Номиналните стойности на предоставените услуги не участват в платените приходи и MRR.</p>
        <Link href="/admin/privileges" className="underline">Регистър на привилегиите</Link>
      </>}
    </div>
  }
  let data: Awaited<ReturnType<typeof financialCenterData>>
  try { data = await financialCenterData(createAdminClient()) }
  catch { return <div className="space-y-4"><DashboardHeader title="Финансов център" /><p role="alert">Финансовите данни са недостъпни. Общите суми не могат да бъдат потвърдени.</p><RefreshFinancialData /></div> }
  let reconciliation: { checked:number; failed:number; remaining:number } | null = null
  let reconciliationFailed = false
  const batch = Math.max(0, Math.min(100000, Number.parseInt(get('batch')) || 0))
  if (get('reconcile') === '1') {
    try {
      const result = await reconcileCenter(data.rows, range, batch)
      data.rows = result.rows; reconciliation = result
    } catch { reconciliationFailed = true }
  }
  const s = summarize(data.rows, range, data.expenses)
  const recurring = recurringAt(range.from > now.getTime() ? [] : data.coverage, Math.min(now.getTime(), range.to - 1))
  const query = (patch: Record<string,string>) => {
    const q = new URLSearchParams()
    for (const k of ['section','period','from','to','q','kind','page']) if (get(k)) q.set(k,get(k))
    for (const [k,v] of Object.entries(patch)) { if (v) q.set(k,v); else q.delete(k) }
    return '/admin/billing?' + q.toString()
  }
  const kind: RevenueKind | undefined = revenueKinds.find(k => k === get('kind'))
  const sectionKind: Partial<Record<typeof section,RevenueKind>> = { subscriptions:'subscriptions', studio:'studio', ads:'ads', marketplace:'marketplace' }
  const filterKind = sectionKind[section] ?? kind
  const search = get('q').trim().toLocaleLowerCase('bg-BG')
  const filtered = s.rows.filter(r => (!filterKind || r.kind === filterKind) &&
    (section !== 'reconciliation' || r.reconcile) && (section !== 'expenses' || (r.refund ?? 0) > 0) &&
    (!search || (r.customer + ' ' + r.service + ' ' + r.status).toLocaleLowerCase('bg-BG').includes(search)))
  const expenses = data.expenses.filter(e => { const t = Date.parse(e.at); return t >= range.from && t < range.to })
  const page = Math.max(1, Math.min(Math.ceil(filtered.length / 25) || 1, Number.parseInt(get('page')) || 1))
  const shown = filtered.slice((page-1)*25,page*25)
  const docs = data.docs.filter(d => { const t = Date.parse(d.created_at); return t >= range.from && t < range.to })
  const exportUrl = '/api/admin/financial-center/export?' + query({ section:'transactions', page:'' }).split('?')[1]
  const cards = [
    ['Брутни приходи',money(s.gross)], ['След възстановявания',money(s.afterRefunds)],
    ['Потвърдени Stripe такси',s.feeMissing === s.rows.length && s.feeMissing > 0 ? money(null) : s.feeMissing ? money(s.fees) + ' · частично' : money(s.fees)],
    ['Разпределена AI себестойност',s.costMissing ? money(s.costs) + ' · частично' : money(s.costs)],
    ['Отворен AI резерв',money(s.reserved)], ['Оперативен резултат',money(s.net)],
    ['Платени транзакции',String(s.rows.length)], ['Активни платени абонаменти',String(recurring.count)],
    ['MRR към края на периода',money(recurring.mrr)], ['Marketplace GMV',money(s.gmv)],
    ['За сверяване в периода',String(s.pending)], ['Незавършени операции',String(data.pending.filter(v => Date.parse(v) >= range.from && Date.parse(v) < range.to).length)],
  ]
  const maxDay = Math.max(1, ...s.days.map(([,d]) => Math.max(d.gross,d.costs,d.refund)))
  const maxKind = Math.max(1,...Object.values(s.kinds))
  return <div className="space-y-6">
    <DashboardHeader title="Финансов център" description="Потвърдени регистри · EUR · Europe/Sofia"
      actions={<RefreshFinancialData />} />
    <p className="text-xs text-muted">Последно зареждане {date(now.toISOString())}</p>
    {reconciliation && <p role="status" className="text-sm text-muted">Stripe сверяване · потвърдени {reconciliation.checked} · недостъпни {reconciliation.failed} · оставащи {reconciliation.remaining}. Резултатът е за текущата партида.{' '}
      {reconciliation.remaining > 0 && <Link className="underline" prefetch={false} href={query({reconcile:'1',batch:String(batch+20)})}>Следваща партида</Link>}</p>}
    {reconciliationFailed && <p role="status" className="text-sm text-muted">Stripe сверяването е недостъпно. Показани са наличните регистри.</p>}
    <nav aria-label="Финансов център" className="flex flex-wrap gap-2">
      {sections.map((v,i) => <Link key={v} href={query({section:v,page:'',q:'',kind:''})} aria-current={section===v ? 'page' : undefined}
        className={'rounded-xl border px-3 py-2 text-sm ' + (section===v ? 'border-gold bg-[#f0e9ff] font-semibold text-gold' : 'border-line bg-white')}>{labels[i]}</Link>)}
    </nav>
    <form className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white p-4">
      <input type="hidden" name="section" value={section} />
      <label className="text-sm">Период<select name="period" defaultValue={period} className="mt-1 block rounded-lg border border-line p-2">
        {periods.map(v => <option key={v} value={v}>{periodLabels[v]}</option>)}</select></label>
      <label className="text-sm">От<input type="date" name="from" defaultValue={get('from')} className="mt-1 block rounded-lg border border-line p-2" /></label>
      <label className="text-sm">До<input type="date" name="to" defaultValue={get('to')} className="mt-1 block rounded-lg border border-line p-2" /></label>
      <button className="rounded-lg border border-line px-4 py-2 text-sm">Приложи</button>
    </form>
    {section === 'overview' && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map(([label,value]) => <div key={label} className="rounded-2xl border border-line bg-white p-4">
        <p className="text-sm text-muted">{label}</p><p className="mt-2 text-xl font-semibold text-ink">{value}</p></div>)}</div>
      <p className="text-sm text-muted">Оперативният резултат изключва данъци и останалите оперативни разходи. Липсващите такси, възстановявания и действителни разходи изискват сверяване. Stripe балансът и банковите изплащания са отделни величини.</p>
      <p className="text-sm text-muted">AI себестойността разпределя абонаментния разход по отчетените кредити и запазената ставка в EUR за всяка операция. Плащането за абонамента към доставчика се отчита отделно.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-white p-5"><h2 className="font-semibold">Приходи по направления</h2>
          {revenueKinds.map(k => <div key={k} className="mt-4"><div className="flex justify-between gap-2 text-sm"><span>{revenueLabels[k]}</span><span>{money(s.kinds[k])}</span></div>
            <div className="mt-1 h-3 rounded bg-subtle"><div className="h-full rounded bg-[#7954c4]" style={{width:100*s.kinds[k]/maxKind+'%'}} /></div></div>)}
        </section>
        <section className="rounded-2xl border border-line bg-white p-5"><h2 className="font-semibold">Динамика по дни</h2>
          <p className="mt-1 text-xs text-muted">Приходи · известни разходи · възстановявания · абонаменти</p>
          {!s.days.length && <p className="mt-4 text-sm text-muted">Няма потвърдени записи.</p>}
          <div className="mt-4 max-h-80 space-y-3 overflow-auto">{s.days.map(([day,d]) => <div key={day} className="text-xs">
            <span>{day}{d.incomplete ? ' · непълни данни' : ''}</span>
            {([['Приходи',d.gross,'#7954c4'],['Разходи',d.costs,'#4e8d85'],['Възстановявания',d.refund,'#b86a61'],['Абонаменти',d.subscriptions,'#a891d5']] as const).map(([label,v,color]) =>
              <div key={label} className="mt-1 flex items-center gap-2"><span className="w-24">{label}</span><div className="h-2 rounded" style={{width:Math.max(0,55*v/maxDay)+'%',background:color}} /><span>{money(v)}</span></div>)}
          </div>)}</div>
        </section>
      </div>
    </>}
    {section === 'documents' ? <section className="rounded-xl border border-line bg-white p-5"><h2 className="font-semibold">Финансови документи</h2>
      <a href="/api/admin/billing/export" className="my-3 inline-block text-sm underline">Счетоводен CSV</a>
      {!docs.length && <p className="text-sm text-muted">Няма документи за периода.</p>}
      {docs.map(d => <div key={d.id} id={'document-'+d.id} className="flex flex-wrap justify-between gap-2 border-t border-line py-3 text-sm">
        <span>{d.number ?? 'Чернова'} · {d.doc_type} · {d.status}</span><span>{d.status==='draft' ? 'Очаква счетоводни данни' : money(d.gross_cents)}</span>
        {d.status==='issued' && <a className="underline" href={'/api/billing/documents/'+d.id+'/pdf'}>PDF</a>}</div>)}
    </section> : section !== 'overview' && <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">{labels[sections.indexOf(section)]}</h2><a href={exportUrl} className="text-sm underline">CSV</a></div>
      <form className="flex flex-wrap gap-2">
        <input type="hidden" name="section" value={section} /><input type="hidden" name="period" value={period} />
        <input type="hidden" name="from" value={get('from')} /><input type="hidden" name="to" value={get('to')} />
        <input name="q" defaultValue={get('q')} placeholder="Търсене" className="rounded-lg border border-line p-2 text-sm" />
        {sectionKind[section] == null && <select name="kind" defaultValue={kind ?? ''} className="rounded-lg border border-line p-2 text-sm">
          <option value="">Всички направления</option>{revenueKinds.map(k => <option key={k} value={k}>{revenueLabels[k]}</option>)}</select>}
        <button className="rounded-lg border border-line px-3 text-sm">Филтрирай</button>
      </form>
      {!shown.length && <p className="text-sm text-muted">Няма потвърдени транзакции за периода.</p>}
      {(section === 'studio' || section === 'expenses') && expenses.map(e => <article key={e.id} className="rounded-xl border border-line p-4 text-sm">
        <strong>{e.administrative ? 'Административна генерация' : 'Studio операция'}</strong>
        <p className="text-muted">{date(e.at)} · {e.status}</p>
        <p>Кредити {e.credits ?? 'Очаква сверяване'} · Разпределена себестойност {money(e.actualCost)} · Отворен резерв {money(e.reserved)}</p>
      </article>)}
      <div className="space-y-3">{shown.map(r => <article key={r.key} className="rounded-xl border border-line p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-2"><strong>{r.service}</strong><span>{money(r.gross)}</span></div>
        <p className="mt-1 text-muted">{date(r.at)} · {revenueLabels[r.kind]} · {r.customer} · {r.status}</p>
        <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          <span>Stripe такса: {money(r.stripeFee)}</span><span>Възстановено: {money(r.refund)}</span>
          <span>Нетно преди данъци: {money(r.refund == null || r.stripeFee == null || r.actualCost == null ? null : r.gross-r.refund-r.stripeFee-r.actualCost)}</span>
          {r.kind==='studio' && <><span>Платена клиентска генерация</span><span>Кредити: {r.credits ?? 'Очаква сверяване'}</span><span>Разпределена себестойност: {money(r.actualCost)}</span><span>Отворен резерв: {money(r.reserved)}</span></>}
          {r.gmv != null && <span>GMV: {money(r.gmv)}</span>}
          <span>Сверяване: {r.reconcile ? 'Очаква' : 'Записано'}</span>
        </div>
        {stripeUrl(r.stripeRef) && <a href={stripeUrl(r.stripeRef)!} target="_blank" rel="noreferrer" className="mt-2 inline-block underline">Отвори в Stripe</a>}
        {r.documentId && <Link href={query({section:'documents',page:''})+'#document-'+r.documentId} className="ml-3 text-sm underline">Свързан финансов документ</Link>}
      </article>)}</div>
      <div className="flex items-center gap-4 text-sm">{page>1 && <Link href={query({page:String(page-1)})} className="underline">Предишна</Link>}
        <span>Страница {page} от {Math.max(1,Math.ceil(filtered.length/25))}</span>
        {page*25<filtered.length && <Link href={query({page:String(page+1)})} className="underline">Следваща</Link>}</div>
    </section>}
    <p className="text-xs text-muted">Източници · потвърдени Stripe регистри, Studio покупки и операции, рекламни кампании и комисионен журнал. Финансови документи се издават по отделния съществуващ процес.</p>
  </div>
}
