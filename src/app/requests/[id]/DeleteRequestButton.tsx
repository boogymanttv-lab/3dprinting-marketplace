'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Trash2 } from 'lucide-react'

export function DeleteRequestButton({ requestId }: { requestId: string }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleDelete() {
    if (!confirm('Сигурен ли си, че искаш да изтриеш тази заявка? Това действие не може да бъде отменено.')) return

    setLoading(true)
    setError('')
    const supabase = createClient()
    const { error: deleteError } = await supabase.from('requests').delete().eq('id', requestId)

    if (deleteError) {
      setError('Грешка при изтриване. Опитай отново.')
      setLoading(false)
      return
    }

    router.push('/requests?tab=mine')
    router.refresh()
  }

  return (
    <div>
      <button
        onClick={handleDelete}
        disabled={loading}
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger/25 px-3 text-sm font-medium text-danger transition-colors hover:bg-danger-soft disabled:opacity-60"
      >
        <Trash2 size={13} />
        {loading ? 'Изтриване...' : 'Изтрий заявката'}
      </button>
      {error && <p role="alert" className="mt-1.5 text-[13px] text-danger">{error}</p>}
    </div>
  )
}
