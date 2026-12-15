import type { NextConfig } from "next";

import { legacySettings } from './src/lib/billing/legacy-settings'
import { liveSettings } from './src/lib/billing/policy'
import { verifyHostedSandbox } from './src/lib/billing/sandbox-db'

const nextConfig: NextConfig = {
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

export default async function configureNext() {
  if (process.env.STRIPE_MODE === 'live') {
    // Single-account release (004C.14): the old Stripe account is not configured in live mode.
    liveSettings(process.env)
  } else if (process.env.STRIPE_MODE === 'legacy') {
    legacySettings(process.env)
  } else if (!await verifyHostedSandbox(process.env)) {
    throw new Error('Stripe Sandbox database verification failed. See docs/stripe-connect-fix.md.')
  }
  return nextConfig
}
