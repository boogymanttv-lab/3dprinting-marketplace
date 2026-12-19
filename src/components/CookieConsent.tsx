'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { getAnalyticsConsent, saveAnalyticsConsent, subscribeToAnalyticsConsent } from '@/lib/analytics'
import { browserCookieAllowed, saveBrowserPrivacy } from '@/lib/browser-privacy'
import { reportOptionalConsent } from '@/lib/foundation/consent-client'

const SETTINGS = '3dprintingbg:cookie-settings'
const button = 'min-h-10 rounded-lg border border-line-strong px-3 py-2 text-sm font-semibold text-ink hover:border-ink focus-visible:outline-2'
const initial = () => ({
  functional: browserCookieAllowed('functional'),
  analytics: getAnalyticsConsent() === 'granted',
  advertising: browserCookieAllowed('advertising'),
})
type Choice = ReturnType<typeof initial>
const categories = [
  ['functional', 'Функционални', 'На това устройство се помнят до 12 разгледани обяви (до оттегляне или изчистване на браузъра) и последният раздел в таблото (30 дни).'],
  ['analytics', 'Аналитични', 'Google Analytics 4 измерва посещенията с printingbg_ga и printingbg_ga_* до 180 дни. Рефералната програма използва случаен код в текущия таб за свързване на посещение с регистрация до 24 часа.'],
  ['advertising', 'Маркетингови и рекламни', '3DPrintingBG измерва показвания и кликвания върху реклами. Записът ad:imp:* е само за текущата сесия; дневният сървърен идентификатор се изчиства след три дни.'],
] as const

export function CookieSettingsButton() {
  return <button type="button" className="text-sm text-muted hover:text-ink"
    onClick={() => window.dispatchEvent(new Event(SETTINGS))}>Настройки на бисквитките</button>
}

export function CookieConsent() {
  const [settings, setSettings] = useState<Choice | null>(null)
  const consent = useSyncExternalStore(subscribeToAnalyticsConsent, getAnalyticsConsent, () => null)
  useEffect(() => {
    const open = () => setSettings(initial())
    window.addEventListener(SETTINGS, open)
    return () => { window.removeEventListener(SETTINGS, open) }
  }, [])
  useEffect(() => {
    // Keep the pre-hydration marker in sync when a choice is changed or cleared
    // in another tab. The marker never grants consent to any technology.
    document.documentElement.toggleAttribute('data-consent-saved', getAnalyticsConsent() !== null)
  }, [consent])
  if (consent && !settings) return null

  function save(choice: Choice) {
    const previous = initial()
    reportOptionalConsent('personalization', previous.functional, choice.functional, !!consent)
    reportOptionalConsent('advertising', previous.advertising, choice.advertising, !!consent)
    saveBrowserPrivacy(choice.functional, choice.advertising)
    saveAnalyticsConsent(choice.analytics ? 'granted' : 'denied')
    setSettings(null)
  }

  return <section aria-label="Настройки на бисквитките" data-consent-prompt={settings ? undefined : ''} className="fixed inset-x-0 bottom-0 z-[200] p-4 pb-24 md:pb-4">
    <div className="mx-auto max-h-[60dvh] max-w-3xl space-y-3 overflow-y-auto rounded-xl border border-line bg-white p-4 shadow-overlay md:p-5">
      <p className="text-sm text-ink">Избираш кои незадължителни технологии да използва сайтът. Можеш да промениш избора по всяко време.{' '}
        <Link prefetch={false} href="/privacy" className="underline">Политика за поверителност</Link></p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => save({ functional: true, analytics: true, advertising: true })}>Приеми всички</button>
        <button type="button" className={button} onClick={() => save({ functional: false, analytics: false, advertising: false })}>Откажи незадължителните</button>
        <button type="button" className={button} aria-expanded={!!settings} onClick={() => setSettings(initial())}>Персонализирай настройките</button>
      </div>
      {settings && <div className="space-y-3 border-t border-line pt-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => setSettings({ functional: true, analytics: true, advertising: true })}>Избери всички</button>
          <button type="button" className={button} onClick={() => setSettings({ functional: false, analytics: false, advertising: false })}>Откажи незадължителните</button>
        </div>
        <details className="text-sm"><summary className="font-semibold">Строго необходими · винаги активни</summary>
          <p>Supabase съхранява сесията според срока на входа. 3DPrintingBG пази количката на устройството до изчистване, избора ти в printingbg_privacy_v1 за 180 дни и аналитичния избор локално до промяна.</p>
        </details>
        {categories.map(([key, title, description]) => <div key={key} className="space-y-1">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={settings[key]} onChange={event => {
              const enabled = event.target.checked
              setSettings(previous => previous && ({ ...previous, [key]: enabled }))
            }} />{title}
          </label>
          <details className="text-sm text-muted"><summary>Технологии, доставчици и срокове</summary>{description}</details>
        </div>)}
        <button type="button" className={button} onClick={() => save(settings)}>Запази избора</button>
        {consent && <button type="button" className={button} onClick={() => setSettings(null)}>Затвори</button>}
      </div>}
    </div>
  </section>
}
