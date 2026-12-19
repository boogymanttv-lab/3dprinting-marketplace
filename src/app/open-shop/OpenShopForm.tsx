'use client'

import { trackAnalytics } from '@/lib/analytics'

import { useState, useEffect, useRef } from 'react'
import { safeInternalPath, NEW_LISTING_PATH } from '@/lib/safe-redirect'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Field, Input, Textarea } from '@/components/ui/Input'
import { Button, ButtonLink } from '@/components/ui/Button'
import { createClient } from '@/lib/supabase/client'
import { slugify } from '@/lib/utils'
import { Suspense } from 'react'
import { LogoMark } from '@/components/LogoMark'
import { catalogPlan, isPaidPlanId, planPriceLabel } from '@/lib/plans/catalog'

function OpenShopForm({ purchasable }: { purchasable: string[] }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const planId = searchParams.get('plan')
  const paidChoice = isPaidPlanId(planId) ? planId : null
  const selectedPlan = catalogPlan(planId)
  const cancelled = searchParams.get('cancelled') === '1'
  // Where to go after the shop exists: the first listing when the visitor came from "Нова обява".
  const nextPath = safeInternalPath(searchParams.get('next'), NEW_LISTING_PATH)

  const [step, setStep] = useState(1)
  const [form, setForm] = useState({
    name: '', description: '', city: '', phone: '',
    company_name: '', eik: '', vat_number: '', company_address: '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // 'idle' | 'done' | 'redirecting' — 'done' is set only after the backend confirmed the shop exists.
  const [successState, setSuccessState] = useState<'idle' | 'done' | 'redirecting'>('idle')
  const [shopSlug, setShopSlug] = useState('')
  const [createdShopId, setCreatedShopId] = useState<string | null>(null)
  const submitting = useRef(false)

  // Промо (линк за регистрация с безплатен период) — отваря магазин без Stripe
  const [promo, setPromo] = useState<{ planId: string; planName: string; days: number } | null>(null)
  const [promoChecked, setPromoChecked] = useState(false)

  // Който вече има магазин, няма какво да отваря — водим го към таблото
  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data: shop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
      if (shop) router.replace(paidChoice ? `/dashboard/subscription?plan=${paidChoice}` : '/dashboard')
    })
  }, [router, paidChoice])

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

  if (!promoChecked || (!planId && !promo) || cancelled) {
    return null
  }

  const update = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }))

  async function beginCheckout(shopId: string) {
    if (!paidChoice) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/stripe/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: paidChoice, interval: 'monthly', shopId }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) throw new Error(data.error || 'Плащането не може да започне. Опитай отново.')
      setSuccessState('redirecting')
      window.location.assign(data.url)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Плащането не може да започне. Опитай отново.')
      setLoading(false)
      submitting.current = false
    }
  }


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting.current) return // protects against a double click creating two shops
    if (paidChoice && !purchasable.includes(paidChoice)) { setError('Този план в момента не е достъпен за покупка.'); return }
    if (!form.name.trim()) { setError('Въведи име на магазина.'); return }
    if (!form.city.trim()) { setError('Въведи град.'); return }
    if (!form.phone.trim()) { setError('Въведи телефон.'); return }

    submitting.current = true
    setLoading(true)
    setError('')
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      submitting.current = false
      setLoading(false)
      const target = '/open-shop' + (searchParams.toString() ? '?' + searchParams.toString() : '')
      router.push('/login?redirectTo=' + encodeURIComponent(target))
      return
    }

    // A previous submit may have succeeded even if its response was interrupted.
    const { data: existing, error: existingError } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
    if (existingError) {
      setError('Не успяхме да проверим магазина. Опитай отново.')
      submitting.current = false; setLoading(false); return
    }
    if (existing) {
      router.replace(paidChoice ? `/dashboard/subscription?plan=${paidChoice}` : '/dashboard')
      return
    }

    // Промо → магазинът се създава на сървъра с избрания план за X дни, без Stripe
    if (promo && !paidChoice) {
      try {
        const res = await fetch('/api/promo/open-shop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        const data = await res.json()
        if (!res.ok) {
          setError(data.error || 'Грешка при създаването.')
          submitting.current = false
          setLoading(false)
          return
        }
        if (data.slug) trackAnalytics('shop_created', { method: 'promo' })
        setShopSlug(data.slug)
        setLoading(false)
        setSuccessState('done')
      } catch {
        setError('Грешка при създаването.')
        submitting.current = false
        setLoading(false)
      }
      return
    }

    const slug = slugify(form.name) + '-' + crypto.randomUUID().slice(0, 8)

    // 005H: the shop is always created first (on Free: 0 EUR, 3 listings). A paid plan is then bought for the existing shop, exactly as in
    // Live; an abandoned payment simply leaves a working Free shop.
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
      plan_id: 'free',
    })

    if (shopError) {
      const { data: existingShop } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
      if (existingShop) {
        router.replace(paidChoice ? `/dashboard/subscription?plan=${paidChoice}` : '/dashboard')
        return
      }
      setError('Магазинът не беше създаден. Може би вече имаш магазин или името е заето. Опитай отново.')
      submitting.current = false
      setLoading(false)
      return
    }

    trackAnalytics('shop_created', { method: 'free' })
    setShopSlug(slug)
    if (paidChoice) {
      // Resolve the owned shop after creation. A payment retry never inserts another shop.
      const { data: shop, error: lookupError } = await supabase.from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
      setSuccessState('done')
      if (lookupError || !shop) {
        setError('Магазинът е създаден. Продължи от управлението на абонамента.')
        setLoading(false)
        return
      }
      setCreatedShopId(shop.id)
      await beginCheckout(shop.id)
      return
    }
    setLoading(false)
    setSuccessState('done')
  }

  const planLabel: Record<string, string> = {
    free: 'Free', build: 'Build', pro: 'Build Pro', business: 'Business'
  }

  const card = 'mx-auto max-w-lg px-4 py-16 text-center'

  if (paidChoice && !purchasable.includes(paidChoice)) {
    return <div className={card}><p role="alert" className="text-muted">Този план в момента не е достъпен за покупка.</p>
      <ButtonLink href="/plans" variant="secondary" size="lg">Към плановете</ButtonLink></div>
  }

  // ── Redirecting to Stripe ─────────────────────────────────────────
  if (successState === 'redirecting') {
    return (
      <div className={card} role="status">
        <div className="mx-auto mb-6 size-14 animate-pulse"><LogoMark size={56} /></div>
        <h1 className="text-2xl font-semibold text-ink">Пренасочваме те към Stripe…</h1>
        <p className="mt-2 text-sm text-muted">Платеният план се активира след потвърдено плащане.</p>
      </div>
    )
  }

  // ── Success: shown only after the shop was really created ───────────
  if (successState === 'done') {
    return (
      <div className={card} role="status">
        <div className="mx-auto mb-6 inline-flex size-20 items-center justify-center rounded-full border border-success/30 bg-success-soft text-4xl text-success" aria-hidden="true">✓</div>
        <h1 className="text-2xl font-semibold text-ink">Твоят магазин е готов!</h1>
        <p className="mt-2 mb-8 text-sm text-muted"><strong className="font-medium text-ink">{form.name}</strong> е създаден{paidChoice ? ' на план Free' : ''}. {paidChoice ? `Остава да активираш план ${planLabel[paidChoice] ?? ''}.` : 'Добави първата обява и започни да приемаш поръчки.'}</p>
        {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          {paidChoice
            ? createdShopId
              ? <Button type="button" size="lg" loading={loading} onClick={() => void beginCheckout(createdShopId)}>Продължи към плащане</Button>
              : <ButtonLink href={`/dashboard/subscription?plan=${paidChoice}`} size="lg">Към управлението на плана</ButtonLink>
            : <ButtonLink href={nextPath} size="lg">Добави първата си обява</ButtonLink>}
          <ButtonLink href="/dashboard" variant="secondary" size="lg">Към бизнес панела</ButtonLink>
        </div>
        {shopSlug && <p className="mt-6 text-xs text-muted">Публичен адрес: <Link href={`/stores/${shopSlug}`} className="underline underline-offset-2">/stores/{shopSlug}</Link></p>}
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
      {selectedPlan && <p className="mt-3 text-sm text-muted">Избран план <strong className="text-ink">{selectedPlan.name}</strong> · {planPriceLabel(selectedPlan)}{paidChoice ? ' / месец' : ''}</p>}

      {promo && !paidChoice && (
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
              <Button type="submit" size="lg" className="flex-[2]" loading={loading}>{loading ? 'Изчакай…' : paidChoice ? 'Създай магазин и продължи към плащане' : 'Създай магазин'}</Button>
            </div>
          </div>
        )}
      </form>
    </div>
  )
}

export default function OpenShopPage({ purchasable }: { purchasable: string[] }) {
  return <Suspense><OpenShopForm purchasable={purchasable} /></Suspense>
}
