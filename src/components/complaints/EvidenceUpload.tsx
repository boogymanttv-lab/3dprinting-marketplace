'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

// D51: one file per upload to /api/order-complaints/[id]/evidence. The server re-checks type (content sniffing), size and party; the browser check is only for convenience.
export function EvidenceUpload({ complaintId }: { complaintId: string }) {
  const router = useRouter(); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function send(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { setMsg({ ok: false, text: 'Файлът е над 5 MB.' }); return }
    setBusy(true); setMsg(null)
    const form = new FormData(); form.set('file', file)
    try {
      const res = await fetch(`/api/order-complaints/${complaintId}/evidence`, { method: 'POST', body: form })
      const data = await res.json().catch(() => ({})) as { error?: string }
      if (res.ok) { setMsg({ ok: true, text: 'Файлът е добавен.' }); router.refresh() }
      else setMsg({ ok: false, text: data.error === 'invalid_type' ? 'Допустими са PNG, JPEG, WebP и PDF.' : data.error === 'limit_reached' ? 'Достигнат е лимитът от 8 файла.' : data.error === 'closed' ? 'Рекламацията е приключена.' : 'Файлът не беше качен.' })
    } catch { setMsg({ ok: false, text: 'Няма връзка. Опитай отново.' }) } finally { setBusy(false) }
  }
  return (
    <div className="mt-3">
      <label className="inline-flex cursor-pointer items-center rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-surface">
        {busy ? 'Качване…' : 'Добави доказателство (PNG, JPEG, WebP, PDF до 5 MB)'}
        <input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,application/pdf" disabled={busy} onChange={send} />
      </label>
      {msg && <p role="status" className={msg.ok ? 'mt-1 text-sm text-success' : 'mt-1 text-sm text-danger'}>{msg.text}</p>}
    </div>
  )
}
