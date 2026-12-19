import type { NextConfig } from "next";

import { liveSettings } from './src/lib/billing/policy'
import { verifyHostedSandbox } from './src/lib/billing/sandbox-db'

const nextConfig: NextConfig = {
  serverExternalPackages: ['sharp'],
  outputFileTracingIncludes: {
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

export default async function configureNext() {
  if (process.env.STRIPE_MODE === 'live') {
    // Single-account platform (005E): the 3DPrintingBG Live account is the only Stripe account; no old account is configured.
    liveSettings(process.env)
    if (process.env.VERCEL === '1') await verifyLiveRuntimeAccount(process.env)
  } else if (!await verifyHostedSandbox(process.env)) {
    throw new Error('Stripe Sandbox database verification failed. See docs/stripe-connect-fix.md.')
  }
  return nextConfig
}
