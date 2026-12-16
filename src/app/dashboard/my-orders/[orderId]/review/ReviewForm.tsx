'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Field, Textarea } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'

interface Props {
  orderId: string
  shopId: string
  listingId: string
  listingTitle: string
  shopName: string
}

export function ReviewForm({ orderId, shopId, listingId, listingTitle, shopName }: Props) {
  const router = useRouter()
  const [rating, setRating] = useState(0)
  const [hovered, setHovered] = useState(0)
  const [comment, setComment] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (rating === 0) { setError('Избери оценка'); return }

    setLoading(true)
    setError('')

    const res = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, shopId, listingId, rating, comment }),
    })

    if (res.ok) {
      router.push('/dashboard/my-orders')
      router.refresh()
    } else {
      const data = await res.json()
      setError(data.error ?? 'Грешка при запазване')
      setLoading(false)
    }
  }

  const stars = [1, 2, 3, 4, 5]
  const STAR_LABELS = ['', 'Лошо', 'Не е добро', 'Добре', 'Много добро', 'Отлично']

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Product being reviewed */}
      <div className="rounded-lg bg-subtle p-4">
        <p className="text-xs text-muted">Оценяваш</p>
        <p className="mt-0.5 text-sm font-medium text-ink">{listingTitle}</p>
        <p className="mt-0.5 text-xs text-muted">от {shopName}</p>
      </div>

      <fieldset>
        <legend className="mb-3 text-sm font-medium text-ink">Оценка <span aria-hidden="true">*</span></legend>
        <div className="flex items-center gap-1">
          {stars.map(star => (
            <button key={star} type="button" onClick={() => setRating(star)} onMouseEnter={() => setHovered(star)} onMouseLeave={() => setHovered(0)}
              aria-label={`${star} от 5`} aria-pressed={rating === star}
              className={`inline-flex size-10 items-center justify-center rounded-lg text-3xl leading-none transition-colors ${star <= (hovered || rating) ? 'text-gold' : 'text-line-strong'}`}>★</button>
          ))}
          {(hovered || rating) > 0 && <span className="ml-2 text-sm font-medium text-ink">{STAR_LABELS[hovered || rating]}</span>}
        </div>
      </fieldset>

      <Field label="Коментар" hint={`${comment.length}/1000`}>
        {f => <Textarea {...f} rows={4} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} placeholder="Сподели опита си с продавача и продукта." />}
      </Field>

      {error && <p role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      <div className="flex gap-3">
        <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => router.back()}>Отказ</Button>
        <Button type="submit" size="lg" className="flex-1" disabled={loading || rating === 0} loading={loading}>{loading ? 'Запазване…' : 'Публикувай отзив'}</Button>
      </div>
    </form>
  )
}
