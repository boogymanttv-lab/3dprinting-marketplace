'use client'

import { trackAnalytics } from '@/lib/analytics'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { X, Plus, Check } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button, ButtonLink } from '@/components/ui/Button'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { FormSection } from '@/components/listings/FormSection'
import { Choice } from '@/components/checkout/DeliveryFields'
import { MATERIAL_LABELS, type MaterialType } from '@/types'
import { compressImage } from '@/lib/image-compress'

interface Category { id: string; name: string; slug: string; parent_id: string | null; icon: string | null }

export default function NewListingPage() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [categories, setCategories] = useState<Category[]>([])
  const [selectedParent, setSelectedParent] = useState('')
  const [images, setImages] = useState<File[]>([])
  const [previews, setPreviews] = useState<string[]>([])
  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    title: '',
    description: '',
    price: '',
    quantity: '1',
    condition: 'new' as 'new' | 'used' | 'refurbished',
    material: '' as MaterialType | '',
    category_id: '',
    city: '',
    tags: '',
  })

  // Why can't this account publish? Resolved on load so the reason is shown before the form is filled in.
  const [gate, setGate] = useState<{ title: string; text: string; href?: string; action?: string } | null>(null)
  useEffect(() => {
    const supabase = createClient()
    let cancelled = false
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.replace('/login?redirectTo=%2Fdashboard%2Flistings%2Fnew'); return }
      const { data: shop } = await supabase.from('shops').select('id, is_active, admin_suspended, billing_live_plan_id, plan:plans(max_listings)').eq('owner_id', user.id).maybeSingle()
      if (cancelled) return
      if (!shop) { router.replace('/open-shop?plan=free&next=%2Fdashboard%2Flistings%2Fnew'); return }
      if (shop.admin_suspended || shop.is_active === false) {
        setGate({ title: 'Магазинът е ограничен', text: 'Магазинът ти е спрян или деактивиран и не може да публикува нови обяви. Свържи се с поддръжката или го активирай от настройките.', href: '/dashboard/settings', action: 'Към настройките' })
        return
      }
      const planData = Array.isArray(shop.plan) ? shop.plan[0] : shop.plan
      let max = (planData as { max_listings: number | null } | null)?.max_listings ?? null
      if (shop.billing_live_plan_id) {
        const cap = await supabase.rpc('live_listing_cap', { p_shop: shop.id }).single()
        if (!cap.error) max = (cap.data as { max_listings: number | null }).max_listings
      }
      if (max === null) return
      const { count } = await supabase.from('listings').select('*', { count: 'exact', head: true }).eq('shop_id', shop.id).eq('is_active', true).eq('is_request_order', false)
      if (!cancelled && (count ?? 0) >= max) {
        setGate({ title: `Достигнат лимит: ${max} активни обяви`, text: 'Планът ти позволява само толкова активни обяви. Архивирай или скрий стара обява, или разгледай плановете.', href: '/plans', action: 'Виж плановете' })
      }
    })()
    return () => { cancelled = true }
  }, [router])

  useEffect(() => {
    const supabase = createClient()
    supabase.from('categories').select('*').order('sort_order').then(({ data }) => {
      setCategories(data ?? [])
    })
  }, [])

  const parentCats = categories.filter(c => !c.parent_id)
  const subCats = categories.filter(c => c.parent_id === selectedParent)

  const update = (field: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [field]: e.target.value }))

  async function handleFiles(files: FileList | null) {
    if (!files) return
    const newFiles = Array.from(files).slice(0, 6 - images.length)
    const compressed = await Promise.all(newFiles.map(compressImage))
    setImages(prev => [...prev, ...compressed])
    compressed.forEach(file => {
      const reader = new FileReader()
      reader.onload = e => setPreviews(prev => [...prev, e.target?.result as string])
      reader.readAsDataURL(file)
    })
  }

  function removeImage(i: number) {
    setImages(prev => prev.filter((_, idx) => idx !== i))
    setPreviews(prev => prev.filter((_, idx) => idx !== i))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!form.title || !form.price) { setError('Заглавие и цена са задължителни.'); return }
    if (parseFloat(form.price) <= 0) { setError('Цената трябва да е над 0.'); return }

    setLoading(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login'); return }

    const { data: shop } = await supabase
      .from('shops')
      .select('*, plan:plans(max_listings)')
      .eq('owner_id', user.id)
      .maybeSingle()

    if (!shop) { setError('Нямаш магазин. Първо отвори магазин.'); setLoading(false); return }

    // Check listing limit
    const planData = Array.isArray(shop.plan) ? shop.plan[0] : shop.plan
    let maxListings = (planData as { max_listings: number | null } | null)?.max_listings
    if (shop.billing_live_plan_id) {
      const cap = await supabase.rpc('live_listing_cap', { p_shop: shop.id }).single()
      if (cap.error) { setError('Лимитът е недостъпен.'); setLoading(false); return }
      maxListings = (cap.data as { max_listings: number | null }).max_listings
    }
    if (maxListings !== null && maxListings !== undefined) {
      const { count } = await supabase
        .from('listings')
        .select('*', { count: 'exact', head: true })
        .eq('shop_id', shop.id)
        .eq('is_active', true)
        .eq('is_request_order', false)

      if ((count ?? 0) >= maxListings) {
        setError(`Достигна лимита от ${maxListings} обяви за твоя план. Надгради от Абонамент.`)
        setLoading(false)
        return
      }
    }

    // Upload images to Supabase Storage
    setUploading(true)
    const imageUrls: string[] = []

    for (const file of images) {
      const ext = file.name.split('.').pop()
      const path = `listings/${shop.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
      const { error: uploadError } = await supabase.storage
        .from('listing-images')
        .upload(path, file, { cacheControl: '3600', upsert: false })

      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage
          .from('listing-images')
          .getPublicUrl(path)
        imageUrls.push(publicUrl)
      }
    }
    setUploading(false)

    // Create listing
    const tags = form.tags ? form.tags.split(',').map(t => t.trim()).filter(Boolean) : []

    const { data: listing, error: listingError } = await supabase
      .from('listings')
      .insert({
        shop_id: shop.id,
        title: form.title,
        description: form.description || null,
        price: parseFloat(form.price),
        currency: 'EUR',
        quantity: parseInt(form.quantity),
        condition: form.condition,
        material: form.material || null,
        category_id: form.category_id || null,
        city: form.city || null,
        tags,
        images: imageUrls,
        is_active: true,
      })
      .select()
      .single()

    if (listingError || !listing) {
      setError('Грешка при публикуване. Опитай отново.')
      setLoading(false)
      return
    }

    trackAnalytics('listing_created', undefined)

    // IndexNow — известява Bing/Yandex моментално за новата обява (best-effort).
    fetch('/api/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [`${window.location.origin}/listings/${listing.id}`] }),
    }).catch(() => {})

    router.push(`/listings/${listing.id}?new=1`)
  }

  const price = parseFloat(form.price)
  const checks = [
    { ok: previews.length > 0, label: 'Добавена поне една снимка' },
    { ok: form.title.trim().length >= 5, label: 'Заглавие (поне 5 символа)' },
    { ok: price > 0, label: 'Цена' },
    { ok: !!form.category_id || (!!selectedParent && subCats.length === 0), label: 'Категория' },
  ]

  return (
    <div className="max-w-6xl">
      <DashboardHeader title="Нова обява" description="Снимки, описание и цена. Обявата се публикува веднага." actions={<ButtonLink href="/dashboard/listings" variant="secondary">Към обявите</ButtonLink>} />

      {gate && (
        <div role="alert" className="mb-6 flex flex-col gap-3 rounded-xl border border-warning/30 bg-warning-soft p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-ink">{gate.title}</p>
            <p className="mt-1 text-sm text-muted">{gate.text}</p>
          </div>
          {gate.href && <ButtonLink href={gate.href} variant="primary">{gate.action}</ButtonLink>}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-8 rounded-xl border border-line bg-white p-6 md:p-8">
          <FormSection title="Снимки" description="До 6 снимки. Първата е главна и се вижда в каталога.">
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {previews.map((src, i) => (
                <li key={i} className="relative aspect-square overflow-hidden rounded-lg border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Снимка ${i + 1}`} className="size-full object-cover" />
                  <button type="button" onClick={() => removeImage(i)} aria-label={`Премахни снимка ${i + 1}`} className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-full bg-ink/80 text-white hover:bg-ink">
                    <X size={12} aria-hidden="true" />
                  </button>
                  {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-ink">Главна</span>}
                </li>
              ))}
              {previews.length < 6 && (
                <li>
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong bg-subtle text-muted transition-colors hover:border-ink hover:text-ink">
                    <Plus size={22} aria-hidden="true" /><span className="text-xs">Добави</span>
                  </button>
                </li>
              )}
            </ul>
            <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={e => handleFiles(e.target.files)} />
          </FormSection>

          <FormSection title="Основна информация" description="Ясно заглавие и описание на материал, размери и употреба.">
            <Field label="Заглавие" required>
              {f => <Input {...f} value={form.title} onChange={update('title')} placeholder="напр. PLA+ филамент 1 кг, бял" />}
            </Field>
            <Field label="Описание">
              {f => <Textarea {...f} rows={5} value={form.description} onChange={update('description')} placeholder="Материал, размери, срок за изработка, употреба…" />}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Цена (€)" required>
                {f => <Input {...f} type="number" min="0.01" step="0.01" value={form.price} onChange={update('price')} placeholder="0.00" />}
              </Field>
              <Field label="Количество">
                {f => <Input {...f} type="number" min="1" value={form.quantity} onChange={update('quantity')} />}
              </Field>
            </div>
          </FormSection>

          <FormSection title="Характеристики" description="Помагат при търсене и филтриране.">
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Състояние</p>
              <Choice label="Състояние" value={form.condition} onChange={key => setForm(f => ({ ...f, condition: key }))}
                options={[{ key: 'new', label: 'Ново' }, { key: 'used', label: 'Употребявано' }, { key: 'refurbished', label: 'Обновено' }]} />
            </div>
            <Field label="Материал">
              {f => (
                <Select {...f} value={form.material} onChange={e => setForm(fm => ({ ...fm, material: e.target.value as MaterialType | '' }))}>
                  <option value="">Не е приложимо / друго</option>
                  {(Object.keys(MATERIAL_LABELS) as MaterialType[]).map(m => <option key={m} value={m}>{MATERIAL_LABELS[m]}</option>)}
                </Select>
              )}
            </Field>
          </FormSection>

          <FormSection title="Категория" description="Избери основна категория и подкатегория.">
            <Field label="Основна категория">
              {f => (
                <Select {...f} value={selectedParent} onChange={e => { setSelectedParent(e.target.value); setForm(fm => ({ ...fm, category_id: '' })) }}>
                  <option value="">Избери категория</option>
                  {parentCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              )}
            </Field>
            {subCats.length > 0 && (
              <Field label="Подкатегория">
                {f => (
                  <Select {...f} value={form.category_id} onChange={update('category_id')}>
                    <option value="">Избери подкатегория</option>
                    {subCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}
              </Field>
            )}
          </FormSection>

          <FormSection title="Допълнително">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Град">
                {f => <Input {...f} value={form.city} onChange={update('city')} placeholder="София" />}
              </Field>
              <Field label="Тагове" hint="Разделени със запетая.">
                {f => <Input {...f} value={form.tags} onChange={update('tags')} placeholder="PLA, 1.75mm, бял" />}
              </Field>
            </div>
          </FormSection>
        </div>

        <aside className="xl:sticky xl:top-24 xl:self-start">
          <div className="space-y-5 rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">Преглед</h2>
            <div className="overflow-hidden rounded-lg border border-line">
              <div className="aspect-[4/3] bg-subtle">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {previews[0] && <img src={previews[0]} alt="" className="size-full object-cover" />}
              </div>
              <div className="p-3">
                <p className="truncate text-sm font-medium text-ink">{form.title.trim() || 'Заглавие на обявата'}</p>
                <p className="mt-0.5 text-sm text-muted tabular-nums">{price > 0 ? `${price.toFixed(2)} €` : 'Цена'}</p>
              </div>
            </div>
            <ul className="space-y-1.5 text-sm">
              {checks.map(c => (
                <li key={c.label} className={`flex items-center gap-2 ${c.ok ? 'text-ink' : 'text-muted'}`}>
                  <Check size={14} aria-hidden="true" className={c.ok ? 'text-success' : 'text-line-strong'} /> {c.label}
                </li>
              ))}
            </ul>
            {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading || uploading} disabled={loading || uploading || !!gate}>
              {uploading ? 'Качване на снимки…' : loading ? 'Публикуване…' : 'Публикувай обявата'}
            </Button>
          </div>
        </aside>
      </form>
    </div>
  )
}
