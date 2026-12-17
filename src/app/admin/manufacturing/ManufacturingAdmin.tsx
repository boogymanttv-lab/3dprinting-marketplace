'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { formatDate } from '@/lib/utils'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'

export interface AdminRequest { id: string; title: string; status: string; offer_count: number; created_at: string; moderation: string; expires_at: string | null }
export interface AdminShop { shop_id: string; name: string; accepts_custom: boolean; admin_disabled: boolean; availability: string; technologies: string[]; materials: string[] }
export interface AdminFile { id: string; request_id: string; name: string; ext: string; bytes: number; state: string; created_at: string }

export function ManufacturingAdmin({ requests, shops, files }: { requests: AdminRequest[]; shops: AdminShop[]; files: AdminFile[] }) {
  const router = useRouter(); const [busy, setBusy] = useState<string | null>(null); const [error, setError] = useState('')
  async function act(action: string, id: string, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return
    setBusy(action + id); setError('')
    const res = await fetch('/api/admin/manufacturing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, id }) })
    setBusy(null); if (!res.ok) { setError((await res.json().catch(() => null))?.error ?? 'Грешка.'); return } router.refresh()
  }
  const row = 'flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm'
  return (
    <div className="space-y-10">
      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      <section aria-label="Заявки"><h2 className="mb-3 text-base font-semibold text-ink">Заявки</h2>
        {requests.length === 0 ? <p className="text-sm text-muted">Още няма заявки за производство.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">{requests.map(r => (
            <li key={r.id} className={row}>
              <div className="min-w-0"><Link href={`/requests/${r.id}`} className="font-medium text-ink hover:underline">{r.title}</Link><p className="text-[13px] text-muted">{formatDate(r.created_at)} · {r.offer_count} оферти{r.expires_at ? ` · валидна до ${formatDate(r.expires_at)}` : ''}</p></div>
              <div className="flex items-center gap-2"><Badge variant={r.status === 'open' ? 'success' : 'muted'}>{r.status}</Badge>{r.moderation === 'hidden' && <Badge variant="danger">Скрита</Badge>}
                {r.moderation === 'hidden' ? <Button size="sm" variant="secondary" loading={busy === 'show_request' + r.id} onClick={() => act('show_request', r.id)}>Покажи</Button>
                  : <Button size="sm" variant="secondary" loading={busy === 'hide_request' + r.id} onClick={() => act('hide_request', r.id, 'Заявката ще се скрие от публичния списък. Купувачът я вижда. Продължаваме ли?')}>Скрий</Button>}</div>
            </li>))}</ul>)}
      </section>
      <section aria-label="Производители"><h2 className="mb-3 text-base font-semibold text-ink">Производители</h2>
        {shops.length === 0 ? <p className="text-sm text-muted">Още няма попълнени възможности.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">{shops.map(s => (
            <li key={s.shop_id} className={row}>
              <div className="min-w-0"><p className="font-medium text-ink">{s.name}</p><p className="text-[13px] text-muted">{s.technologies.join(', ') || '—'} · {s.materials.join(', ') || '—'} · {s.availability}</p></div>
              <div className="flex items-center gap-2">{!s.accepts_custom && <Badge variant="muted">Не приема</Badge>}{s.admin_disabled && <Badge variant="danger">Спрян</Badge>}
                {s.admin_disabled ? <Button size="sm" variant="secondary" loading={busy === 'enable_shop' + s.shop_id} onClick={() => act('enable_shop', s.shop_id)}>Възстанови</Button>
                  : <Button size="sm" variant="secondary" loading={busy === 'disable_shop' + s.shop_id} onClick={() => act('disable_shop', s.shop_id, 'Производителят няма да получава нови заявки и профилът му няма да показва възможности. Продължаваме ли?')}>Спри</Button>}</div>
            </li>))}</ul>)}
      </section>
      <section aria-label="Файлове"><h2 className="mb-3 text-base font-semibold text-ink">Последни файлове</h2>
        {files.length === 0 ? <p className="text-sm text-muted">Няма качени файлове.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">{files.map(f => (
            <li key={f.id} className={row}>
              <div className="min-w-0"><p className="truncate text-ink">{f.name}</p><p className="text-[13px] text-muted">{f.ext.toUpperCase()} · {Math.ceil(f.bytes / 1024)} KB · {f.state === 'ready' ? 'потвърден' : 'чака потвърждение'} · <Link href={`/requests/${f.request_id}`} className="underline">заявка</Link></p></div>
              <Button size="sm" variant="danger" loading={busy === 'remove_file' + f.id} onClick={() => act('remove_file', f.id, 'Файлът ще бъде изтрит завинаги. Продължаваме ли?')}>Изтрий</Button>
            </li>))}</ul>)}
      </section>
    </div>
  )
}
