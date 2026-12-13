import type { NextConfig } from "next";

// Block hosted data sources even during prerendering on this development branch.
if (process.env.STRIPE_MODE !== 'sandbox' || process.env.VERCEL_ENV === 'production' ||
    process.env.NEXT_PUBLIC_GA4_STREAM_VERIFIED === 'true' ||
    !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')) {
  throw new Error('Mission 004B requires local Supabase. See docs/stripe-integration-report.md.')
}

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

export default nextConfig;
