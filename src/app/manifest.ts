import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: '3DPrintingBG — Маркетплейс за 3D принтиране',
    short_name: '3DPrintingBG',
    description: 'Купувай и продавай филамент, принтери и 3D принтирани продукти в България',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    background_color: '#FFFFFF',
    theme_color: '#FFFFFF',
    orientation: 'portrait-primary',
    lang: 'bg',
    dir: 'ltr',
    categories: ['shopping', 'business'],
    prefer_related_applications: false,
    icons: [
      { src: '/icon-192.png?v=1', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png?v=1', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-192.png?v=1', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icon-maskable-512.png?v=1', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Начало', url: '/', icons: [{ src: '/icon-192.png?v=1', sizes: '192x192', type: 'image/png' }] },
      { name: 'Магазини', url: '/stores', icons: [{ src: '/icon-192.png?v=1', sizes: '192x192', type: 'image/png' }] },
      { name: 'Нова обява', url: '/dashboard/listings/new', icons: [{ src: '/icon-192.png?v=1', sizes: '192x192', type: 'image/png' }] },
      { name: 'Моите поръчки', url: '/dashboard/my-orders', icons: [{ src: '/icon-192.png?v=1', sizes: '192x192', type: 'image/png' }] },
    ],
  }
}
