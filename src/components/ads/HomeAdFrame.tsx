import { createClient } from '@/lib/supabase/server'
import type { PublicAd } from '@/lib/ads'
import { AdSlot } from './AdSlot'

async function getLiveAds(): Promise<PublicAd[]> {
  try {
    const supabase = await createClient()
    // RLS exposes only campaigns that are active and inside their dates.
    const { data } = await supabase.from('ad_campaigns')
      .select('id, title, advertiser, slot, image_url, image_alt, target_url')
      .eq('kind', 'banner').in('slot', ['home_left', 'home_right']).order('starts_at', { ascending: false }).limit(10)
    return (data ?? []) as PublicAd[]
  } catch {
    return []
  }
}

/**
 * Side ad positions for wide screens. The page content keeps its width: ads live only in the free space left and
 * right of the 1240 px content column, from 1560 px up (>=160 px per side), and nothing is rendered without an
 * active campaign. Below the breakpoint the ads are not rendered visible at all (no layout use on mobile).
 */
export async function HomeAdFrame({ children }: { children: React.ReactNode }) {
  const ads = await getLiveAds()
  const left = ads.find(a => a.slot === 'home_left')
  const right = ads.find(a => a.slot === 'home_right')
  if (!left && !right) return <>{children}</>

  const side = (ad: PublicAd | undefined, pos: 'left-0' | 'right-0') => ad && (
    <div className={`pointer-events-none absolute inset-y-0 ${pos} z-[1] hidden w-[calc((100%-1240px)/2)] min-[1560px]:block`}>
      <div className="pointer-events-auto sticky top-24 mx-auto w-[min(300px,calc(100%-32px))] pt-10">
        <AdSlot ad={ad} />
      </div>
    </div>
  )

  return (
    <div className="relative">
      {children}
      {side(left, 'left-0')}
      {side(right, 'right-0')}
    </div>
  )
}
