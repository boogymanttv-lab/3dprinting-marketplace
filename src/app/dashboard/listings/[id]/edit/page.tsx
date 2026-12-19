'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { LISTING_IMAGE_ACCEPT, MAX_LISTING_IMAGE_BYTES, listingImagePreviews, uploadListingImages, abandonListingImages } from '@/lib/listing-image-upload'
import { syncListingCaches } from '@/lib/client-cache-sync'
import { createClient } from '@/lib/supabase/client'
import { X, Plus } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button, ButtonLink } from '@/components/ui/Button'
import { DashboardHeader } from '@/components/dashboard/PageHeader'
import { PersonalisedToggleClient } from '@/components/legal/PersonalisedToggleClient'
import { FormSection } from '@/components/listings/FormSection'
import { Choice } from '@/components/checkout/DeliveryFields'
import { MATERIAL_LABELS, type MaterialType } from '@/types'

interface Category { id: string; name: string; slug: string; parent_id: string | null; icon: string | null }

export default function EditListingPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const previewUrls = useRef<string[]>([])
  useEffect(() => () => { previewUrls.current.forEach(url => URL.revokeObjectURL(url)) }, [])

  const [categories, setCategories] = useState<Category[]>([])
  const [parentCats, setParentCats] = useState<Category[]>([])
  const [selectedParent, setSelectedParent] = useState('')

  // Existing URLs from DB + new File objects for new uploads
  const [existingImages, setExistingImages] = useState<string[]>([])
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [newPreviews, setNewPreviews] = useState<string[]>([])

  const [uploading, setUploading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [fetchLoading, setFetchLoading] = useState(true)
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
    is_active: true,
  })
  const [moderationNote, setModerationNote] = useState<string | null>(null)
  const [isFlagged, setIsFlagged] = useState(false)

  const totalImages = existingImages.length + newFiles.length

  // Load listing + categories
  useEffect(() => {
    const supabase = createClient()

    supabase.from('categories').select('*').order('sort_order').then(({ data }) => {
      const cats = data ?? []
      setCategories(cats)
      setParentCats(cats.filter((c: Category) => !c.parent_id))
    })

    async function loadListing() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: shop } = await supabase
        .from('my_shop').select('id').eq('owner_id', user.id).maybeSingle()
      if (!shop) { router.push('/dashboard'); return }

      const { data: listing } = await supabase
        .from('listings')
        .select('*, category:categories(id, parent_id)')
        .eq('id', id)
        .eq('shop_id', shop.id)
        .maybeSingle()

      if (!listing) { router.push('/dashboard/listings'); return }

      setForm({
        title: listing.title ?? '',
        description: listing.description ?? '',
        price: listing.price?.toString() ?? '',
        quantity: listing.quantity?.toString() ?? '1',
        condition: listing.condition ?? 'new',
        material: listing.material ?? '',
        category_id: listing.category_id ?? '',
        city: listing.city ?? '',
        tags: (listing.tags ?? []).join(', '),
        is_active: listing.is_active ?? true,
      })
      setExistingImages(listing.images ?? [])
      setModerationNote(listing.moderation_note ?? null)
      setIsFlagged(listing.moderation_status === 'flagged')

      // Set parent category
      if (listing.category?.parent_id) {
        setSelectedParent(listing.category.parent_id)
      } else if (listing.category_id) {
        setSelectedParent(listing.category_id)
      }

      setFetchLoading(false)
    }

    loadListing()
  }, [id, router])

  const subCats = selectedParent ? categories.filter(c => c.parent_id === selectedParent) : []

  const update = (field: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [field]: e.target.value }))

  async function handleFiles(files: FileList | null) {
    if (!files) return
    const selected = Array.from(files).slice(0, 6 - totalImages)
    if (selected.some(file => !file.size || file.size > MAX_LISTING_IMAGE_BYTES)) {
      setError('Избери снимки с размер до 50 MB на файл.')
      return
    }
    try {
      const previews = await listingImagePreviews(selected)
      previewUrls.current.push(...previews)
      setNewFiles(previous => [...previous, ...selected])
      setNewPreviews(previous => [...previous, ...previews])
      setError('')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Снимките не могат да бъдат прочетени.')
    }
  }


  function removeExisting(i: number) {
    setExistingImages(prev => prev.filter((_, idx) => idx !== i))
  }

  function removeNew(i: number) {
    setNewFiles(prev => prev.filter((_, idx) => idx !== i))
    setNewPreviews(prev => prev.filter((_, idx) => idx !== i))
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
      .from('my_shop').select('id').eq('owner_id', user.id).single()
    if (!shop) { setError('Нямаш магазин.'); setLoading(false); return }

    setUploading(true)
    let uploadIds: string[] = []
    let newUrls: string[]
    try {
      const uploaded = await uploadListingImages(newFiles)
      newUrls = uploaded.urls
      uploadIds = uploaded.ids
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Качването не успя.')
      setLoading(false)
      return
    } finally {
      setUploading(false)
    }

    const allImages = [...existingImages, ...newUrls]
    const tags = form.tags ? form.tags.split(',').map(t => t.trim()).filter(Boolean) : []

    const { error: updateError } = await supabase
      .from('listings')
      .update({
        title: form.title,
        description: form.description || null,
        price: parseFloat(form.price),
        quantity: parseInt(form.quantity),
        condition: form.condition,
        material: form.material || null,
        category_id: form.category_id || null,
        city: form.city || null,
        tags,
        images: allImages,
        // A flagged listing stays hidden until a moderator approves it; the database rejects owner changes to the flag.
        ...(isFlagged ? {} : { is_active: form.is_active }),
      })
      .eq('id', id)
      .eq('shop_id', shop.id)

    if (updateError) {
      await abandonListingImages(uploadIds)
      setError('Грешка при запазване. Опитай отново.')
      setLoading(false)
      return
    }

    await syncListingCaches(id)
    router.push('/dashboard/listings')
    router.refresh()
  }

  if (fetchLoading) return <div className="max-w-3xl py-10 text-center text-sm text-muted" role="status">Зареждане…</div>

  const thumb = 'relative aspect-square overflow-hidden rounded-lg border'
  const removeBtn = 'absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-full bg-ink/80 text-white hover:bg-ink'

  return (
    <div className="max-w-6xl">
      <DashboardHeader title="Редактиране на обява" description={form.title || 'Промени снимки, описание, цена и наличност.'} actions={<ButtonLink href="/dashboard/listings" variant="secondary">Към обявите</ButtonLink>} />

      {isFlagged && (
        <div role="alert" className="mb-6 rounded-xl border border-warning/25 bg-warning-soft p-4 text-sm text-warning">
          <p className="font-medium">Обявата е свалена от модератор и чака редакция.</p>
          {moderationNote && <p className="mt-1">Причина: {moderationNote}</p>}
          <p className="mt-1">Нанеси нужните промени и запази. Обявата остава скрита, докато екипът я прегледа и одобри.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-8 rounded-xl border border-line bg-white p-6 md:p-8">
          <FormSection title="Снимки" description={`${totalImages} от 6. Първата е главна и се вижда в каталога.`}>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {existingImages.map((src, i) => (
                <li key={`ex-${i}`} className={`${thumb} border-line`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Снимка ${i + 1}`} className="size-full object-cover" />
                  <button type="button" onClick={() => removeExisting(i)} aria-label={`Премахни снимка ${i + 1}`} className={removeBtn}><X size={12} aria-hidden="true" /></button>
                  {i === 0 && <span className="absolute bottom-1.5 left-1.5 rounded bg-white px-1.5 py-0.5 text-[11px] font-medium text-ink">Главна</span>}
                </li>
              ))}
              {newPreviews.map((src, i) => (
                <li key={`new-${i}`} className={`${thumb} border-gold`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Нова снимка ${i + 1}`} className="size-full object-cover" />
                  <button type="button" onClick={() => removeNew(i)} aria-label={`Премахни нова снимка ${i + 1}`} className={removeBtn}><X size={12} aria-hidden="true" /></button>
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-gold px-1.5 py-0.5 text-[11px] font-medium text-white">Нова</span>
                </li>
              ))}
              {totalImages < 6 && (
                <li>
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong bg-subtle text-muted transition-colors hover:border-ink hover:text-ink">
                    <Plus size={22} aria-hidden="true" /><span className="text-xs">Добави</span>
                  </button>
                </li>
              )}
            </ul>
            <input ref={fileInputRef} type="file" accept={LISTING_IMAGE_ACCEPT} multiple className="hidden" onChange={e => { handleFiles(e.target.files); e.target.value = '' }} />
          </FormSection>

          <FormSection title="Основна информация" description="Ясно заглавие и описание на материал, размери и употреба.">
            <Field label="Заглавие" required>{f => <Input {...f} value={form.title} onChange={update('title')} />}</Field>
            <Field label="Описание">{f => <Textarea {...f} rows={5} value={form.description} onChange={update('description')} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Цена (€)" required>{f => <Input {...f} type="number" min="0.01" step="0.01" value={form.price} onChange={update('price')} />}</Field>
              <Field label="Количество">{f => <Input {...f} type="number" min="1" value={form.quantity} onChange={update('quantity')} />}</Field>
            </div>
          </FormSection>

          <FormSection title="Характеристики">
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

          <FormSection title="Категория">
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
              <Field label="Град">{f => <Input {...f} value={form.city} onChange={update('city')} placeholder="София" />}</Field>
              <Field label="Тагове" hint="Разделени със запетая.">{f => <Input {...f} value={form.tags} onChange={update('tags')} placeholder="PLA, 1.75mm, бял" />}</Field>
            </div>
          </FormSection>
        </div>

        <aside className="xl:sticky xl:top-24 xl:self-start">
          <div className="space-y-5 rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">Видимост</h2>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p id="active-label" className="text-sm font-medium text-ink">Активна обява</p>
                <p className="text-[13px] text-muted">{isFlagged ? 'Скрита до одобрение от екипа.' : form.is_active ? 'Показва се в каталога.' : 'Скрита от каталога.'}</p>
              </div>
              <button type="button" role="switch" disabled={isFlagged} aria-checked={form.is_active} aria-labelledby="active-label"
                onClick={() => setForm(f => ({ ...f, is_active: !f.is_active }))}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${form.is_active ? 'bg-ink' : 'bg-line-strong'}`}>
                <span className={`absolute top-0.5 size-5 rounded-full bg-white transition-all ${form.is_active ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
            <div className="flex gap-2">
              <ButtonLink href="/dashboard/listings" variant="secondary" size="lg" className="flex-1">Отказ</ButtonLink>
              <Button type="submit" variant="primary" size="lg" className="flex-1" loading={loading || uploading} disabled={loading || uploading}>
                {uploading ? 'Качване…' : loading ? 'Запазване…' : 'Запази'}
              </Button>
            </div>
          </div>
        </aside>
      </form>
      {id ? <PersonalisedToggleClient listingId={String(id)} /> : null}
    </div>
  )
}
