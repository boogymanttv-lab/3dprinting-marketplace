import { getBanner } from '@/lib/ads-public'
import type { PublicAd } from '@/lib/ads'
import { AdSlot } from './AdSlot'

export async function HomeAdFrame({ children }: { children: React.ReactNode }) {
  const [left, right] = await Promise.all([getBanner('home_left'), getBanner('home_right')])
  if (!left && !right) return <>{children}</>

  // Match the center column width and breakpoint in globals.css.
  const side = (ad: PublicAd | null, position: 'left-0' | 'right-0') => ad && (
    <div className={`pointer-events-none absolute inset-y-0 ${position} z-[1] hidden w-[calc((100%-1240px)/2)] min-[1560px]:block`}>
      <div className="pointer-events-auto sticky top-24 mx-auto w-[min(300px,calc(100%-32px))] pt-10">
        <AdSlot ad={ad} />
      </div>
    </div>
  )

  return (
    <div className="home-with-side-ads relative">
      {children}
      {side(left, 'left-0')}
      {side(right, 'right-0')}
    </div>
  )
}
