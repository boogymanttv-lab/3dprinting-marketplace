'use client'

import { useState } from 'react'
import { trackAnalytics } from '@/lib/analytics'
import { Field, Input, Select, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { AVAILABILITIES, AVAILABILITY_LABELS, FINISHING_LABELS, MATERIALS, MATERIAL_LABELS_MFG, SERVICES, TECHNOLOGIES, TECHNOLOGY_LABELS } from '@/lib/manufacturing/spec'

export interface Capabilities {
  accepts_custom: boolean; admin_disabled: boolean; technologies: string[]; materials: string[]; services: string[]
  max_x_mm: number | null; max_y_mm: number | null; max_z_mm: number | null; capacity_per_week: number | null
  availability: string; lead_days_min: number | null; lead_days_max: number | null; note: string | null
}
const str = (n: number | null | undefined) => (n == null ? '' : String(n))

export function CapabilitiesForm({ initial }: { initial: Capabilities | null }) {
  const [accepts, setAccepts] = useState(initial?.accepts_custom ?? false)
  const [tech, setTech] = useState<string[]>(initial?.technologies ?? [])
  const [mats, setMats] = useState<string[]>(initial?.materials ?? [])
  const [svc, setSvc] = useState<string[]>(initial?.services ?? [])
  const [d, setD] = useState({ x: str(initial?.max_x_mm), y: str(initial?.max_y_mm), z: str(initial?.max_z_mm), cap: str(initial?.capacity_per_week), availability: initial?.availability ?? 'available', lmin: str(initial?.lead_days_min), lmax: str(initial?.lead_days_max), note: initial?.note ?? '' })
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, k: string) => set(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]))
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm ${on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink hover:border-line-strong'}`
  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setD(p => ({ ...p, [k]: e.target.value }))

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const res = await fetch('/api/manufacturing/capabilities', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accepts_custom: accepts, technologies: tech, materials: mats, services: svc, max_x_mm: d.x, max_y_mm: d.y, max_z_mm: d.z, capacity_per_week: d.cap, availability: d.availability, lead_days_min: d.lmin, lead_days_max: d.lmax, note: d.note }) })
    const out = await res.json().catch(() => null)
    if (res.ok) trackAnalytics('manufacturing_capabilities_saved', undefined)
    setBusy(false); setMsg(res.ok ? { ok: true, text: 'Запазено.' } : { ok: false, text: out?.error ?? 'Грешка при запис.' })
  }
  return (
    <form onSubmit={save} className="max-w-3xl space-y-8">
      {initial?.admin_disabled && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">Приемането на заявки е спряно от администратор.</p>}
      <label className="flex items-start gap-3 rounded-xl border border-line p-4 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={accepts} onChange={e => setAccepts(e.target.checked)} /><span><span className="font-medium text-ink">Приемам поръчки по индивидуални заявки</span><span className="block text-muted">Получаваш подходящи заявки и профилът ти показва тези възможности.</span></span></label>
      <fieldset><legend className="mb-2 text-sm font-medium text-ink">Технологии</legend><div className="flex flex-wrap gap-2">{TECHNOLOGIES.map(k => <button type="button" key={k} aria-pressed={tech.includes(k)} onClick={() => toggle(setTech, k)} className={chip(tech.includes(k))}>{TECHNOLOGY_LABELS[k]}</button>)}</div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-medium text-ink">Материали</legend><div className="flex flex-wrap gap-2">{MATERIALS.map(k => <button type="button" key={k} aria-pressed={mats.includes(k)} onClick={() => toggle(setMats, k)} className={chip(mats.includes(k))}>{MATERIAL_LABELS_MFG[k]}</button>)}</div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-medium text-ink">Услуги</legend><div className="flex flex-wrap gap-2">{SERVICES.map(k => <button type="button" key={k} aria-pressed={svc.includes(k)} onClick={() => toggle(setSvc, k)} className={chip(svc.includes(k))}>{FINISHING_LABELS[k]}</button>)}</div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-medium text-ink">Максимален размер на изделие (мм)</legend>
        <div className="grid grid-cols-3 gap-3">{(['x', 'y', 'z'] as const).map(k => <Input key={k} aria-label={`Максимум ${k.toUpperCase()}`} type="number" min={1} max={5000} step={1} value={d[k]} onChange={set(k)} placeholder={k.toUpperCase()} />)}</div></fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Капацитет (изделия на седмица)">{f => <Input {...f} type="number" min={0} max={100000} value={d.cap} onChange={set('cap')} />}</Field>
        <Field label="Наличност">{f => <Select {...f} value={d.availability} onChange={set('availability')}>{AVAILABILITIES.map(k => <option key={k} value={k}>{AVAILABILITY_LABELS[k]}</option>)}</Select>}</Field>
        <Field label="Срок от (дни)">{f => <Input {...f} type="number" min={0} max={365} value={d.lmin} onChange={set('lmin')} />}</Field>
        <Field label="Срок до (дни)">{f => <Input {...f} type="number" min={0} max={365} value={d.lmax} onChange={set('lmax')} />}</Field>
      </div>
      <Field label="Бележка" hint="Показва се на профила ти">{f => <Textarea {...f} rows={3} maxLength={500} value={d.note} onChange={set('note')} />}</Field>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p>}
      <Button type="submit" size="lg" loading={busy}>Запази</Button>
    </form>
  )
}
