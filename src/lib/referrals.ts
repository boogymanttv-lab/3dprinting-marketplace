export const REFERRAL_CODE = /^[a-f0-9]{32}$/
export const SHOP_SLUG = /^[a-z0-9-]{1,100}$/
export function referralUrl(code: string, shop?: string) {
  if (!REFERRAL_CODE.test(code) || (shop !== undefined && !SHOP_SLUG.test(shop))) throw new Error('Invalid referral')
  const url = new URL(shop ? '/stores/' + shop : '/register', 'https://www.3dprintingbg.com')
  url.searchParams.set('ref', code)
  return url.toString()
}
export type ReferralSummary = {
  visits: number; shopVisits: number; conversions: number; registrations: number; confirmed: number; shops: number; publicShops: number
  history: { day: string; registrations: number; confirmed: number }[]
}
export type ReferralOverview = {
  total: Omit<ReferralSummary, 'history' | 'shopVisits'>
  sources: { code: string; enabled: boolean; capped: boolean; rapid: boolean; summary: Omit<ReferralSummary, 'history'> }[]
}
