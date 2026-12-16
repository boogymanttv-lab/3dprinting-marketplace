'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export interface AdminPlanRow {
  id: string
  name: string
  price_monthly: number
  price_yearly: number
  max_listings: number | null
  description: string | null
  features: string[]
  has_stripe_monthly: boolean
  has_stripe_yearly: boolean
  shops: number
}

interface Draft {
  name: string
  price_monthly: string
  price_yearly: string
  max_listings: string
  description: string
  features: string
  apply_limit: boolean
}

function toDraft(p: AdminPlanRow): Draft {
  return {
    name: p.name,
    price_monthly: String(p.price_monthly),
    price_yearly: String(p.price_yearly),
    max_listings: p.max_listings === null ? '' : String(p.max_listings),
    description: p.description ?? '',
    features: p.features.join('\n'),
    apply_limit: false,
  }
}

export function PlansAdmin({ plans }: { plans: AdminPlanRow[] }) {
  const router = useRouter()
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(plans.map(p => [p.id, toDraft(p)])))
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ id: string; ok: boolean; text: string } | null>(null)

  const inputStyle = { background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }

  function set(id: string, patch: Partial<Draft>) {
    setDrafts(d => ({ ...d, [id]: { ...d[id], ...patch } }))
  }

  async function save(p: AdminPlanRow) {
    const d = drafts[p.id]
    const priceChanged = Number(d.price_monthly) !== p.price_monthly || Number(d.price_yearly) !== p.price_yearly
    if (priceChanged && p.id !== 'free' &&
      !confirm('Смяна на цената създава нова цена в Stripe. Новите абонати ще плащат новата, текущите остават на старата. Продължаваш ли?')) return

    setBusy(p.id); setMsg(null)
    const res = await fetch('/api/admin/plans', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: p.id, ...d }),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) { setMsg({ id: p.id, ok: false, text: data.error || 'Грешка при запис.' }); return }
    const extra = [
      data.newStripePrice ? 'създадена е нова цена в Stripe' : '',
      data.affected ? `скрити обяви в ${data.affected} магазина (собствениците са уведомени)` : '',
    ].filter(Boolean).join(', ')
    setMsg({ id: p.id, ok: true, text: `Запазено${extra ? ` — ${extra}` : ''}.` })
    router.refresh()
  }

  return (
    <>
    <p role="note" className="mb-4 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-ink">
      Това са <strong>наследените (legacy) планове</strong> — историческите права на съществуващите магазини. Предлаганите планове (Free 3, Build 10, Build Pro 25, Business без лимит)
      се определят в каталога на кода и в таблицата с офертите, а не тук. Промяна на лимит тук скрива обяви веднага в засегнатите магазини.
    </p>
    <div className="grid md:grid-cols-2 gap-4">
      {plans.map(p => {
        const d = drafts[p.id]
        const isFree = p.id === 'free'
        const newMax = d.max_listings.trim() === '' ? null : parseInt(d.max_listings, 10)
        const lowered = newMax !== null && (p.max_listings === null || newMax < p.max_listings)
        return (
          <div key={p.id} className="rounded-2xl border p-5 space-y-3 bg-white border-line">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold">{p.name} <span className="text-xs font-normal text-muted">({p.id})</span></p>
              <span className="text-xs px-2.5 py-1 rounded-full bg-subtle text-muted">
                {p.shops} {p.shops === 1 ? 'магазин' : 'магазина'}
              </span>
            </div>

            <label className="block text-xs text-muted">
              <span className="block mb-1">Име</span>
              <input value={d.name} onChange={e => set(p.id, { name: e.target.value })} maxLength={40}
                className="w-full text-sm px-3 py-2 rounded-lg outline-none bg-subtle border border-line text-ink" />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block text-xs text-muted">
                <span className="block mb-1">Месечно (€)</span>
                <input value={d.price_monthly} onChange={e => set(p.id, { price_monthly: e.target.value })} disabled={isFree}
                  inputMode="decimal" className="w-full text-sm px-3 py-2 rounded-lg outline-none" style={{ ...inputStyle, opacity: isFree ? 0.5 : 1 }} />
              </label>
              <label className="block text-xs text-muted">
                <span className="block mb-1">Годишно (€)</span>
                <input value={d.price_yearly} onChange={e => set(p.id, { price_yearly: e.target.value })} disabled={isFree}
                  inputMode="decimal" className="w-full text-sm px-3 py-2 rounded-lg outline-none" style={{ ...inputStyle, opacity: isFree ? 0.5 : 1 }} />
              </label>
              <label className="block text-xs text-muted">
                <span className="block mb-1">Макс. обяви</span>
                <input value={d.max_listings} onChange={e => set(p.id, { max_listings: e.target.value })}
                  inputMode="numeric" placeholder="∞" className="w-full text-sm px-3 py-2 rounded-lg outline-none bg-subtle border border-line text-ink" />
              </label>
            </div>
            <p className="text-xs text-muted">Празно поле за обяви = без лимит.</p>

            {!isFree && (!p.has_stripe_monthly || !p.has_stripe_yearly) && (
              <p className="text-xs text-warning">
                Няма Stripe цена за {[!p.has_stripe_monthly && 'месечно', !p.has_stripe_yearly && 'годишно'].filter(Boolean).join(' и ')} —
                натисни Запази, за да се създаде.
              </p>
            )}

            <label className="block text-xs text-muted">
              <span className="block mb-1">Кратко описание</span>
              <input value={d.description} onChange={e => set(p.id, { description: e.target.value })} maxLength={200}
                className="w-full text-sm px-3 py-2 rounded-lg outline-none bg-subtle border border-line text-ink" />
            </label>

            <label className="block text-xs text-muted">
              <span className="block mb-1">Предимства (по едно на ред)</span>
              <textarea value={d.features} onChange={e => set(p.id, { features: e.target.value })} rows={4}
                className="w-full text-sm px-3 py-2 rounded-lg outline-none resize-y bg-subtle border border-line text-ink" />
            </label>

            {lowered && p.shops > 0 && (
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input type="checkbox" className="accent-orange-500 mt-0.5" checked={d.apply_limit}
                  onChange={e => set(p.id, { apply_limit: e.target.checked })} />
                <span>Приложи новия лимит веднага: обявите над лимита в магазините на този план се скриват (не се трият) и собствениците получават имейл.
                  Иначе важи само за нови и активирани обяви.</span>
              </label>
            )}

            {msg?.id === p.id && (
              <p className="text-xs" style={{ color: msg.ok ? 'var(--green)' : 'var(--danger)' }}>{msg.text}</p>
            )}

            <button onClick={() => save(p)} disabled={busy !== null}
              className="text-sm font-bold px-5 py-2.5 rounded-xl"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: busy && busy !== p.id ? 0.5 : 1, cursor: 'pointer' }}>
              {busy === p.id ? 'Запис...' : 'Запази'}
            </button>
          </div>
        )
      })}
    </div>
    </>
  )
}
