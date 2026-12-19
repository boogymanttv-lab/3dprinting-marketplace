'use client'

import { safeInternalPath } from '@/lib/safe-redirect'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Turnstile } from '@/components/Turnstile'
import { AuthShell, AuthAlert } from '@/components/auth/AuthShell'
import { Field, Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { trackAnalytics } from '@/lib/analytics'
import { claimPendingReferral } from '@/lib/referral-claim'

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
  const redirectTo = safeInternalPath(searchParams.get('redirectTo'), '/')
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
    if (data.session && await claimPendingReferral(supabase, data.user)) trackAnalytics('referral_registered', undefined)
    // Ако акаунтът е бил временно затворен, влизането го връща автоматично
    try { await fetch('/api/account/reactivate', { method: 'POST' }) } catch {}

    router.push(redirectTo)
    router.refresh()
  }

  return (
    <AuthShell
      title="Вход"
      description="Влез, за да следиш поръчките, заявките и магазина си."
      footer={<>Нямаш акаунт? <Link href={`/register${redirectTo !== '/' ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ''}`} className="font-medium text-ink underline-offset-4 hover:underline">Регистрирай се</Link></>}
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate={false}>
        {error && <AuthAlert>{error}</AuthAlert>}

        <Field label="Имейл">
          {p => <Input {...p} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />}
        </Field>

        <div>
          <Field label="Парола">
            {p => <Input {...p} type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" />}
          </Field>
          <div className="mt-2 text-right">
            <Link href="/forgot-password" className="text-[13px] font-medium text-muted hover:text-ink">Забравена парола?</Link>
          </div>
        </div>

        <Turnstile onVerify={setCaptchaToken} onExpire={() => setCaptchaToken(null)} resetKey={captchaReset} />

        <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} disabled={captchaRequired && !captchaToken}>
          {loading ? 'Влизане…' : 'Влез'}
        </Button>
      </form>
    </AuthShell>
  )
}
