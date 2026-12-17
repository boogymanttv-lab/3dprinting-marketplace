'use client'

import { trackAnalytics } from '@/lib/analytics'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { compressImage } from '@/lib/image-compress'
import { Upload, X, ArrowLeft } from 'lucide-react'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { FormSection } from '@/components/listings/FormSection'
import Link from 'next/link'

interface Category { id: string; name: string; slug: string; parent_id: string | null; icon: string | null }

export default function LegacyRequestForm() {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [categories, setCategories] = useState<Category[]>([])
  const [parentCats, setParentCats] = useState<Category[]>([])
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [form, setForm] = useState({
    title: '',
    description: '',
    category_id: '',
    budget_min: '',
    budget_max: '',
    quantity: '',
    city: '',
    deadline: '',
  })

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) router.push('/login?redirectTo=/requests/new')
    })
    supabase.from('categories').select('*').is('parent_id', null).order('sort_order').then(({ data }) => {
      setParentCats(data ?? [])
    })
    supabase.from('categories').select('*').order('sort_order').then(({ data }) => {
      setCategories(data ?? [])
    })
  }, [router])

  const update = (field: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [field]: e.target.value }))

  async function handleFile(files: FileList | null) {
    if (!files || files.length === 0) return
    const compressed = await compressImage(files[0])
    setImage(compressed)
    const reader = new FileReader()
    reader.onload = e => setPreview(e.target?.result as string)
    reader.readAsDataURL(compressed)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (!form.title.trim() || !form.description.trim()) {
      setError('Заглавие и описание са задължителни.')
      return
    }

    setLoading(true)
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) { router.push('/login?redirectTo=/requests/new'); return }

    let imageUrl: string | null = null
    if (image) {
      const ext = image.name.split('.').pop()
      const path = `requests/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
      const { error: uploadError } = await supabase.storage
        .from('listing-images')
        .upload(path, image, { cacheControl: '3600', upsert: false })
      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage.from('listing-images').getPublicUrl(path)
        imageUrl = publicUrl
      }
    }

    const { data: request, error: insertError } = await supabase
      .from('requests')
      .insert({
        buyer_id: user.id,
        title: form.title.trim(),
        description: form.description.trim(),
        category_id: form.category_id || null,
        budget_min: form.budget_min ? parseFloat(form.budget_min) : null,
        budget_max: form.budget_max ? parseFloat(form.budget_max) : null,
        quantity: form.quantity ? parseInt(form.quantity) : null,
        city: form.city.trim() || null,
        deadline: form.deadline || null,
        image_url: imageUrl,
      })
      .select()
      .single()

    if (insertError || !request) {
      setError(insertError?.message?.includes('лимит') ? insertError.message : 'Грешка при публикуване. Опитай отново.')
      setLoading(false)
      return
    }

    trackAnalytics('quote_requested', undefined)
    trackAnalytics('generate_lead', { lead_source: 'quote_request' })
    router.push(`/requests/${request.id}?new=1`)
  }

  const subs = categories.filter(c => c.parent_id)

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 md:py-10">
      <Link href="/requests" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink"><ArrowLeft size={14} aria-hidden="true" /> Всички заявки</Link>
      <h1 className="mt-3 text-[28px] font-semibold tracking-[-0.02em] text-ink">Публикувай заявка</h1>
      <p className="mt-1 text-[15px] text-muted">Опиши какво ти трябва. Производителите ще ти изпратят оферти с цена и срок.</p>

      <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-8 rounded-xl border border-line bg-white p-6 md:p-8">
          <FormSection title="Какво търсиш" description="Колкото по-точно, толкова по-точни оферти.">
            <Field label="Заглавие" required>{f => <Input {...f} value={form.title} onChange={update('title')} placeholder="напр. Държач за телефон с инициали" />}</Field>
            <Field label="Описание" required hint="Размери, цвят, материал, за какво ще се ползва.">{f => <Textarea {...f} rows={6} value={form.description} onChange={update('description')} />}</Field>
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Референтна снимка <span className="font-normal text-muted">(по избор)</span></p>
              {preview ? (
                <div className="relative aspect-square w-28 overflow-hidden rounded-lg border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt="Референтна снимка" className="size-full object-cover" />
                  <button type="button" onClick={() => { setImage(null); setPreview(null) }} aria-label="Премахни снимката" className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-full bg-ink/80 text-white hover:bg-ink"><X size={12} aria-hidden="true" /></button>
                </div>
              ) : (
                <button type="button" onClick={() => fileInputRef.current?.click()} className="flex aspect-square w-28 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong bg-subtle text-muted transition-colors hover:border-ink hover:text-ink">
                  <Upload size={20} aria-hidden="true" /><span className="text-xs">Добави</span>
                </button>
              )}
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={e => handleFile(e.target.files)} />
            </div>
          </FormSection>

          <FormSection title="Категория и бюджет">
            <Field label="Категория">
              {f => (
                <Select {...f} value={form.category_id} onChange={update('category_id')}>
                  <option value="">Избери категория</option>
                  {parentCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  {subs.length > 0 && <optgroup label="Подкатегории">{subs.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>}
                </Select>
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Бюджет от (€)">{f => <Input {...f} type="number" min="0" step="0.01" value={form.budget_min} onChange={update('budget_min')} placeholder="10" />}</Field>
              <Field label="Бюджет до (€)">{f => <Input {...f} type="number" min="0" step="0.01" value={form.budget_max} onChange={update('budget_max')} placeholder="30" />}</Field>
            </div>
            <Field label="Количество" hint="Остави празно, ако не е важно за офертата.">{f => <Input {...f} type="number" min="1" step="1" value={form.quantity} onChange={update('quantity')} placeholder="напр. 5" />}</Field>
          </FormSection>

          <FormSection title="Допълнително">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Град">{f => <Input {...f} value={form.city} onChange={update('city')} placeholder="София" />}</Field>
              <Field label="Краен срок">{f => <Input {...f} type="date" value={form.deadline} onChange={update('deadline')} />}</Field>
            </div>
          </FormSection>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="space-y-4 rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold text-ink">Как работи</h2>
            <ol className="space-y-2 text-sm text-muted">
              <li><span className="font-medium text-ink">1.</span> Публикуваш заявката.</li>
              <li><span className="font-medium text-ink">2.</span> Производители изпращат оферти.</li>
              <li><span className="font-medium text-ink">3.</span> Избираш оферта и поръчваш.</li>
            </ol>
            {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>{loading ? 'Публикуване…' : 'Публикувай заявката'}</Button>
          </div>
        </aside>
      </form>
    </div>
  )
}
