'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { SellerStatusPanel } from './SellerStatusPanel'
import { SellerCardPayments } from '@/components/dashboard/SellerCardPayments'
import { createClient } from '@/lib/supabase/client'
import { compressImage } from '@/lib/image-compress'
import { syncShopCaches } from '@/lib/client-cache-sync'
import { catalogPlan, isPaidPlanId, planPriceLabel } from '@/lib/plans/catalog'
import { buttonClass } from '@/components/ui/Button'

type Shop = { id: string; name: string; description: string | null; logo_url: string | null; banner_url: string | null }
const titles = ['Тип и декларация', 'Персонализиране', 'Картови плащания', 'Завършване']

export function SellerSetup({ shop, initialPlan, purchasable, returned }: {
  shop: Shop; initialPlan: string | null; purchasable: string[]; returned: boolean
}) {
  const router = useRouter()
  const key = 'printingbg-shop-setup/' + shop.id
  const [step, setStep] = useState<number | null>(null)
  const [plan, setPlan] = useState<string | null>(initialPlan)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<boolean | null>(null)
  const [description, setDescription] = useState(shop.description ?? '')
  const [images, setImages] = useState({ logo: shop.logo_url, banner: shop.banner_url })
  useEffect(() => {
    let active = true
    fetch('/api/seller/status', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then(d => { if (active && d?.shopId === shop.id) setPending(d.onboardingPending === true) })
      .catch(() => {})
    return () => { active = false }
  }, [shop.id])
  useEffect(() => {
    let saved: { step?: number; plan?: string | null } = {}
    try { saved = JSON.parse(localStorage.getItem(key) ?? '{}') } catch { /* start at the first remaining step */ }
    const n = returned ? 2 : Number.isInteger(saved.step) && saved.step! >= 0 && saved.step! <= 3 ? saved.step! : 0
    const chosen = initialPlan ?? (isPaidPlanId(saved.plan) && purchasable.includes(saved.plan) ? saved.plan : null)
    queueMicrotask(() => {
      setPlan(chosen); setStep(n)
      try { localStorage.setItem(key, JSON.stringify({ step: n, plan: chosen })) } catch { /* storage unavailable */ }
    })
  }, [key, initialPlan, purchasable, returned])
  function go(n: number) {
    setStep(n); setError('')
    try { localStorage.setItem(key, JSON.stringify({ step: n, plan })) } catch { /* storage unavailable */ }
  }
  async function upload(kind: 'logo' | 'banner', file: File, unique: string) {
    setBusy(true); setError('')
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error()
      const db = createClient()
      const { data: { user } } = await db.auth.getUser()
      if (!user) throw new Error()
      const image = await compressImage(file)
      const path = user.id + '/' + kind + '-' + unique + '.' + image.name.split('.').pop()
      const { error: uploadError } = await db.storage.from('shop-images').upload(path, image)
      if (uploadError) throw new Error()
      const url = db.storage.from('shop-images').getPublicUrl(path).data.publicUrl
      const { error: saveError } = await db.from('shops').update({ [kind === 'logo' ? 'logo_url' : 'banner_url']: url }).eq('id', shop.id)
      if (saveError) throw new Error()
      setImages(v => ({ ...v, [kind]: url })); await syncShopCaches()
    } catch { setError('Снимката не беше запазена. Използвай JPG, PNG или WebP до 5 MB.') }
    finally { setBusy(false) }
  }
  async function saveDescription() {
    setBusy(true); setError('')
    try {
      const { error: e } = await createClient().from('shops').update({ description: description.trim() || null }).eq('id', shop.id)
      if (e) throw new Error()
      await syncShopCaches(); go(2)
    } catch { setError('Описанието не беше запазено.') } finally { setBusy(false) }
  }
  async function checkout() {
    if (!isPaidPlanId(plan) || !purchasable.includes(plan)) return
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/stripe/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: plan, interval: 'monthly', shopId: shop.id }) })
      const data = await r.json()
      if (!r.ok || !data.url) throw new Error()
      window.location.assign(data.url)
    } catch { setError('Плащането не започна. Можеш да опиташ отново от управлението на абонамента.') }
    finally { setBusy(false) }
  }
  async function publish() {
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/seller/onboarding/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId: shop.id }) })
      if (!r.ok) throw new Error()
      setPending(false)
      await syncShopCaches()
    } catch { setError('За публикуване попълни типа, необходимите данни и потвърди актуалната декларация.'); go(0) }
    finally { setBusy(false) }
  }
  const primary = buttonClass('primary', 'md'), secondary = buttonClass('secondary', 'md')
  const selected = catalogPlan(plan)
  if (step === null) return <p role="status">Зареждане…</p>
  return <main className="mx-auto max-w-3xl space-y-5">
    <header><p className="text-sm text-muted">{shop.name} · Настройка на магазина</p>
      <h1 className="text-2xl font-semibold text-ink">Завърши настройката</h1></header>
    <ol className="grid gap-2 sm:grid-cols-4" aria-label="Стъпки">
      {titles.map((title, i) => <li key={title}><button type="button" onClick={() => go(i)} aria-current={step === i ? 'step' : undefined}
        className={'w-full rounded-lg border p-2 text-left text-xs ' + (step === i ? 'border-gold bg-gold-soft text-ink' : 'border-line bg-white text-muted')}>{i + 3}. {title}</button></li>)}
    </ol>
    {step === 0 && <><SellerStatusPanel />{pending && <p className="text-sm text-muted">Магазинът е чернова до потвърждаване на декларацията.</p>}
      <div className="flex flex-wrap gap-3"><button className={primary} onClick={() => go(1)}>Продължи</button>
      {pending === false && <button className={secondary} onClick={() => go(1)}>Пропусни засега</button>}</div></>}
    {step === 1 && <section className="space-y-4 rounded-xl border border-line bg-white p-5">
      <h2 className="font-semibold text-ink">Персонализирай магазина</h2>
      {(['logo', 'banner'] as const).map(kind => <label key={kind} className="block text-sm text-ink">{kind === 'logo' ? 'Лого' : 'Банер'}
        {images[kind] && <span className="ml-2 text-muted">· Запазено</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="mt-1 block w-full text-sm"
          onChange={e => { const f = e.target.files?.[0]; if (f) void upload(kind, f, crypto.randomUUID()); e.target.value = '' }} /></label>)}
      <label className="block text-sm text-ink">Описание<textarea className="mt-1 w-full rounded-lg border border-line p-3" rows={4} maxLength={450}
        value={description} onChange={e => setDescription(e.target.value)} /></label>
      <div className="flex flex-wrap gap-3"><button className={primary} disabled={busy} onClick={() => void saveDescription()}>Запази и продължи</button>
        <button className={secondary} disabled={busy} onClick={() => go(2)}>Пропусни засега</button></div>
    </section>}
    {step === 2 && <><p className="text-sm text-muted">Stripe Connect приема картови поръчки за магазина. Абонаментът се управлява отделно.</p>
      <SellerCardPayments setup /><div className="flex flex-wrap gap-3"><button className={primary} onClick={() => go(3)}>Продължи</button>
        <button className={secondary} onClick={() => go(3)}>Пропусни засега</button></div></>}
    {step === 3 && <section className="space-y-3 rounded-xl border border-line bg-white p-5">
      <h2 className="font-semibold text-ink">Готов за първата обява</h2>
      {selected && selected.priceCents > 0 && <><p className="text-sm text-muted">Избран план {selected.name} · {planPriceLabel(selected)} / месец. Активира се след потвърдено плащане.</p>
        {purchasable.includes(selected.id) && <button className={secondary} disabled={busy} onClick={() => void checkout()}>Към плащане на абонамента</button>}</>}
      {pending && <><p className="text-sm text-muted">Магазинът още е чернова. Потвърди декларацията, за да го публикуваш.</p>
        <button className={secondary} onClick={() => go(0)}>Към декларацията</button>
        <button className={primary} disabled={busy} onClick={() => void publish()}>Публикувай магазина</button></>}
      <div className="flex flex-wrap gap-3">{pending === false && <button className={primary} onClick={() => { go(3); router.push('/dashboard/listings/new') }}>Създай първа обява</button>}
        <Link className={secondary} href="/dashboard">Към общия преглед</Link></div>
    </section>}
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
  </main>
}
