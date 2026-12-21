import PublicChrome from '@/components/admin/PublicChrome'
import { SUPPORT_EMAIL } from '@/lib/support'
import { BRAND } from '@/lib/brand'
import type { Metadata, Viewport } from 'next'
import { Suspense } from 'react'
import { Montserrat, IBM_Plex_Mono } from 'next/font/google'
import './globals.css'
import { ToastProvider } from '@/components/ui/Toast'
import { Navbar } from '@/components/nav/Navbar'
import { Footer } from '@/components/nav/Footer'
import { CookieConsent } from '@/components/CookieConsent'
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister'
import { SafetyBanner } from '@/components/SafetyBanner'
import { AnalyticsNavigation } from '@/components/analytics/AnalyticsNavigation'
import { analyticsEnabled, CONSENT_KEY } from '@/lib/analytics'

// Free Google fonts, self-hosted by next/font (no request to Google at runtime).
// IBM Plex Mono remains available for technical labels.
const montserrat = Montserrat({
  subsets: ['cyrillic', 'latin'],
  variable: '--font-montserrat',
  display: 'swap',
})

const plexMono = IBM_Plex_Mono({
  subsets: ['cyrillic', 'latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
  preload: false,
})

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.3dprintingbg.com'

export const metadata: Metadata = {
  title: {
    default: '3DPrintingBG — Маркетплейс за 3D принтиране',
    template: '%s | 3DPrintingBG',
  },
  description: 'Купувай и продавай филамент, принтери и 3D принтирани продукти в България',
  keywords: ['3D принтиране', 'филамент', 'PLA', 'PETG', 'marketplace', 'обяви', 'България'],
  metadataBase: new URL(SITE_URL),
  openGraph: {
    title: '3DPrintingBG — Маркетплейс за 3D принтиране',
    description: 'Купувай и продавай филамент, принтери и 3D принтирани продукти в България',
    url: SITE_URL,
    siteName: '3DPrintingBG',
    locale: 'bg_BG',
    type: 'website',
    images: [{ url: BRAND.socialImage, width: 1200, height: 630, alt: '3DPrintingBG' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: '3DPrintingBG',
    description: 'Маркетплейс за 3D принтиране в България',
    images: [BRAND.socialImage],
  },
}

export const viewport: Viewport = {
  themeColor: '#F8F8F6',
  width: 'device-width',
  initialScale: 1,
}

const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: '3DPrintingBG',
  alternateName: '3D Printing BG',
  url: SITE_URL,
  logo: `${SITE_URL}${BRAND.lightLogo}`,
  description: 'Маркетплейс за 3D принтиране в България — филамент, принтери и 3D принтирани продукти от независими продавачи.',
  // Добави тук линкове към официални Facebook/Instagram страници, когато ги направиш:
  // sameAs: ['https://www.facebook.com/3dprintingbg', 'https://www.instagram.com/3dprintingbg'],
  contactPoint: {
    '@type': 'ContactPoint',
    email: SUPPORT_EMAIL,
    contactType: 'customer service',
    areaServed: 'BG',
    availableLanguage: 'Bulgarian',
  },
}

const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: '3DPrintingBG',
  url: SITE_URL,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bg" data-scroll-behavior="smooth" suppressHydrationWarning className={`${montserrat.variable} ${plexMono.variable}`}>
      <head>
        {/* Hide the server-rendered prompt only when a real choice already exists. */}
        <script dangerouslySetInnerHTML={{ __html: `try{var c=localStorage.getItem(${JSON.stringify(CONSENT_KEY)});if(c==='granted'||c==='denied')document.documentElement.setAttribute('data-consent-saved','')}catch(e){}` }} />
      </head>
      <body className="pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0" suppressHydrationWarning>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }} />
        <a href="#main" className="skip-link">Към съдържанието</a>
        <ToastProvider>
          <PublicChrome header={<><Navbar /><SafetyBanner /></>} studioHeader={<Navbar />} footer={<Footer />}>
            {children}
          </PublicChrome>
        </ToastProvider>
        {analyticsEnabled && <Suspense><AnalyticsNavigation /></Suspense>}
        <CookieConsent />
        <ServiceWorkerRegister />
      </body>
    </html>
  )
}
