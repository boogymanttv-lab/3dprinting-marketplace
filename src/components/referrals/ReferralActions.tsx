'use client'
import { useEffect, useState } from 'react'
import { hasAnalyticsConsent, subscribeToAnalyticsConsent } from '@/lib/analytics'
import { REFERRAL_CODE, SHOP_SLUG } from '@/lib/referrals'

export function ReferralShare({ url }: { url: string }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage('Връзката е копирана.') }
    catch { setMessage('Копирането не успя. Маркирай връзката по-горе.') }
  }
  async function share() {
    if (!navigator.share) { await copy(); return }
    try { await navigator.share({ title: '3DPrintingBG', url }) }
    catch (e) { if (!(e instanceof Error && e.name === 'AbortError')) await copy() }
  }
  const button = 'rounded-xl border border-line-strong px-4 py-2 text-sm font-medium hover:border-ink'
  return <div className="space-y-2"><p className="break-all rounded-lg bg-surface px-3 py-2 text-sm">{url}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={copy}>Копирай връзка</button>
      <button type="button" className={button} onClick={share}>Сподели</button></div>
    <p role="status" className="text-sm text-muted">{message}</p></div>
}

// Reuse the site's analytics consent. A tab records at most one visit per code.
export function ReferralVisit({ code, shop }: { code: string; shop?: string }) {
  useEffect(() => {
    if (!REFERRAL_CODE.test(code) || (shop && !SHOP_SLUG.test(shop))) return
    const record = () => {
      if (!hasAnalyticsConsent()) return
      const key = 'referral-visit:' + code
      let token: string
      try { if (sessionStorage.getItem(key)) return; token = crypto.randomUUID(); sessionStorage.setItem(key, token) } catch { return }
      void fetch('/api/growth/referral-view', { method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json', 'X-PrintingBG-Analytics-Consent': 'granted' },
        body: JSON.stringify({ code, shop, token }),
      }).then(r => { if (!r.ok) try { sessionStorage.removeItem(key) } catch { /* unavailable */ } })
        .catch(() => { try { sessionStorage.removeItem(key) } catch { /* unavailable */ } })
    }
    record()
    return subscribeToAnalyticsConsent(record)
  }, [code, shop])
  return null
}
