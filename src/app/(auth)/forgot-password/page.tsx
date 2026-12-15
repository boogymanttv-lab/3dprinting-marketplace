'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Turnstile } from '@/components/Turnstile'
import { OtpInput } from '@/components/OtpInput'
import { AuthShell, AuthAlert } from '@/components/auth/AuthShell'
import { Field, Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'

// Възстановяване на парола с 8-цифрен код по имейл (същият стил като регистрацията).
// Изисква шаблонът "Reset password" в Supabase да съдържа {{ .Token }}.
export default function ForgotPasswordPage() {
  const router = useRouter()
  const [step, setStep] = useState<'email' | 'reset'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [captchaReset, setCaptchaReset] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const captchaRequired = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

  async function sendCode(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (captchaRequired && !captchaToken) {
      setError('Моля, потвърди, че не си робот.')
      return
    }
    setLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      captchaToken: captchaToken ?? undefined,
    })
    setLoading(false)

    if (error) {
      const msg = error.message.toLowerCase()
      if (error.code === 'captcha_failed' || msg.includes('captcha')) {
        setError('Проверката „не съм робот“ не успя. Опитай отново.')
      } else if (error.status === 429 || msg.includes('rate limit')) {
        setError('Твърде много опити. Изчакай малко и опитай пак.')
      } else {
        setError('Грешка при изпращане. Опитай отново.')
      }
      setCaptchaToken(null)
      setCaptchaReset(k => k + 1)
      return
    }
    // Не разкриваме дали имейлът съществува — винаги преминаваме към въвеждане на код
    setStep('reset')
  }

  async function resetPassword(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (code.length !== 8) { setError('Въведи всичките 8 цифри от кода.'); return }
    if (password.length < 8) { setError('Паролата трябва да е поне 8 символа.'); return }
    if (password !== confirm) { setError('Паролите не съвпадат.'); return }

    setLoading(true)
    const supabase = createClient()
    const { error: otpError } = await supabase.auth.verifyOtp({ email, token: code, type: 'recovery' })
    if (otpError) {
      setError('Кодът е грешен или е изтекъл.')
      setLoading(false)
      return
    }
    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      setError(updateError.message.toLowerCase().includes('different')
        ? 'Новата парола трябва да е различна от старата.'
        : 'Грешка при смяна на паролата. Опитай отново.')
      setLoading(false)
      return
    }
    router.push('/')
    router.refresh()
  }

  return (
    <AuthShell
      title="Забравена парола"
      description={step === 'email' ? 'Въведи имейла си и ще ти изпратим 8-цифрен код.' : <>Изпратихме код на <strong className="font-medium text-ink">{email}</strong>.</>}
      footer={<Link href="/login" className="font-medium text-ink underline-offset-4 hover:underline">← Обратно към вход</Link>}
    >
      <form onSubmit={step === 'email' ? sendCode : resetPassword} className="space-y-5">
        {error && <AuthAlert>{error}</AuthAlert>}

        {step === 'email' ? (
          <>
            <Field label="Имейл">
              {p => <Input {...p} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />}
            </Field>
            <Turnstile onVerify={setCaptchaToken} onExpire={() => setCaptchaToken(null)} resetKey={captchaReset} />
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading} disabled={captchaRequired && !captchaToken}>
              {loading ? 'Изпращане…' : 'Изпрати код'}
            </Button>
          </>
        ) : (
          <>
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Код от имейла</p>
              <OtpInput value={code} onChange={setCode} length={8} />
            </div>
            <Field label="Нова парола" hint="Поне 8 символа.">
              {p => <Input {...p} type="password" required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Поне 8 символа" />}
            </Field>
            <Field label="Повтори паролата">
              {p => <Input {...p} type="password" required autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="••••••••" />}
            </Field>
            <Button type="submit" variant="primary" size="lg" className="w-full" loading={loading}>
              {loading ? 'Запазване…' : 'Смени паролата и влез'}
            </Button>
            <button type="button" onClick={() => { setStep('email'); setCode(''); setError('') }} className="w-full text-[13px] font-medium text-muted hover:text-ink">
              Не получи код? Опитай отново
            </button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
