'use client'

import { CONSENT_TEXT_VERSION } from '@/lib/foundation/consent'
import { safeInternalPath } from '@/lib/safe-redirect'

import { trackAnalytics } from '@/lib/analytics'
import { ReferralVisit } from '@/components/referrals/ReferralActions'
import { claimPendingReferral } from '@/lib/referral-claim'

import { useEffect, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Turnstile } from '@/components/Turnstile'
import { OtpInput } from '@/components/OtpInput'
import { AuthShell, AuthAlert } from '@/components/auth/AuthShell'
import { Field, Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'

export default function RegisterPage() {
  const [step, setStep] = useState<'form' | 'verify'>('form')
  const [form, setForm] = useState({ full_name: '', email: '', password: '', confirm: '' })
  const [agreed, setAgreed] = useState(false)
  const [marketing, setMarketing] = useState(false)
  const [useReferral, setUseReferral] = useState(false)
  const referral = useSyncExternalStore(() => () => {}, () => new URLSearchParams(window.location.search).get('ref') ?? '', () => '')
  const validReferral = /^[a-f0-9]{32}$/.test(referral)
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [captchaReset, setCaptchaReset] = useState(0)
  // Browser-only value: false on the server and during hydration, then read from the address bar.
  const hasPromo = useSyncExternalStore(() => () => {}, () => !!new URLSearchParams(window.location.search).get('promo'), () => false)

  const captchaRequired = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

  const update = (field: string) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (form.password !== form.confirm) {
      setError('Паролите не съвпадат.')
      return
    }
    if (form.password.length < 8) {
      setError('Паролата трябва да е поне 8 символа.')
      return
    }
    if (!agreed) {
      setError('Трябва да се съгласиш с Общите условия и Политиката за поверителност.')
      return
    }
    if (captchaRequired && !captchaToken) {
      setError('Моля, потвърди, че не си робот.')
      return
    }

    setLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        data: { full_name: form.full_name, ...(validReferral && useReferral ? { referral_code: referral, referral_opt_in: true } : {}) },
        captchaToken: captchaToken ?? undefined,
      },
    })

    setLoading(false)
    if (!error) {
      try { if (validReferral && useReferral) sessionStorage.setItem('printingbg:pending-referral', referral); else sessionStorage.removeItem('printingbg:pending-referral') } catch { /* Storage unavailable */ }
    }

    if (error) {
      const msg = error.message.toLowerCase()
      if (error.code === 'user_already_exists' || msg.includes('already registered')) {
        setError('Този имейл вече е регистриран. Влез или използвай „Забравена парола“.')
      } else if (error.code === 'captcha_failed' || msg.includes('captcha')) {
        setError('Проверката „не съм робот“ не успя. Опитай отново.')
      } else if (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') {
        setError('Твърде много опити. Изчакай малко и опитай пак.')
      } else {
        setError(error.message)
      }
      // Токенът е за еднократна употреба — нужен е нов след неуспешен опит
      setCaptchaToken(null)
      setCaptchaReset(k => k + 1)
      return
    }

    setStep('verify')
  }

  const fields = [
    { label: 'Име и фамилия', field: 'full_name', type: 'text', placeholder: 'Иван Иванов', autoComplete: 'name', hint: undefined },
    { label: 'Имейл', field: 'email', type: 'email', placeholder: 'you@example.com', autoComplete: 'email', hint: 'Ще изпратим 8-цифрен код за потвърждение.' },
    { label: 'Парола', field: 'password', type: 'password', placeholder: 'Поне 8 символа', autoComplete: 'new-password', hint: 'Поне 8 символа.' },
    { label: 'Повтори паролата', field: 'confirm', type: 'password', placeholder: '••••••••', autoComplete: 'new-password', hint: undefined },
  ] as const

  return (
    <AuthShell
      title={step === 'form' ? 'Създай акаунт' : 'Потвърди имейла си'}
      description={step === 'form' ? 'Безплатно е. С един акаунт купуваш, публикуваш заявки и можеш да отвориш магазин.' : 'Последна стъпка преди да влезеш.'}
      footer={step === 'form' ? <>Вече имаш акаунт? <Link href="/login" className="font-medium text-ink underline-offset-4 hover:underline">Влез</Link></> : undefined}
    >
      {validReferral && <ReferralVisit code={referral} />}
      {step === 'form' ? (
        <form onSubmit={handleSubmit} className="space-y-5">
          {hasPromo && <AuthAlert tone="info">Регистрираш се с промо линк — след потвърждението ще можеш да отвориш магазин с безплатен период.</AuthAlert>}
          {error && <AuthAlert>{error}</AuthAlert>}

          {fields.map(({ label, field, type, placeholder, autoComplete, hint }) => (
            <Field key={field} label={label} hint={hint}>
              {p => <Input {...p} type={type} required autoComplete={autoComplete} value={form[field]} onChange={update(field)} placeholder={placeholder} />}
            </Field>
          ))}

          <label className="flex cursor-pointer items-start gap-3 text-sm text-muted select-none">
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[#0A0A0A]" />
            <span>
              Съгласен съм с <Link href="/terms" target="_blank" className="font-medium text-ink underline underline-offset-2">Общите условия</Link> и{' '}
              <Link href="/privacy" target="_blank" className="font-medium text-ink underline underline-offset-2">Политиката за поверителност</Link>.
            </span>
          </label>

          <label className="flex items-start gap-3 text-sm text-muted">
            <input type="checkbox" checked={marketing} onChange={event => setMarketing(event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-[#0A0A0A]" />
            Желая да получавам новини, предложения и информация за новите функционалности на 3DPrintingBG.
          </label>

          {validReferral && <label className="flex items-start gap-3 text-sm text-muted"><input type="checkbox" checked={useReferral} onChange={e => setUseReferral(e.target.checked)} className="mt-0.5 size-4" />Отбележи, че си поканен чрез тази връзка. Поканилият ще вижда само общия брой регистрации.</label>}
          <Turnstile onVerify={setCaptchaToken} onExpire={() => setCaptchaToken(null)} resetKey={captchaReset} />

          <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} disabled={!agreed || (captchaRequired && !captchaToken)}>
            {loading ? 'Регистрация…' : 'Създай акаунт'}
          </Button>
        </form>
      ) : (
        <VerifyStep email={form.email} marketing={marketing} onBack={() => setStep('form')} />
      )}
    </AuthShell>
  )
}

function VerifyStep({ email, marketing, onBack }: { email: string; marketing: boolean; onBack: () => void }) {
  const router = useRouter()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [resendCooldown, setResendCooldown] = useState(0)
  const [resendMessage, setResendMessage] = useState('')

  useEffect(() => {
    if (resendCooldown <= 0) return
    const t = setTimeout(() => setResendCooldown(s => s - 1), 1000)
    return () => clearTimeout(t)
  }, [resendCooldown])

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    if (code.length !== 8) {
      setError('Въведи всичките 8 цифри от кода.')
      return
    }

    setLoading(true)
    const supabase = createClient()
    const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'signup' })
    if (error) {
      setLoading(false)
      setError(error.message.includes('expired') || error.message.includes('invalid')
        ? 'Кодът е грешен или е изтекъл. Провери го отново или изпрати нов.'
        : error.message)
      return
    }

    if (data.user) trackAnalytics('sign_up', { method: 'email' })
    if (data.session) {
      try {
        if (await claimPendingReferral(supabase, data.user, true)) trackAnalytics('referral_registered', undefined)
      } catch { /* Referral attribution is optional. */ }
    }

    // Промо линк (/register?promo=КОД) → закачаме промото и водим към отваряне на магазин
    const requested = safeInternalPath(new URLSearchParams(window.location.search).get('redirectTo'), '/')
    let dest = requested !== '/' ? requested : '/?registered=1'
    try {
      const promo = new URLSearchParams(window.location.search).get('promo')
      if (promo) {
        const res = await fetch('/api/promo/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: promo }),
        })
        const data = await res.json()
        if (data.claimed) dest = '/open-shop'
      }
    } catch {}

    if (marketing && data.session) {
      const result = await fetch('/api/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ purposes: ['marketing_email'], decision: 'granted', textVersion: CONSENT_TEXT_VERSION, source: 'account' }),
      }).catch(() => null)
      if (!result?.ok) dest = '/account/privacy?marketing=retry'
    }

    router.push(dest)
    router.refresh()
  }

  async function handleResend() {
    setResending(true)
    setError('')
    setResendMessage('')
    const supabase = createClient()
    const { error } = await supabase.auth.resend({ type: 'signup', email })
    setResending(false)

    if (error) {
      setError('Грешка при изпращане на нов код. Опитай отново след малко.')
      return
    }

    setResendMessage('Изпратихме нов код на имейла ти.')
    setResendCooldown(30)
  }

  return (
    <div className="space-y-6">
      <p className="text-[15px] text-muted">
        Изпратихме 8-цифрен код на <strong className="font-medium text-ink">{email}</strong>. Въведи го, за да активираш акаунта си.
      </p>

      <form onSubmit={handleVerify} className="space-y-5">
        <OtpInput value={code} onChange={setCode} length={8} />
        {error && <AuthAlert>{error}</AuthAlert>}
        {resendMessage && !error && <AuthAlert tone="success">{resendMessage}</AuthAlert>}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} disabled={code.length !== 8}>
          {loading ? 'Проверка…' : 'Активирай акаунта'}
        </Button>
      </form>

      <div className="flex items-center justify-between text-[13px]">
        <button type="button" onClick={onBack} className="font-medium text-muted hover:text-ink">← Промени имейла</button>
        <button type="button" onClick={handleResend} disabled={resending || resendCooldown > 0}
          className="font-medium text-ink hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline">
          {resendCooldown > 0 ? `Нов код след ${resendCooldown} с` : resending ? 'Изпращане…' : 'Изпрати нов код'}
        </button>
      </div>
    </div>
  )
}
