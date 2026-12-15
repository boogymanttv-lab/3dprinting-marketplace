'use client'

import { useState, useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowLeft, Save, LogOut, User, Store, Building2, Lock, Upload, X, CreditCard, ExternalLink, PauseCircle, Trash2, AlertTriangle, Landmark, CheckCircle2 } from 'lucide-react'
import { compressImage } from '@/lib/image-compress'

type Tab = 'profile' | 'shop' | 'company' | 'billing' | 'password'

const inputStyle = {
  background: 'var(--bg2)',
  border: '1px solid var(--border)',
  color: 'var(--text)',
}

// Дефинирани извън компонента — ако бяха вътре, React ги пресъздава при
// всеки render (нов component type всеки път), което demount-ва <input>-а
// при всяко натискане на клавиш и губи фокус (клавиатурата се затваря).
function Field({ label, value, onChange, type = 'text', placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void;
  type?: string; placeholder?: string
}) {
  return (
    <div>
      <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>{label}</label>
      <input
        type={type} value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none transition-colors"
        style={inputStyle}
        onFocus={e => e.target.style.borderColor = 'var(--accent)'}
        onBlur={e => e.target.style.borderColor = 'var(--border)'}
      />
    </div>
  )
}

function TextArea({ label, value, onChange, placeholder = '' }: {
  label: string; value: string; onChange: (v: string) => void; placeholder?: string
}) {
  return (
    <div>
      <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>{label}</label>
      <textarea
        rows={3} value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none resize-none transition-colors"
        style={inputStyle}
        onFocus={e => e.target.style.borderColor = 'var(--accent)'}
        onBlur={e => e.target.style.borderColor = 'var(--border)'}
      />
    </div>
  )
}

export default function SettingsPage() {
  const router = useRouter()
  const [supabase] = useState(createClient)
  const [tab, setTab] = useState<Tab>('profile')
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')

  const [profile, setProfile] = useState({ full_name: '', phone: '', city: '', email: '' })
  const [shop, setShop] = useState({ name: '', description: '', city: '', phone: '' })
  const [shopSlug, setShopSlug] = useState('')
  const [urlCopied, setUrlCopied] = useState(false)
  const [company, setCompany] = useState({ company_name: '', eik: '', vat_number: '', company_address: '' })
  const [passwords, setPasswords] = useState({ current: '', newPass: '', confirm: '' })
  const [shopId, setShopId] = useState<string | null>(null)
  const [hasShop, setHasShop] = useState(false)
  const [logoUrl, setLogoUrl] = useState('')
  const [bannerUrl, setBannerUrl] = useState('')
  const [logoUploading, setLogoUploading] = useState(false)
  const [bannerUploading, setBannerUploading] = useState(false)
  const logoInputRef = useRef<HTMLInputElement>(null)
  const bannerInputRef = useRef<HTMLInputElement>(null)
  const [billing, setBilling] = useState<{
    planName: string; priceMonthly: number; interval: 'monthly' | 'yearly' | null
    expiresAt: string | null; hasStripeCustomer: boolean
  } | null>(null)
  const [portalLoading, setPortalLoading] = useState(false)
  const [connect, setConnect] = useState<{
    onboarded: boolean; chargesEnabled: boolean; payoutsEnabled: boolean; hasAccount: boolean
  } | null>(null)
  const [connectLoading, setConnectLoading] = useState(false)
  const [connectError, setConnectError] = useState('')
  const [accountModal, setAccountModal] = useState<'deactivate' | 'delete' | null>(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [accountActionLoading, setAccountActionLoading] = useState(false)
  const [accountActionError, setAccountActionError] = useState('')

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const { data: profileData } = await supabase.rpc('read_own_profile_settings')
        .maybeSingle<{ full_name: string | null; phone: string | null; city: string | null }>()

      if (profileData) {
        setProfile({
          full_name: profileData.full_name ?? '',
          phone: profileData.phone ?? '',
          city: profileData.city ?? '',
          email: user.email ?? '',
        })
      }

      const { data: shopData } = await supabase
        .from('shops')
        .select('*, plan:plans(name, price_monthly, price_yearly)')
        .eq('owner_id', user.id)
        .maybeSingle()

      if (shopData) {
        setHasShop(true)
        setShopId(shopData.id)
        setShopSlug(shopData.slug ?? '')
        setLogoUrl(shopData.logo_url ?? '')
        setBannerUrl(shopData.banner_url ?? '')
        setShop({
          name: shopData.name ?? '',
          description: shopData.description ?? '',
          city: shopData.city ?? '',
          phone: shopData.phone ?? '',
        })
        setCompany({
          company_name: shopData.company_name ?? '',
          eik: shopData.eik ?? '',
          vat_number: shopData.vat_number ?? '',
          company_address: shopData.company_address ?? '',
        })
        const planInfo = Array.isArray(shopData.plan) ? shopData.plan[0] : shopData.plan
        setBilling({
          planName: planInfo?.name ?? 'Free',
          priceMonthly: planInfo?.price_monthly ?? 0,
          interval: shopData.billing_interval ?? null,
          expiresAt: shopData.plan_expires_at ?? null,
          hasStripeCustomer: !!(shopData.stripe_live_customer_id && shopData.stripe_live_subscription_id) ||
            !!(shopData.stripe_customer_id && shopData.stripe_subscription_id),
        })
        setConnect({
          hasAccount: !!(shopData.stripe_connect_account_id ?? shopData.stripe_live_connect_account_id),
          onboarded: !!(shopData.stripe_connect_account_id ? shopData.stripe_connect_onboarded : shopData.stripe_live_connect_onboarded),
          chargesEnabled: !!(shopData.stripe_connect_account_id ? shopData.stripe_connect_charges_enabled : shopData.stripe_live_connect_charges_enabled),
          payoutsEnabled: !!(shopData.stripe_connect_account_id ? shopData.stripe_connect_payouts_enabled : shopData.stripe_live_connect_payouts_enabled),
        })
      }
    }
    load()
  }, [router, supabase])

  async function saveProfile() {
    setLoading(true); setError(''); setSaved(false)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    const { error } = await supabase.from('profiles').update({
      full_name: profile.full_name,
      phone: profile.phone || null,
      city: profile.city || null,
    }).eq('id', user.id)

    setLoading(false)
    if (error) setError('Грешка при запазване.')
    else setSaved(true)
  }

  async function saveShop() {
    if (!shopId) return
    setLoading(true); setError(''); setSaved(false)

    const { error } = await supabase.from('shops').update({
      name: shop.name,
      description: shop.description || null,
      city: shop.city || null,
      phone: shop.phone || null,
    }).eq('id', shopId)

    setLoading(false)
    if (error) setError('Грешка при запазване.')
    else setSaved(true)
  }

  async function uploadShopImage(
    file: File,
    type: 'logo' | 'banner',
    setUploading: (v: boolean) => void,
    setUrl: (v: string) => void
  ) {
    if (!shopId) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    setUploading(true)
    const compressedFile = await compressImage(file)
    const ext = compressedFile.name.split('.').pop()
    const path = `${user.id}/${type}-${Date.now()}.${ext}`

    const { error: uploadError } = await supabase.storage
      .from('shop-images')
      .upload(path, compressedFile, { upsert: true })

    if (uploadError) {
      setError('Грешка при качване на снимка.')
      setUploading(false)
      return
    }

    const { data: { publicUrl } } = supabase.storage
      .from('shop-images')
      .getPublicUrl(path)

    const column = type === 'logo' ? 'logo_url' : 'banner_url'
    await supabase.from('shops').update({ [column]: publicUrl }).eq('id', shopId)
    setUrl(publicUrl)
    setUploading(false)
    setSaved(true)
  }

  async function removeShopImage(type: 'logo' | 'banner', setUrl: (v: string) => void) {
    if (!shopId) return
    const column = type === 'logo' ? 'logo_url' : 'banner_url'
    await supabase.from('shops').update({ [column]: null }).eq('id', shopId)
    setUrl('')
  }

  async function saveCompany() {
    if (!shopId) return
    setLoading(true); setError(''); setSaved(false)

    const { error } = await supabase.from('shops').update({
      company_name: company.company_name || null,
      eik: company.eik || null,
      vat_number: company.vat_number || null,
      company_address: company.company_address || null,
    }).eq('id', shopId)

    setLoading(false)
    if (error) setError('Грешка при запазване.')
    else setSaved(true)
  }

  async function savePassword() {
    setError('')
    if (passwords.newPass !== passwords.confirm) { setError('Паролите не съвпадат.'); return }
    if (passwords.newPass.length < 8) { setError('Паролата трябва да е поне 8 символа.'); return }

    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password: passwords.newPass })
    setLoading(false)
    if (error) setError(error.message)
    else { setSaved(true); setPasswords({ current: '', newPass: '', confirm: '' }) }
  }

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push('/')
  }

  async function handleDeactivate() {
    setAccountActionLoading(true)
    setAccountActionError('')
    try {
      const res = await fetch('/api/account/deactivate', { method: 'POST' })
      if (!res.ok) throw new Error()
      await supabase.auth.signOut()
      router.push('/?deactivated=1')
    } catch {
      setAccountActionError('Грешка при деактивиране. Опитай отново.')
      setAccountActionLoading(false)
    }
  }

  async function handleDeleteForever() {
    if (deleteConfirmText.trim().toUpperCase() !== 'ИЗТРИЙ') {
      setAccountActionError('Напиши ИЗТРИЙ с главни букви, за да потвърдиш.')
      return
    }
    setAccountActionLoading(true)
    setAccountActionError('')
    try {
      const res = await fetch('/api/account/delete', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setAccountActionError(data.error || 'Грешка при изтриване на акаунта.')
        setAccountActionLoading(false)
        return
      }
      await supabase.auth.signOut()
      router.push('/?account_deleted=1')
    } catch {
      setAccountActionError('Грешка при изтриване на акаунта.')
      setAccountActionLoading(false)
    }
  }

  async function startConnectOnboarding() {
    setConnectLoading(true)
    setConnectError('')
    try {
      const res = await fetch('/api/stripe/connect/onboard', { method: 'POST' })
      const data = await res.json()
      if (data.url) {
        window.location.href = data.url
        return
      }
      setConnectError(data.error || 'Грешка при връзка със Stripe.')
    } catch {
      setConnectError('Грешка при връзка със Stripe.')
    }
    setConnectLoading(false)
  }

  async function openConnectDashboard() {
    setConnectLoading(true)
    setConnectError('')
    try {
      const res = await fetch('/api/stripe/connect/dashboard', { method: 'POST' })
      const data = await res.json()
      if (data.url) {
        window.open(data.url, '_blank')
        setConnectLoading(false)
        return
      }
      setConnectError(data.error || 'Грешка при отваряне на Stripe.')
    } catch {
      setConnectError('Грешка при отваряне на Stripe.')
    }
    setConnectLoading(false)
  }

  async function openBillingPortal() {
    setPortalLoading(true)
    setError('')
    try {
      const res = await fetch('/api/stripe/portal', { method: 'POST' })
      const data = await res.json()
      if (data.url) {
        window.location.href = data.url
        return
      }
      setError(data.error || 'Грешка при отваряне на управлението на плащания.')
    } catch {
      setError('Грешка при отваряне на управлението на плащания.')
    }
    setPortalLoading(false)
  }

  const tabs: { key: Tab; icon: React.ReactNode; label: string; show?: boolean }[] = [
    { key: 'profile', icon: <User size={16} />, label: 'Профил' },
    { key: 'shop', icon: <Store size={16} />, label: 'Магазин', show: hasShop },
    { key: 'company', icon: <Building2 size={16} />, label: 'Фирма', show: hasShop },
    { key: 'billing', icon: <CreditCard size={16} />, label: 'Абонамент', show: hasShop },
    { key: 'password', icon: <Lock size={16} />, label: 'Парола' },
  ]

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <Link href="/dashboard" className="p-2 rounded-lg hover:opacity-80"
          style={{ background: 'var(--bg3)', color: 'var(--text)' }}>
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h1 className="text-2xl font-black">Настройки</h1>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>Управлявай профила и магазина си</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-xl mb-6" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
        {tabs.filter(t => t.show !== false).map(t => (
          <button key={t.key} onClick={() => { setTab(t.key); setSaved(false); setError('') }}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-semibold transition-all"
            style={{
              background: tab === t.key ? 'var(--card)' : 'transparent',
              color: tab === t.key ? 'var(--text)' : 'var(--muted)',
              border: tab === t.key ? '1px solid var(--border)' : '1px solid transparent',
            }}>
            {t.icon} <span className="hidden sm:inline">{t.label}</span>
          </button>
        ))}
      </div>

      <div className="rounded-2xl border p-6 space-y-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        {/* Profile */}
        {tab === 'profile' && (
          <>
            <h2 className="font-bold flex items-center gap-2"><User size={16} /> Лични данни</h2>
            <Field label="Имейл" value={profile.email} onChange={() => {}} placeholder="Не може да се смени тук" />
            <Field label="Пълно име" value={profile.full_name} onChange={v => setProfile(p => ({ ...p, full_name: v }))} placeholder="Иван Иванов" />
            <Field label="Телефон" value={profile.phone} onChange={v => setProfile(p => ({ ...p, phone: v }))} placeholder="+359..." type="tel" />
            <Field label="Град" value={profile.city} onChange={v => setProfile(p => ({ ...p, city: v }))} placeholder="София" />
            <button onClick={saveProfile} disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: loading ? 0.7 : 1 }}>
              <Save size={15} /> {loading ? 'Запазване...' : 'Запази промените'}
            </button>
          </>
        )}

        {/* Shop */}
        {tab === 'shop' && (
          <>
            <h2 className="font-bold flex items-center gap-2"><Store size={16} /> Данни за магазина</h2>

            {/* Banner upload */}
            <div>
              <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>
                Банер <span style={{ fontSize: '11px' }}>(препоръчан размер: 1200 × 300 px)</span>
              </label>
              <div
                className="relative w-full rounded-xl overflow-hidden flex items-center justify-center"
                style={{ height: '120px', background: 'var(--bg3)', border: '2px dashed var(--border)' }}
              >
                {bannerUrl ? (
                  <>
                    <Image src={bannerUrl} alt="Banner" fill className="object-cover" />
                    <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 hover:opacity-100 transition-opacity"
                      style={{ background: 'rgba(0,0,0,0.5)' }}>
                      <button type="button" onClick={() => bannerInputRef.current?.click()}
                        disabled={bannerUploading}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold"
                        style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', cursor: 'pointer' }}>
                        <Upload size={12} /> Смени
                      </button>
                      <button type="button" onClick={() => removeShopImage('banner', setBannerUrl)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold"
                        style={{ background: 'rgba(239,68,68,0.8)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                        <X size={12} /> Премахни
                      </button>
                    </div>
                  </>
                ) : (
                  <button type="button" onClick={() => bannerInputRef.current?.click()}
                    disabled={bannerUploading}
                    className="flex flex-col items-center gap-2"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)' }}>
                    {bannerUploading
                      ? <span className="text-sm">Качване...</span>
                      : <><Upload size={20} /><span className="text-xs">Качи банер (JPG, PNG — макс 5MB)</span></>
                    }
                  </button>
                )}
                <input ref={bannerInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0]
                    if (f) uploadShopImage(f, 'banner', setBannerUploading, setBannerUrl)
                    e.target.value = ''
                  }} />
              </div>
            </div>

            {/* Logo upload */}
            <div>
              <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>
                Лого <span style={{ fontSize: '11px' }}>(препоръчан размер: 200 × 200 px)</span>
              </label>
              <div className="flex items-center gap-4">
                <div
                  className="relative rounded-xl overflow-hidden flex items-center justify-center flex-shrink-0"
                  style={{ width: 80, height: 80, background: 'var(--bg3)', border: '2px dashed var(--border)' }}
                >
                  {logoUrl ? (
                    <>
                      <Image src={logoUrl} alt="Logo" fill className="object-cover" />
                      <button type="button" onClick={() => removeShopImage('logo', setLogoUrl)}
                        className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full flex items-center justify-center"
                        style={{ background: 'rgba(239,68,68,0.85)', color: '#fff', border: 'none', cursor: 'pointer' }}>
                        <X size={10} />
                      </button>
                    </>
                  ) : null}
                </div>
                <div className="flex flex-col gap-2">
                  <button type="button" onClick={() => logoInputRef.current?.click()}
                    disabled={logoUploading}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold"
                    style={{ border: '1.5px solid var(--border)', color: 'var(--muted)', background: 'var(--bg3)', cursor: 'pointer' }}>
                    <Upload size={14} /> {logoUploading ? 'Качване...' : 'Качи лого'}
                  </button>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>JPG, PNG или WebP — макс 2MB</p>
                </div>
                <input ref={logoInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0]
                    if (f) uploadShopImage(f, 'logo', setLogoUploading, setLogoUrl)
                    e.target.value = ''
                  }} />
              </div>
            </div>

            <Field label="Име на магазина *" value={shop.name} onChange={v => setShop(s => ({ ...s, name: v }))} />
            <TextArea label="Описание" value={shop.description} onChange={v => setShop(s => ({ ...s, description: v }))} placeholder="Разкажи на купувачите какво продаваш..." />
            <Field label="Град" value={shop.city} onChange={v => setShop(s => ({ ...s, city: v }))} placeholder="София" />
            <Field label="Телефон" value={shop.phone} onChange={v => setShop(s => ({ ...s, phone: v }))} placeholder="+359..." type="tel" />

            {/* Shop URL — auto-generated, read-only */}
            <div>
              <label className="text-sm block mb-1.5" style={{ color: 'var(--muted)' }}>
                Уебсайт на магазина
              </label>
              <div className="flex items-center gap-2">
                <div
                  className="flex-1 rounded-lg px-3.5 py-2.5 text-sm font-mono truncate"
                  style={{
                    background: 'var(--bg3)',
                    border: '1px solid var(--border)',
                    color: 'var(--muted)',
                    userSelect: 'all',
                  }}
                >
                  {typeof window !== 'undefined' ? `${window.location.origin}/stores/${shopSlug}` : `/stores/${shopSlug}`}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const url = `${window.location.origin}/stores/${shopSlug}`
                    await navigator.clipboard.writeText(url)
                    setUrlCopied(true)
                    setTimeout(() => setUrlCopied(false), 2000)
                  }}
                  className="px-3 py-2.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-colors"
                  style={{
                    background: 'var(--bg3)',
                    border: `1px solid ${urlCopied ? 'var(--green)' : 'var(--border)'}`,
                    color: urlCopied ? 'var(--green)' : 'var(--muted)',
                    cursor: 'pointer',
                  }}
                >
                  {urlCopied ? '✓ Копирано!' : 'Копирай'}
                </button>
              </div>
              <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
                Линкът се генерира автоматично и не може да се промени.
              </p>
            </div>

            <button onClick={saveShop} disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: loading ? 0.7 : 1 }}>
              <Save size={15} /> {loading ? 'Запазване...' : 'Запази промените'}
            </button>
          </>
        )}

        {/* Company */}
        {tab === 'company' && (
          <>
            <h2 className="font-bold flex items-center gap-2"><Building2 size={16} /> Фирмени данни</h2>
            <p className="text-xs" style={{ color: 'var(--muted)' }}>
              Попълни ако издаваш фактури. Данните се показват на купувачите при поръчка.
            </p>
            <Field label="Фирма" value={company.company_name} onChange={v => setCompany(c => ({ ...c, company_name: v }))} placeholder="ЕООД / АД / ЕТ" />
            <div className="grid grid-cols-2 gap-3">
              <Field label="ЕИК / Булстат" value={company.eik} onChange={v => setCompany(c => ({ ...c, eik: v }))} placeholder="123456789" />
              <Field label="ДДС номер" value={company.vat_number} onChange={v => setCompany(c => ({ ...c, vat_number: v }))} placeholder="BG123456789" />
            </div>
            <Field label="Адрес на фирмата" value={company.company_address} onChange={v => setCompany(c => ({ ...c, company_address: v }))} placeholder="ул. Витоша 12, София" />

            {company.eik && (
              <div className="rounded-xl p-3 text-xs"
                style={{ background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.2)', color: 'var(--success)' }}>
                Магазинът предлага фактури — ще се показва на всички обяви
              </div>
            )}

            <button onClick={saveCompany} disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: loading ? 0.7 : 1 }}>
              <Save size={15} /> {loading ? 'Запазване...' : 'Запази промените'}
            </button>
          </>
        )}

        {/* Billing */}
        {tab === 'billing' && billing && (
          <>
            <h2 className="font-bold flex items-center gap-2"><CreditCard size={16} /> Абонамент</h2>

            <div className="rounded-xl p-4" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between mb-1">
                <p className="text-lg font-black">{billing.planName}</p>
                {billing.priceMonthly > 0 && (
                  <p className="text-sm font-bold" style={{ color: 'var(--accent)' }}>
                    {billing.priceMonthly.toFixed(2)} €{billing.interval === 'yearly' ? '/год.' : '/мес.'}
                  </p>
                )}
              </div>
              {billing.priceMonthly === 0 ? (
                <p className="text-xs" style={{ color: 'var(--muted)' }}>Безплатен план</p>
              ) : (
                <>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>
                    Период на плащане: {billing.interval === 'yearly' ? 'Годишно' : 'Месечно'}
                  </p>
                  {billing.expiresAt && (
                    <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
                      Следващо подновяване: {new Date(billing.expiresAt).toLocaleDateString('bg-BG')}
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="flex flex-wrap gap-3">
              <Link href="/plans"
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
                style={{ background: 'var(--accent)', color: 'var(--on-accent)', textDecoration: 'none' }}>
                Смени план
              </Link>
              {billing.hasStripeCustomer && (
                <button onClick={openBillingPortal} disabled={portalLoading}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
                  style={{ border: '1.5px solid var(--border)', color: 'var(--text)', background: 'transparent', opacity: portalLoading ? 0.7 : 1 }}>
                  <ExternalLink size={15} /> {portalLoading ? 'Отваряне...' : 'Управление на плащания'}
                </button>
              )}
            </div>

            {/* Stripe Connect — плащания с карта от купувачи */}
            {connect && (
              <div className="rounded-xl p-4 mt-2" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
                <h3 className="font-bold flex items-center gap-2 mb-1.5"><Landmark size={15} /> Плащания с карта от купувачи</h3>
                <p className="text-xs mb-3" style={{ color: 'var(--muted)' }}>
                  Свържи се със Stripe, за да можеш да получаваш плащания с карта директно за поръчките си
                  (в допълнение на наложен платеж). Платформата удържа 10% комисионна на поръчка, а Stripe начислява
                  отделни платежни такси на твоя акаунт.
                </p>

                {connect.chargesEnabled && connect.payoutsEnabled ? (
                  <div className="rounded-lg px-3 py-2.5 text-xs flex items-center gap-2 mb-3"
                    style={{ background: 'rgba(34,197,94,0.1)', color: 'var(--success)', border: '1px solid rgba(34,197,94,0.2)' }}>
                    <CheckCircle2 size={14} /> Свързан — купувачите вече могат да плащат с карта
                  </div>
                ) : connect.hasAccount ? (
                  <div className="rounded-lg px-3 py-2.5 text-xs mb-3"
                    style={{ background: 'rgba(234,179,8,0.1)', color: 'var(--warning)', border: '1px solid rgba(234,179,8,0.2)' }}>
                    Регистрацията в Stripe е започната, но не е завършена — довърши стъпките по-долу.
                  </div>
                ) : null}

                {connectError && <p className="text-xs mb-3" style={{ color: 'var(--danger)' }}>{connectError}</p>}

                <div className="flex flex-wrap gap-3">
                  {!(connect.chargesEnabled && connect.payoutsEnabled) && <button onClick={startConnectOnboarding} disabled={connectLoading}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
                    style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: connectLoading ? 0.7 : 1 }}>
                    {connectLoading ? 'Зареждане...' : connect.hasAccount ? 'Довърши регистрацията' : 'Свържи се със Stripe'}
                  </button>}
                  {connect.hasAccount && (
                    <button onClick={openConnectDashboard} disabled={connectLoading}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
                      style={{ border: '1.5px solid var(--border)', color: 'var(--text)', background: 'transparent', opacity: connectLoading ? 0.7 : 1 }}>
                      <ExternalLink size={15} /> Stripe табло
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {/* Password */}
        {tab === 'password' && (
          <>
            <h2 className="font-bold flex items-center gap-2"><Lock size={16} /> Смяна на парола</h2>
            <Field label="Нова парола" value={passwords.newPass} onChange={v => setPasswords(p => ({ ...p, newPass: v }))} type="password" placeholder="Мин. 8 символа" />
            <Field label="Потвърди новата парола" value={passwords.confirm} onChange={v => setPasswords(p => ({ ...p, confirm: v }))} type="password" placeholder="••••••••" />
            <button onClick={savePassword} disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-opacity"
              style={{ background: 'var(--accent)', color: 'var(--on-accent)', border: 'none', opacity: loading ? 0.7 : 1 }}>
              <Save size={15} /> {loading ? 'Запазване...' : 'Смени паролата'}
            </button>
          </>
        )}

        {/* Feedback */}
        {error && (
          <div className="rounded-xl px-4 py-3 text-sm"
            style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.2)' }}>
            {error}
          </div>
        )}
        {saved && (
          <div className="rounded-xl px-4 py-3 text-sm"
            style={{ background: 'rgba(34,197,94,0.1)', color: 'var(--success)', border: '1px solid rgba(34,197,94,0.2)' }}>
            Промените са запазени успешно!
          </div>
        )}
      </div>

      {/* Danger zone */}
      <div className="rounded-2xl border mt-5 p-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        <h3 className="text-sm font-bold mb-3" style={{ color: 'var(--muted)' }}>Акаунт</h3>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={handleSignOut}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
            style={{ background: 'var(--bg3)', color: 'var(--text)', border: '1px solid var(--border)', cursor: 'pointer' }}
          >
            <LogOut size={15} /> Излез от акаунта
          </button>
          <button
            onClick={() => { setAccountModal('deactivate'); setAccountActionError('') }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
            style={{ background: 'rgba(234,179,8,0.1)', color: 'var(--warning)', border: '1px solid rgba(234,179,8,0.2)', cursor: 'pointer' }}
          >
            <PauseCircle size={15} /> Временно затвори акаунта
          </button>
          <button
            onClick={() => { setAccountModal('delete'); setAccountActionError(''); setDeleteConfirmText('') }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold"
            style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.2)', cursor: 'pointer' }}
          >
            <Trash2 size={15} /> Изтрий акаунта завинаги
          </button>
        </div>
      </div>

      {/* Deactivate confirm modal */}
      {accountModal === 'deactivate' && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-md rounded-2xl border p-6" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2 mb-3" style={{ color: 'var(--warning)' }}>
              <PauseCircle size={20} />
              <h3 className="font-bold text-lg">Временно затваряне на акаунта</h3>
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
              Профилът, магазинът и всички твои обяви ще изчезнат от сайта незабавно.
              Данните ти се запазват — просто влез отново по всяко време, за да върнеш всичко автоматично.
            </p>
            {accountActionError && (
              <p className="text-xs mb-3" style={{ color: 'var(--danger)' }}>{accountActionError}</p>
            )}
            <div className="flex gap-3">
              <button onClick={() => setAccountModal(null)} disabled={accountActionLoading}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                style={{ border: '1px solid var(--border)', color: 'var(--muted)', background: 'transparent', cursor: 'pointer' }}>
                Отказ
              </button>
              <button onClick={handleDeactivate} disabled={accountActionLoading}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: 'var(--warning)', color: '#000', border: 'none', cursor: 'pointer', opacity: accountActionLoading ? 0.7 : 1 }}>
                {accountActionLoading ? 'Затваряне...' : 'Затвори временно'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent delete confirm modal */}
      {accountModal === 'delete' && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div className="w-full max-w-md rounded-2xl border p-6" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2 mb-3" style={{ color: 'var(--danger)' }}>
              <AlertTriangle size={20} />
              <h3 className="font-bold text-lg">Изтриване на акаунта завинаги</h3>
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
              Това е <strong style={{ color: 'var(--danger)' }}>необратимо</strong>. Ще бъдат изтрити профилът,
              магазинът, всички обяви, съобщения и запазени карти. Профил със Stripe връзки изисква отделна проверка преди изтриване.
            </p>
            <label className="text-xs block mb-1.5" style={{ color: 'var(--muted)' }}>
              Напиши <strong>ИЗТРИЙ</strong>, за да потвърдиш:
            </label>
            <input
              value={deleteConfirmText}
              onChange={e => setDeleteConfirmText(e.target.value)}
              className="w-full rounded-lg px-3.5 py-2.5 text-sm outline-none mb-3"
              style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text)' }}
              placeholder="ИЗТРИЙ"
            />
            {accountActionError && (
              <p className="text-xs mb-3" style={{ color: 'var(--danger)' }}>{accountActionError}</p>
            )}
            <div className="flex gap-3">
              <button onClick={() => setAccountModal(null)} disabled={accountActionLoading}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                style={{ border: '1px solid var(--border)', color: 'var(--muted)', background: 'transparent', cursor: 'pointer' }}>
                Отказ
              </button>
              <button onClick={handleDeleteForever} disabled={accountActionLoading}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: 'var(--danger)', color: '#fff', border: 'none', cursor: 'pointer', opacity: accountActionLoading ? 0.7 : 1 }}>
                {accountActionLoading ? 'Изтриване...' : 'Изтрий завинаги'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Legal */}
      <div className="rounded-2xl border mt-5 p-5" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
        <h3 className="text-sm font-bold mb-3" style={{ color: 'var(--muted)' }}>Правна информация</h3>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/terms" style={{ color: 'var(--accent)' }} className="font-semibold">
            Общи условия
          </Link>
          <span style={{ color: 'var(--border)' }}>·</span>
          <Link href="/privacy" style={{ color: 'var(--accent)' }} className="font-semibold">
            Политика за поверителност
          </Link>
        </div>
      </div>
    </div>
  )
}
