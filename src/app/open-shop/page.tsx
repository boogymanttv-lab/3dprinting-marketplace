'use client'

import { trackAnalytics } from '@/lib/analytics'
import { trackStripeCheckout } from '@/lib/analytics-checkout'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Field, Input, Textarea } from '@/components/ui/Input'
import { Button, ButtonLink } from '@/components/ui/Button'
import { createClient } from '@/lib/supabase/client'
import { slugify } from '@/lib/utils'
import { Suspense } from 'react'
import { LogoMark } from '@/components/LogoMark'

const COUNTDOWN = 30

function OpenShopForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const planId = searchParams.get('plan')
  const interval = (searchParams.get('interval') === 'yearly' ? 'yearly' : 'monthly') as 'monthly' | 'yearly'
  const cancelled = searchParams.get('cancelled') === '1'

  const [step, setStep] = useState(1)
  const [form, setForm] = useState({
    name: '', description: '', city: '', phone: '',
    company_name: '', eik: '', vat_number: '', company_address: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // 'idle' | 'counting' | 'done' | 'redirecting'
  const [successState, setSuccessState] = useState<'idle' | 'counting' | 'done' | 'redirecting'>('idle')
  const [countdown, setCountdown] = useState(COUNTDOWN)
  const [shopSlug, setShopSlug] = useState('')
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // Промо (линк за регистрация с безплатен период) — отваря магазин без Stripe
  const [promo, setPromo] = useState<{ planId: string; planName: string; days: number } | null>(null)
  const [promoChecked, setPromoChecked] = useState(false)

  // Който вече има магазин, няма какво да отваря — водим го към таблото
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data: shop } = await supabase.from('shops').select('id').eq('owner_id', user.id).maybeSingle()
      if (shop) router.replace('/dashboard')
    })
  }, [router])

  useEffect(() => {
    fetch('/api/promo/status')
      .then(r => r.json())
      .then(d => { if (d.promo) setPromo(d.promo) })
      .catch(() => {})
      .finally(() => setPromoChecked(true))
  }, [])

  // Redirect if no plan selected (и няма промо), or if we're bouncing back from a cancelled Stripe checkout
  useEffect(() => {
    if (!promoChecked) return
    if ((!planId && !promo) || cancelled) {
      router.replace(cancelled ? '/plans?cancelled=1' : '/plans')
    }
  }, [planId, cancelled, promo, promoChecked, router])

  // Cleanup timer on unmount
  useEffect(() => {
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [])

  if (!promoChecked || (!planId && !promo) || cancelled) {
    return null
  }

  const update = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }))


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setError('Въведи име на магазина.'); return }
    if (!form.city.trim()) { setError('Въведи град.'); return }
    if (!form.phone.trim()) { setError('Въведи телефон.'); return }

    setLoading(true)
    setError('')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) { router.push('/login?redirectTo=/open-shop'); return }

    // Промо → магазинът се създава на сървъра с избрания план за X дни, без Stripe
    if (promo) {
      try {
        const res = await fetch('/api/promo/open-shop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        const data = await res.json()
        if (!res.ok) {
          setError(data.error || 'Грешка при създаването.')
          setLoading(false)
          return
        }
        if (data.slug) trackAnalytics('shop_created', { method: 'promo' })
        setShopSlug(data.slug)
        setLoading(false)
        setSuccessState('counting')
        setCountdown(COUNTDOWN)
        timerRef.current = setInterval(() => {
          setCountdown(prev => {
            if (prev <= 1) {
              clearInterval(timerRef.current!)
              setSuccessState('done')
              return 0
            }
            return prev - 1
          })
        }, 1000)
      } catch {
        setError('Грешка при създаването.')
        setLoading(false)
      }
      return
    }

    const slug = slugify(form.name) + '-' + Math.random().toString(36).slice(2, 6)
    const isPaidPlan = planId !== 'free'

    // Платен план → изобщо не създаваме магазина още. Пращаме данните
    // към Stripe Checkout и магазинът се създава едва след успешно плащане
    // (webhook), за да няма никога "магазин на Free" зависнал след неуспешно плащане.
    if (isPaidPlan) {
      setSuccessState('redirecting')
      try {
        const res = await fetch('/api/stripe/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId,
            interval,
            shopDraft: {
              name: form.name,
              slug,
              description: form.description,
              city: form.city,
              phone: form.phone,
              company_name: form.company_name,
              eik: form.eik,
              vat_number: form.vat_number,
              company_address: form.company_address,
            },
          }),
        })
        const data = await res.json()
        if (res.ok && data.url) {
          trackStripeCheckout(data.sessionId, { checkout_type: 'subscription', items: [{ item_id: 'seller_subscription' }] })
          window.location.assign(data.url)
          return
        }
        setError(data.error || 'Грешка при свързване със Stripe.')
        setSuccessState('idle')
        setLoading(false)
      } catch {
        setError('Грешка при свързване със Stripe.')
        setSuccessState('idle')
        setLoading(false)
      }
      return
    }

    // Free план — създаваме магазина веднага, без Stripe
    const { error: shopError } = await supabase.from('shops').insert({
      owner_id: user.id,
      name: form.name,
      slug,
      description: form.description || null,
      city: form.city || null,
      phone: form.phone || null,
      company_name: form.company_name || null,
      eik: form.eik || null,
      vat_number: form.vat_number || null,
      company_address: form.company_address || null,
      plan_id: planId,
    })

    if (shopError) {
      setError('Грешка при създаването. Може би вече имаш магазин.')
      setLoading(false)
      return
    }

    trackAnalytics('shop_created', { method: 'free' })
    // Start success countdown
    setShopSlug(slug)
    setLoading(false)
    setSuccessState('counting')
    setCountdown(COUNTDOWN)

    timerRef.current = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current!)
          setSuccessState('done')
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  const planLabel: Record<string, string> = {
    free: 'Free', starter: 'Starter', pro: 'Pro', business: 'Business', unlimited: 'Unlimited'
  }

  const card = 'mx-auto max-w-lg px-4 py-16 text-center'

  // ── Redirecting to Stripe ─────────────────────────────────────────
  if (successState === 'redirecting') {
    return (
      <div className={card} role="status">
        <div className="mx-auto mb-6 size-14 animate-pulse"><LogoMark size={56} /></div>
        <h1 className="text-2xl font-semibold text-ink">Пренасочваме те към Stripe…</h1>
        <p className="mt-2 text-sm text-muted">Магазинът се създава автоматично след успешно плащане.</p>
      </div>
    )
  }

  // ── Success: counting ──────────────────────────────────────────────
  if (successState === 'counting') {
    const progress = ((COUNTDOWN - countdown) / COUNTDOWN) * 100
    const radius = 54
    const circumference = 2 * Math.PI * radius
    const dashOffset = circumference - (progress / 100) * circumference
    return (
      <div className={card} role="status" aria-live="polite">
        <div className="relative mb-8 inline-flex items-center justify-center">
          <svg width="140" height="140" className="-rotate-90" aria-hidden="true">
            <circle cx="70" cy="70" r={radius} fill="none" className="stroke-line" strokeWidth="8" />
            <circle cx="70" cy="70" r={radius} fill="none" className="stroke-gold" strokeWidth="8" strokeLinecap="round"
              strokeDasharray={circumference} strokeDashoffset={dashOffset} style={{ transition: 'stroke-dashoffset 1s linear' }} />
          </svg>
          <div className="absolute flex flex-col items-center">
            <span className="text-4xl font-semibold text-ink tabular-nums">{countdown}</span>
            <span className="text-xs text-muted">сек.</span>
          </div>
        </div>
        <h1 className="text-2xl font-semibold text-ink">Създаваме магазина ти…</h1>
        <p className="mt-2 text-sm text-muted">Настройваме профила, активираме плана и подготвяме всичко.</p>
        <ul className="mt-8 space-y-2.5 rounded-xl border border-line bg-white p-5 text-left">
          {[
            { done: countdown < 28, label: 'Профил на магазина създаден' },
            { done: countdown < 22, label: 'Активиране на плана' },
            { done: countdown < 14, label: 'Настройване на каталога' },
            { done: countdown < 6, label: 'Финална проверка' },
          ].map(item => (
            <li key={item.label} className="flex items-center gap-3 text-sm">
              <span aria-hidden="true" className={`inline-flex size-5 items-center justify-center rounded-full border text-xs font-semibold transition-colors ${item.done ? 'border-success/40 bg-success-soft text-success' : 'border-line-strong text-muted'}`}>{item.done ? '✓' : '·'}</span>
              <span className={item.done ? 'text-ink' : 'text-muted'}>{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  // ── Success: done ──────────────────────────────────────────────────
  if (successState === 'done') {
    return (
      <div className={card}>
        <div className="mx-auto mb-6 inline-flex size-20 items-center justify-center rounded-full border border-success/30 bg-success-soft text-4xl text-success" aria-hidden="true">✓</div>
        <h1 className="text-2xl font-semibold text-ink">Магазинът е създаден</h1>
        <p className="mt-2 mb-8 text-sm text-muted">Добре дошъл в <strong className="font-medium text-ink">{form.name}</strong>. Вече можеш да добавяш обяви и да приемаш поръчки.</p>
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <ButtonLink href="/dashboard/listings/new" size="lg">Добави първа обява</ButtonLink>
          <ButtonLink href="/dashboard" variant="secondary" size="lg">Към таблото</ButtonLink>
          {shopSlug && <ButtonLink href={`/stores/${shopSlug}`} variant="ghost" size="lg">Към магазина</ButtonLink>}
        </div>
      </div>
    )
  }

  // ── Form ───────────────────────────────────────────────────────────
  const steps = [
    { n: 1, label: planLabel[promo?.planId ?? planId ?? ''] ?? 'План' },
    { n: 2, label: 'Основна информация' },
    { n: 3, label: 'Фирмени данни' },
  ]
  return (
    <div className="mx-auto max-w-xl px-4 py-10 md:py-14">
      <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-ink">Отвори магазин</h1>
      <p className="mt-1 text-[15px] text-muted">Попълни данните и започни да продаваш.</p>

      {promo && (
        <p className="mt-6 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-ink">
          Имаш <strong className="font-medium">{promo.days} дни безплатно</strong> на план <strong className="font-medium">{promo.planName}</strong> — без карта и без абонамент.
          След този период магазинът преминава на Free (обявите над лимита се скриват, не се трият).
        </p>
      )}

      <ol className="my-8 flex items-center" aria-label="Стъпки">
        {steps.map((st, i) => {
          const realStep = step + 1
          const done = st.n < realStep
          const active = st.n === realStep
          return (
            <li key={st.n} className="flex flex-1 items-center last:flex-none" aria-current={active ? 'step' : undefined}>
              <span className="flex flex-col items-center">
                <span className={`inline-flex size-8 items-center justify-center rounded-full border text-sm font-semibold ${done ? 'border-ink bg-ink text-white' : active ? 'border-ink bg-white text-ink' : 'border-line-strong text-muted'}`}>{done ? '✓' : st.n}</span>
                <span className={`mt-1 hidden text-xs whitespace-nowrap sm:block ${active ? 'text-ink' : 'text-muted'}`}>{st.label}</span>
              </span>
              {i < 2 && <span aria-hidden="true" className={`mx-2 mb-4 h-px flex-1 ${done ? 'bg-ink' : 'bg-line'}`} />}
            </li>
          )
        })}
      </ol>

      <form onSubmit={handleSubmit} className="rounded-xl border border-line bg-white p-6 md:p-8">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-ink">Основна информация</h2>
            <Field label="Име на магазина" required>{f => <Input {...f} value={form.name} onChange={update('name')} placeholder="напр. PrintShop BG" required />}</Field>
            <Field label="Описание">{f => <Textarea {...f} rows={3} maxLength={450} value={form.description} onChange={update('description')} placeholder="Разкажи на купувачите какво предлагаш." />}</Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Град" required>{f => <Input {...f} value={form.city} onChange={update('city')} placeholder="София" required />}</Field>
              <Field label="Телефон" required>{f => <Input {...f} type="tel" value={form.phone} onChange={update('phone')} placeholder="+359…" required />}</Field>
            </div>
            {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
            <div className="flex gap-3 pt-2">
              <ButtonLink href="/plans" variant="secondary" size="lg" className="flex-1">Смени план</ButtonLink>
              <Button type="button" size="lg" className="flex-[2]" onClick={() => {
                if (!form.name.trim()) { setError('Въведи име на магазина.'); return }
                if (!form.city.trim()) { setError('Въведи град.'); return }
                if (!form.phone.trim()) { setError('Въведи телефон.'); return }
                setError(''); setStep(2)
              }}>Продължи</Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-ink">Фирмени данни</h2>
              <p className="mt-1 text-[13px] text-muted">Попълни само ако издаваш фактури. Може да пропуснеш.</p>
            </div>
            <Field label="Фирма">{f => <Input {...f} value={form.company_name} onChange={update('company_name')} placeholder="ЕООД / АД / ЕТ" />}</Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ЕИК / Булстат">{f => <Input {...f} value={form.eik} onChange={update('eik')} placeholder="123456789" />}</Field>
              <Field label="ДДС номер">{f => <Input {...f} value={form.vat_number} onChange={update('vat_number')} placeholder="BG123456789" />}</Field>
            </div>
            {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setStep(1)}>Назад</Button>
              <Button type="submit" size="lg" className="flex-[2]" loading={loading}>{loading ? 'Създаване…' : 'Създай магазин'}</Button>
            </div>
          </div>
        )}
      </form>
    </div>
  )
}

export default function OpenShopPage() {
  return <Suspense><OpenShopForm /></Suspense>
}
