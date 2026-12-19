'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CreditCard, ExternalLink, RefreshCw } from 'lucide-react'
import type { ConnectState } from '@/lib/billing/connect-status'
import { buttonClass } from '@/components/ui/Button'

type Status = { state: ConnectState; message: string; hasAccount: boolean; canStart: boolean; canOpenDashboard: boolean }

/** All seller surfaces use the same authenticated Connect endpoint and actions. */
export function SellerCardPayments({ id, setup = false }: { id?: string; setup?: boolean }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/stripe/connect/status', { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const data = await response.json() as Status
      if (!data.state) throw new Error()
      setStatus(data)
      setError('')
    } catch { setError('Не можем да проверим картовите плащания в момента.') }
  }, [])
  useEffect(() => {
    let active = true
    fetch('/api/stripe/connect/status', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const data = await response.json() as Status
        if (!data.state) throw new Error()
        if (active) setStatus(data)
      })
      .catch(() => { if (active) setError('Не можем да проверим картовите плащания в момента.') })
    return () => { active = false }
  }, [])

  async function act(action: 'onboard' | 'dashboard') {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/stripe/connect/' + action + (setup && action === 'onboard' ? '?setup=1' : ''), { method: 'POST' })
      const data = await response.json()
      if (!response.ok || !data.url) throw new Error(data.error || 'Действието не е изпълнено.')
      window.location.assign(data.url)
    } catch (e) { setError(e instanceof Error ? e.message : 'Опитай отново.') }
    finally { setBusy(false) }
  }

  const state = status?.state
  const title = state === 'enabled' ? 'Картовите плащания са активирани'
    : state === 'not_connected' ? 'Активирай плащания с карта'
      : state === 'onboarding_incomplete' || state === 'info_required' ? 'Довърши настройката'
        : state === 'verification_pending' ? 'Верификацията е в процес' : 'Плащания с карта'
  return <section id={id} aria-label="Плащания с карта" className="rounded-xl border border-line bg-white p-5">
    <div className="flex items-start gap-3">
      <span className="rounded-lg bg-gold-soft p-2 text-gold">{state === 'enabled' ? <CheckCircle2 size={20} /> : <CreditCard size={20} />}</span>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-muted">{state === 'not_connected'
          ? 'Позволи на клиентите да плащат с карта и получавай плащанията директно чрез Stripe.'
          : status?.message ?? (error ? 'Статусът не е наличен.' : 'Проверяваме състоянието…')}</p>
        <p className="mt-2 text-xs text-muted">10% платформена комисиона при картово плащане. Stripe начислява отделни такси. 0% при наложен платеж.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {status?.canStart && <button type="button" disabled={busy} onClick={() => void act('onboard')} className={buttonClass('primary', 'sm')}>
            {state === 'not_connected' ? 'Активирай плащания с карта' : 'Продължи настройката'}</button>}
          {state === 'enabled' && status?.canOpenDashboard && <button type="button" disabled={busy} onClick={() => void act('dashboard')} className={buttonClass('secondary', 'sm')}>
            <ExternalLink size={15} /> Управление на плащанията</button>}
          {(state === 'verification_pending' || state === 'config_error' || error) && <button type="button" disabled={busy} onClick={() => void load()} className={buttonClass('secondary', 'sm')}>
            <RefreshCw size={15} /> Провери статуса</button>}
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </div>
    </div>
  </section>
}
