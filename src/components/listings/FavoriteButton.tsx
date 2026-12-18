'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Heart } from 'lucide-react'

interface Props {
  listingId: string
  /** 'overlay' sits on a card image; 'labeled' is an inline button with text (product page). */
  variant?: 'overlay' | 'labeled'
}

export function FavoriteButton({ listingId, variant = 'overlay' }: Props) {
  const [isFav, setIsFav] = useState(false)
  const [loading, setLoading] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return
      setUserId(data.user.id)
      supabase
        .from('favorites')
        .select('listing_id')
        .eq('user_id', data.user.id)
        .eq('listing_id', listingId)
        .maybeSingle()
        .then(({ data: fav }) => setIsFav(!!fav))
    })
  }, [listingId])

  async function toggle(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!userId) {
      window.location.href = `/login?redirectTo=${encodeURIComponent(window.location.pathname)}`
      return
    }
    setLoading(true)
    const supabase = createClient()
    if (isFav) {
      await supabase.from('favorites').delete()
        .eq('user_id', userId).eq('listing_id', listingId)
      setIsFav(false)
    } else {
      await supabase.from('favorites').insert({ user_id: userId, listing_id: listingId })
      setIsFav(true)
    }
    setLoading(false)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={loading}
      aria-pressed={isFav}
      aria-label={isFav ? 'Премахни от любими' : 'Добави в любими'}
      title={isFav ? 'Премахни от любими' : 'Добави в любими'}
      className={variant === 'labeled'
        ? 'inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-white px-3.5 text-sm font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-60'
        : 'absolute z-20 top-2.5 right-2.5 inline-flex size-10 items-center justify-center rounded-full border border-line bg-white/95 text-ink shadow-xs transition-[transform,background-color] duration-150 hover:bg-white disabled:scale-95'}
    >
      <Heart
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className={isFav ? 'fill-danger text-danger' : 'text-ink'}
      />
      {variant === 'labeled' && (isFav ? 'В любими' : 'Добави в любими')}
    </button>
  )
}
