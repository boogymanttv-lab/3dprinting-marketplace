'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { analyticsEnabled, getAnalyticsConsent, saveAnalyticsConsent, subscribeToAnalyticsConsent } from '@/lib/analytics'

const SETTINGS_EVENT = '3dprintingbg:cookie-settings'

export function CookieSettingsButton() {
  if (!analyticsEnabled) return null
  return (
    <button type="button" className="text-xs hover:underline cursor-pointer" style={{ color: 'var(--muted)' }}
      onClick={() => window.dispatchEvent(new Event(SETTINGS_EVENT))}>
      Настройки на бисквитките
    </button>
  )
}

export function CookieConsent() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const consent = useSyncExternalStore(subscribeToAnalyticsConsent, getAnalyticsConsent, () => null)

  useEffect(() => {
    function openSettings() { setSettingsOpen(true) }
    window.addEventListener(SETTINGS_EVENT, openSettings)
    // Keep the floating banner out of the server HTML until the saved choice is known.
    const frame = requestAnimationFrame(() => setReady(true))
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener(SETTINGS_EVENT, openSettings)
    }
  }, [])

  if (!analyticsEnabled || !ready || (consent && !settingsOpen)) return null

  return (
    <section aria-label="Настройки на бисквитките"
      className="fixed bottom-0 left-0 right-0 z-[200] p-4 md:pb-4 pb-24"
      style={{ background: 'transparent' }}
    >
      <div
        className="max-w-3xl mx-auto rounded-2xl border p-4 md:p-5 shadow-2xl flex flex-col md:flex-row items-start md:items-center gap-4"
        style={{ background: 'var(--card)', borderColor: 'var(--border)' }}
      >
        <p className="text-sm flex-1" style={{ color: 'var(--text)' }}>
          Необходимите бисквитки поддържат входа и сесиите. С твое съгласие използваме Google Analytics, за да измерваме посещенията и действията в сайта. Можеш да промениш избора си по всяко време. Прочети повече в{' '}
          <Link href="/privacy" style={{ color: 'var(--accent)' }} className="font-semibold">
            Политиката за поверителност
          </Link>.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { saveAnalyticsConsent('denied'); setSettingsOpen(false) }}
            className="px-4 py-2.5 rounded-xl border text-sm font-bold cursor-pointer"
            style={{ background: 'var(--bg2)', color: 'var(--text)', borderColor: 'var(--border)' }}>
            Отказвам аналитични
          </button>
          <button type="button" onClick={() => { saveAnalyticsConsent('granted'); setSettingsOpen(false) }}
            className="px-4 py-2.5 rounded-xl border text-sm font-bold cursor-pointer"
            style={{ background: 'var(--bg2)', color: 'var(--text)', borderColor: 'var(--border)' }}>
            Приемам аналитични
          </button>
          {settingsOpen && consent && (
            <button type="button" onClick={() => setSettingsOpen(false)} className="px-2 text-sm cursor-pointer" style={{ color: 'var(--muted)' }}>
              Затвори
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
