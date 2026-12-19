import type { NextConfig } from "next";

import { liveSettings } from './src/lib/billing/policy'
import { verifyHostedSandbox } from './src/lib/billing/sandbox-db'

const nextConfig: NextConfig = {
  serverExternalPackages: ['sharp'],
  outputFileTracingIncludes: {
    '/api/listings/images': ['./node_modules/@img/sharp-linux-x64/**/*','./node_modules/@img/sharp-libvips-linux-x64/**/*','./node_modules/**/node_modules/@img/sharp-linux-x64/**/*','./node_modules/**/node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/billing/documents/**': ['./public/brand/v1/light-logo-transparent-600.png'],
    '/api/studio/**': ['./node_modules/@img/sharp-linux-x64/**/*','./node_modules/@img/sharp-libvips-linux-x64/**/*','./node_modules/**/node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/stripe/**': ['./node_modules/@img/sharp-linux-x64/**/*','./node_modules/@img/sharp-libvips-linux-x64/**/*','./node_modules/**/node_modules/@img/sharp-libvips-linux-x64/**/*'],
    '/api/cron/**': ['./node_modules/@img/sharp-linux-x64/**/*','./node_modules/@img/sharp-libvips-linux-x64/**/*','./node_modules/**/node_modules/@img/sharp-libvips-linux-x64/**/*']
  },
  // 006: one switch (PRINTINGBG_MANUFACTURING=on) for the server and, inlined at build time, for the browser notification feed.
  env: { NEXT_PUBLIC_PRINTINGBG_MANUFACTURING: process.env.PRINTINGBG_MANUFACTURING ?? '' },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
    // Vercel-ската вградена оптимизация на снимки има месечен лимит на брой
    // уникални трансформации (Hobby план), който изчерпахме бързо. Вместо да
    // го изключваме напълно (което тегли пълния оригинал винаги), препращаме
    // през custom loader към wsrv.nl — безплатен, без лимит, преоразмерява
    // снимките спрямо реалния размер, в който се показват.
    loader: 'custom',
    loaderFile: './src/lib/image-loader.ts',
  },
};

// Read-only check on Vercel builds: the runtime key must belong to the configured Live account.
export async function verifyLiveRuntimeAccount(env: NodeJS.ProcessEnv, request: typeof fetch = fetch) {
  const { key, platform } = liveSettings(env)
  const get = async (path: string) => {
    const response = await request('https://api.stripe.com/v1/' + path, {
      headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error('Stripe Live runtime verification failed (HTTP ' + response.status + ').')
    return response.json() as Promise<{ id?: string; livemode?: boolean }>
  }
  const [account, balance] = await Promise.all([get('account'), get('balance')])
  if (account.id !== platform || balance.livemode !== true) {
    throw new Error('Stripe Live runtime key does not match the configured Live account.')
  }
  console.log('Stripe Live runtime account verified: ' + platform)
}

// Read-only launch checks. No checkout or other payment objects are created.
async function verifyPublicLaunch(env: NodeJS.ProcessEnv) {
  for (const capability of ['CONNECT', 'CARD', 'SUBSCRIPTIONS', 'ADS']) {
    if (env['PRINTINGBG_ENABLE_PUBLIC_' + capability] === 'true' &&
        env['PRINTINGBG_ENABLE_LIVE_' + capability] !== 'true') {
      throw new Error('Public payment capability lacks Live permission: ' + capability)
    }
  }
  if (env.PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS === 'true') {
    const { key } = liveSettings(env)
    const ids = new Set<string>()
    for (const [plan, amount] of Object.entries({ BUILD: 499, PRO: 990, BUSINESS: 2490 })) {
      const id = env['PRINTINGBG_LIVE_' + plan + '_PRICE']
      if (!id || !/^price_[a-zA-Z0-9]+$/.test(id) || ids.has(id)) throw new Error('Invalid Live price configuration: ' + plan)
      ids.add(id)
      const r = await fetch('https://api.stripe.com/v1/prices/' + id, {
        headers: { Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(15000),
      })
      const price = await r.json()
      if (!r.ok || !price.livemode || !price.active || price.currency !== 'eur' ||
          price.unit_amount !== amount || price.recurring?.interval !== 'month' ||
          price.recurring?.interval_count !== 1) throw new Error('Live price verification failed: ' + plan)
    }
    if (!env.PRINTINGBG_LIVE_PORTAL || !env.PRINTINGBG_LIVE_WEBHOOK_SECRET ||
        !env.PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET) throw new Error('Live billing configuration incomplete')
  }
  if (env.STUDIO_PUBLIC_WHITE_LABEL_APPROVED === 'true' &&
      (!env.MESHY_API_KEY || env.STUDIO_PROVIDER_TERMS_CONFIRMED !== 'true' ||
       env.STUDIO_PRICING_APPROVED !== 'true' || env.STUDIO_BILLING_ENABLED !== 'true' ||
       env.MESHY_STUDIO_GENERATION_ENABLED !== 'true')) throw new Error('Studio public configuration incomplete')
  console.log('Public launch configuration verified without payment creation.')
}

export default async function configureNext() {
  if (process.env.STRIPE_MODE === 'live') {
    // Single-account platform (005E): the 3DPrintingBG Live account is the only Stripe account; no old account is configured.
    liveSettings(process.env)
    if (process.env.VERCEL === '1') {
      await verifyLiveRuntimeAccount(process.env)
      if (process.env.VERCEL_ENV === 'production' && process.env.PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS === 'true') {
        await verifyPublicLaunch(process.env)
      }
    }
  } else if (!await verifyHostedSandbox(process.env)) {
    throw new Error('Stripe Sandbox database verification failed. See docs/stripe-connect-fix.md.')
  }
  return nextConfig
}
