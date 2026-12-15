'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Heart } from 'lucide-react'

interface Props {
  listingId: string
}

export function FavoriteButton({ listingId }: Props) {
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
      window.location.href = '/login'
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
      className="absolute top-2.5 right-2.5 inline-flex size-9 items-center justify-center rounded-full border border-line bg-white/95 text-ink shadow-xs transition-[transform,background-color] duration-150 hover:bg-white disabled:scale-95"
    >
      <Heart
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className={isFav ? 'fill-danger text-danger' : 'text-ink'}
      />
    </button>
  )
}
