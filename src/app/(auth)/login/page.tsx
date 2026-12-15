'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Turnstile } from '@/components/Turnstile'
import { LogoMark } from '@/components/LogoMark'
import { trackAnalytics } from '@/lib/analytics'

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const redirectTo = searchParams.get('redirectTo') || '/'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [captchaReset, setCaptchaReset] = useState(0)

  const captchaRequired = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (captchaRequired && !captchaToken) {
      setError('Моля, потвърди, че не си робот.')
      return
    }

    setLoading(true)

    const supabase = createClient()
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: captchaToken ?? undefined },
    })

    if (error) {
      if (error.code === 'email_not_confirmed' || error.message.toLowerCase().includes('email not confirmed')) {
        setError('Имейлът ти още не е потвърден. Провери пощата си за линк за потвърждение.')
      } else if (error.code === 'invalid_credentials') {
        setError('Грешен имейл или парола.')
      } else if (error.code === 'captcha_failed' || error.message.toLowerCase().includes('captcha')) {
        setError('Проверката „не съм робот“ не успя. Опитай отново.')
      } else if (error.status === 429 || error.code === 'over_request_rate_limit') {
        setError('Твърде много опити. Изчакай малко и опитай пак.')
      } else {
        setError('Грешка при влизане. Опитай отново.')
      }
      // Токенът е за еднократна употреба — нужен е нов след всеки неуспешен опит
      setCaptchaToken(null)
      setCaptchaReset(k => k + 1)
      setLoading(false)
      return
    }

    if (data.session) trackAnalytics('login', { method: 'email' })
    // Ако акаунтът е бил временно затворен, влизането го връща автоматично
    try { await fetch('/api/account/reactivate', { method: 'POST' }) } catch {}

    router.push(redirectTo)
    router.refresh()
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="mx-auto mb-4 w-14 h-14"><LogoMark size={56} /></div>
          <h1 className="text-2xl font-black">Вход в 3DPrintingBG</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
            Влез в акаунта си
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border p-8 space-y-4"
          style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>

          {error && (
            <div className="rounded-lg px-4 py-3 text-sm"
              style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.2)' }}>
              {error}
            </div>
          )}

          <div>
            <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>Имейл</label>
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none transition-colors"
              style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }}
              onFocus={e => e.target.style.borderColor = 'var(--accent)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>Парола</label>
            <input
              type="password"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none transition-colors"
              style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }}
              onFocus={e => e.target.style.borderColor = 'var(--accent)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
              placeholder="••••••••"
            />
          </div>

          <Turnstile onVerify={setCaptchaToken} onExpire={() => setCaptchaToken(null)} resetKey={captchaReset} />

          <div className="text-right -mt-1">
            <Link href="/forgot-password" className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
              Забравена парола?
            </Link>
          </div>

          <button
            type="submit"
            disabled={loading || (captchaRequired && !captchaToken)}
            className="w-full py-3 rounded-lg text-sm font-bold transition-opacity"
            style={{
              background: 'var(--accent)', color: 'var(--on-accent)',
              opacity: (loading || (captchaRequired && !captchaToken)) ? 0.7 : 1,
            }}
          >
            {loading ? 'Влизане...' : 'Влез'}
          </button>

          <p className="text-center text-sm" style={{ color: 'var(--muted)' }}>
            Нямаш акаунт?{' '}
            <Link href="/register" style={{ color: 'var(--accent)' }} className="font-semibold">
              Регистрирай се
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}
