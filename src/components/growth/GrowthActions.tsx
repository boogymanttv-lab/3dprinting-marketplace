'use client'

import Link from 'next/link'
import { useEffect, useState, useTransition } from 'react'
import { getShopFollow, setShopFollow, saveSearch, updateGrowthPreference, setReferralEnabled } from '@/app/actions/growth'
import { trackAnalytics } from '@/lib/analytics'

const button = 'rounded-lg border border-line-strong px-3 py-2 text-sm font-medium hover:border-ink disabled:opacity-50'

export function FollowShop({ id }: { id: string }) {
  const [state, setState] = useState<{ signedIn: boolean; following: boolean } | null>(null)
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  useEffect(() => {
    let active = true
    getShopFollow(id).then(result => { if (active) setState(result) }).catch(() => { if (active) setError('Неуспешна проверка.') })
    return () => { active = false }
  }, [id])
  if (!state) return error ? <span role="alert">{error}</span> : null
  if (!state.signedIn) return <Link className={button} href={`/login?redirectTo=${encodeURIComponent('/account/growth')}`}>Влез, за да следваш</Link>
  return <div><button className={button} disabled={pending} aria-pressed={state.following} onClick={() => start(async () => {
    const result = await setShopFollow(id, !state.following)
    if (!result.ok) { setError('Промяната не успя. Опитай отново.'); return }
    setError(''); setState({ ...state, following: !state.following })
    if (!state.following) trackAnalytics('store_followed', undefined)
  })}>{state.following ? 'Следваш магазина' : 'Следвай магазина'}</button>{error && <p role="alert">{error}</p>}</div>
}

export function SaveSearch({ query, category = '' }: { query: string; category?: string }) {
  const [message, setMessage] = useState('')
  const [pending, start] = useTransition()
  return <div><button className={button} disabled={pending} onClick={() => start(async () => {
    const result = await saveSearch(query, category)
    setMessage(result.ok ? 'Търсенето е запазено в профила.' : 'Неуспешно запазване. Влез в профила или провери дали вече е запазено.')
    if (result.ok) trackAnalytics('search_saved', undefined)
  })}>Запази търсенето</button><span role="status" className="ml-2 text-sm">{message}</span></div>
}

export function Preference({ kind, id, enabled }: { kind: 'shop' | 'search'; id: string; enabled: boolean }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const change = (value: boolean | null) => start(async () => {
    const r = await updateGrowthPreference(kind, id, value)
    if (!r.ok) setError('Промяната не успя.')
  })
  return <div className="flex flex-wrap gap-2"><button className={button} disabled={pending} onClick={() => change(!enabled)}>{enabled ? 'Спри известията' : 'Включи известия'}</button>
    <button className={button} disabled={pending} onClick={() => change(null)}>Премахни</button>{error && <span role="alert">{error}</span>}</div>
}

export function ReferralControl({ id, enabled }: { id: string; enabled: boolean }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return <div><button className={button} disabled={pending} onClick={() => start(async () => {
    if (!(await setReferralEnabled(id, !enabled)).ok) setError('Промяната не успя.')
  })}>{enabled ? 'Спри кода' : 'Активирай кода'}</button>{error && <span role="alert">{error}</span>}</div>
}

export function SharePublic({ url }: { url: string }) {
  const [message, setMessage] = useState('')
  return <button className={button} onClick={async () => {
    try { await navigator.clipboard.writeText(url); setMessage('Копирано'); trackAnalytics('public_link_shared', undefined) }
    catch { setMessage('Копирането не успя') }
  }}>{message || 'Копирай връзка'}</button>
}
