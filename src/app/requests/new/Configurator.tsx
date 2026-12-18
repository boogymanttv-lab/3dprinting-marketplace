'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileUp, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { trackAnalytics } from '@/lib/analytics'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { FormSection } from '@/components/listings/FormSection'
import { ModelViewer, type ModelSize } from '@/components/manufacturing/LazyModelViewer'
import {
  DELIVERY_LABELS, FINISHING_LABELS, FINISHINGS, IMAGE_EXTS, IMAGE_MAX_BYTES, MATERIALS, MATERIAL_LABELS_MFG, MAX_FILES, MODEL_EXTS, MODEL_MAX_BYTES, QUALITY_LABELS, QUALITIES,
  TECHNOLOGIES, TECHNOLOGY_LABELS, PREVIEWABLE,
} from '@/lib/manufacturing/spec'

const ext = (f: File) => f.name.split('.').pop()?.toLowerCase() ?? ''
const isModel = (f: File) => (MODEL_EXTS as readonly string[]).includes(ext(f))
const isImage = (f: File) => (IMAGE_EXTS as readonly string[]).includes(ext(f) === 'jpeg' ? 'jpg' : ext(f))
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`)

/** Production request configurator: one page, four short blocks. Files are optional (a request without a ready model asks the maker to model it). */
export type StudioRequest = {id:string;title:string;description:string;settings:{x?:number;y?:number;z?:number;quantity?:number;material?:string;technology?:string;requirements?:string}}
export function Configurator({studio}:{studio?:StudioRequest}) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [noModel, setNoModel] = useState(false)
  const [measured, setMeasured] = useState<ModelSize | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState<{ id: string; names: string[] } | null>(null)
  const [f, setF] = useState({ title: studio?.title??'', description: [studio?.description,studio?.settings.requirements].filter(Boolean).join('\n'), quantity: String(studio?.settings.quantity??1), technology: studio?.settings.technology??'', material: studio?.settings.material??'', color: '', quality: '', unit: 'mm', x: String(studio?.settings.x??''), y: String(studio?.settings.y??''), z: String(studio?.settings.z??''), budget_min: '', budget_max: '', deadline: '', city: '', delivery: 'either' })
  const [finishing, setFinishing] = useState<string[]>([])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(p => ({ ...p, [k]: e.target.value }))
  const model = files.find(isModel)
  const previewable = model && PREVIEWABLE.has(ext(model))

  function addFiles(list: FileList | null) {
    if (!list) return; setError('')
    const next = [...files]
    for (const file of Array.from(list)) {
      if (!isModel(file) && !isImage(file)) { setError(`„${file.name}“: разрешени са STL, OBJ, 3MF, STEP и снимки PNG/JPG/WebP.`); continue }
      if (file.size > (isModel(file) ? MODEL_MAX_BYTES : IMAGE_MAX_BYTES)) { setError(`„${file.name}“ е твърде голям (до ${isModel(file) ? '25' : '5'} MB).`); continue }
      if (next.length >= MAX_FILES) { setError(`Най-много ${MAX_FILES} файла.`); break }
      next.push(file)
    }
    setFiles(next); setNoModel(false)
  }
  const toggleFinish = (k: string) => setFinishing(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]))
  const fillMeasured = () => { if (measured) setF(p => ({ ...p, unit: 'mm', x: measured.x.toFixed(1), y: measured.y.toFixed(1), z: measured.z.toFixed(1) })) }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('')
    if (!files.some(isModel) && !noModel && !studio) { setError('Качи 3D модел или отбележи, че нямаш готов модел.'); return }
    setBusy(true)
    const res = await fetch('/api/manufacturing/requests', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...f, size_x: f.x, size_y: f.y, size_z: f.z, finishing, needs_modeling: noModel }),
    })
    const out = await res.json().catch(() => null) as { id?: string; error?: string } | null
    if (!res.ok || !out?.id) { setError(out?.error ?? 'Грешка при изпращане. Опитай отново.'); setBusy(false); return }
    const supabase = createClient(); const bad: string[] = []
    if(studio){
      try{
        const r=await fetch(`/api/manufacturing/requests/${out.id}/files`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'studio',project_id:studio.id})})
        if(!r.ok)bad.push(studio.title)
      }catch{bad.push(studio.title)}
    }
    for (const file of files) {
      try {
        const sign = await fetch(`/api/manufacturing/requests/${out.id}/files`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sign', name: file.name, bytes: file.size }) })
        const s = await sign.json(); if (!sign.ok) throw new Error(s.error)
        const up = await supabase.storage.from('request-files').uploadToSignedUrl(s.path, s.token, file); if (up.error) throw up.error
        const ok = await fetch(`/api/manufacturing/requests/${out.id}/files`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'confirm', file_id: s.file_id }) })
        if (!ok.ok) throw new Error((await ok.json().catch(() => null))?.error)
      } catch { bad.push(file.name) }
    }
    trackAnalytics('quote_requested', undefined)
    if (bad.length) { setFailed({ id: out.id, names: bad }); setBusy(false); return }
    router.push(`/requests/${out.id}`)
  }

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm ${on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink hover:border-line-strong'}`

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 md:py-10">
      <Link href="/requests" className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"><ArrowLeft size={14} aria-hidden="true" /> Всички заявки</Link>
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-ink">Заяви производство</h1>
      <p className="mt-2 text-[15px] text-muted">Опиши какво искаш да бъде изработено. Подходящите производители получават заявката и ти изпращат оферти.</p>

      {failed ? (
        <div role="alert" className="mt-8 rounded-xl border border-line bg-subtle p-6 text-sm text-ink">
          <p className="font-medium">Заявката е създадена, но не всички файлове се качиха:</p>
          <p className="mt-1 text-muted">{failed.names.join(', ')}</p>
          <Button className="mt-4" onClick={() => router.push(`/requests/${failed.id}`)}>Продължи към заявката</Button>
        </div>
      ) : (
        <>
        <nav aria-label="Стъпки на заявката" className="mt-6">
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[['model', 'Модел'], ['parameters', 'Параметри'], ['delivery', 'Срок и доставка'], ['description', 'Описание']].map(([id, label], index) => (
              <li key={id}><a href={'#' + id} className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-medium text-ink hover:border-line-strong">
                <span className="text-gold tabular-nums">0{index + 1}</span> {label}
              </a></li>
            ))}
          </ol>
        </nav>
        <form onSubmit={submit} className="mt-8 space-y-8">
          <FormSection id="model" title="Модел" description="STL, OBJ, 3MF или STEP до 25 MB, и снимки за пример.">
            <button type="button" onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-subtle p-8 text-sm text-muted hover:border-ink">
              <FileUp size={22} aria-hidden="true" /> Избери файлове
            </button>
            <input ref={input} type="file" multiple hidden accept=".stl,.obj,.3mf,.step,.stp,.png,.jpg,.jpeg,.webp" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
            {studio&&<p className="rounded-lg bg-subtle p-3 text-sm">Свързан Studio модел · {studio.title}</p>}
            {files.length > 0 && (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {files.map(file => (
                  <li key={file.name + file.size} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="min-w-0 truncate text-ink">{file.name} <span className="text-muted">· {kb(file.size)}</span></span>
                    <button type="button" aria-label={`Премахни ${file.name}`} onClick={() => setFiles(p => p.filter(x => x !== file))} className="text-muted hover:text-ink"><X size={16} /></button>
                  </li>
                ))}
              </ul>
            )}
            {model && (previewable ? <ModelViewer source={{ file: model }} onSize={setMeasured} /> : <p className="rounded-xl border border-line bg-subtle p-4 text-sm text-muted">За STEP няма преглед в браузъра; файлът ще бъде достъпен за производителите.</p>)}
            {measured && <p className="text-[13px] text-muted">Размери от модела: {measured.x.toFixed(1)} × {measured.y.toFixed(1)} × {measured.z.toFixed(1)} (единиците на файла). <button type="button" onClick={fillMeasured} className="font-medium text-ink underline underline-offset-2">Използвай като мм</button></p>}
            {!studio&&<label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={noModel} onChange={e => { setNoModel(e.target.checked); if (e.target.checked) setFiles(p => p.filter(x => !isModel(x))) }} className="h-4 w-4" /> Нямам готов 3D модел — искам и моделиране</label>}
          </FormSection>

          <FormSection id="parameters" title="Параметри">
            <Field label="Заглавие" required>{x => <Input {...x} value={f.title} onChange={set('title')} maxLength={120} placeholder="Напр. Корпус за електроника" required />}</Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Технология" hint="Остави празно, ако не знаеш">{x => <Select {...x} value={f.technology} onChange={set('technology')}><option value="">Не знам</option>{TECHNOLOGIES.map(t => <option key={t} value={t}>{TECHNOLOGY_LABELS[t]}</option>)}</Select>}</Field>
              <Field label="Материал">{x => <Select {...x} value={f.material} onChange={set('material')}><option value="">Не знам</option>{MATERIALS.map(m => <option key={m} value={m}>{MATERIAL_LABELS_MFG[m]}</option>)}</Select>}</Field>
              <Field label="Цвят">{x => <Input {...x} value={f.color} onChange={set('color')} maxLength={40} placeholder="Напр. черен" />}</Field>
              <Field label="Качество">{x => <Select {...x} value={f.quality} onChange={set('quality')}><option value="">Стандартно</option>{QUALITIES.map(q => <option key={q} value={q}>{QUALITY_LABELS[q]}</option>)}</Select>}</Field>
              <Field label="Количество" required>{x => <Input {...x} type="number" min={1} max={100000} step={1} value={f.quantity} onChange={set('quantity')} required />}</Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink">Размери (Д × Ш × В)</legend>
              <div className="grid grid-cols-4 gap-2">
                {(['x', 'y', 'z'] as const).map(k => <Input key={k} aria-label={`Размер ${k.toUpperCase()}`} type="number" min={0.01} step="any" value={f[k]} onChange={set(k)} placeholder={k.toUpperCase()} />)}
                <Select aria-label="Единица" value={f.unit} onChange={set('unit')}><option value="mm">мм</option><option value="cm">см</option><option value="in">инч</option></Select>
              </div>
              <p className="mt-1 text-xs text-muted">Попълни и трите или нито един. Помага да намерим производители с достатъчно голям принтер.</p>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink">Довършване</legend>
              <div className="flex flex-wrap gap-2">{FINISHINGS.map(k => <button type="button" key={k} aria-pressed={finishing.includes(k)} onClick={() => toggleFinish(k)} className={chip(finishing.includes(k))}>{FINISHING_LABELS[k]}</button>)}</div>
            </fieldset>
          </FormSection>

          <FormSection id="delivery" title="Срок и доставка">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Желан срок">{x => <Input {...x} type="date" value={f.deadline} onChange={set('deadline')} min={new Date().toISOString().slice(0, 10)} />}</Field>
              <Field label="Град">{x => <Input {...x} value={f.city} onChange={set('city')} maxLength={80} placeholder="София" />}</Field>
              <Field label="Бюджет от (€)">{x => <Input {...x} type="number" min={0} step="0.01" value={f.budget_min} onChange={set('budget_min')} />}</Field>
              <Field label="Бюджет до (€)">{x => <Input {...x} type="number" min={0} step="0.01" value={f.budget_max} onChange={set('budget_max')} />}</Field>
              <Field label="Доставка">{x => <Select {...x} value={f.delivery} onChange={set('delivery')}>{Object.entries(DELIVERY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
            </div>
          </FormSection>

          <FormSection id="description" title="Описание">
            <Field label="Какво трябва да се изработи?" required>{x => <Textarea {...x} rows={5} value={f.description} onChange={set('description')} maxLength={4000} placeholder="Предназначение, важни допуски, отвори, повърхност…" required />}</Field>
          </FormSection>

          {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
          <Button type="submit" size="lg" className="w-full sm:w-auto" loading={busy}>{busy ? 'Изпращане…' : 'Изпрати заявката'}</Button>
        </form>
        </>
      )}
    </div>
  )
}
