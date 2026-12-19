'use client'

import Image from 'next/image'
import { useState } from 'react'
import imageLoader from '@/lib/image-loader'

const placeholder = '/marketplace/product-image-unavailable.svg'

function productLoader(args: Parameters<typeof imageLoader>[0]) {
  return imageLoader(args) + '&we'
}

function sourceKind(src: string) {
  if (src.startsWith('/') && !src.startsWith('//') && !src.includes('\\')) return 'direct'
  try {
    const url = new URL(src)
    if (url.protocol !== 'https:' || url.username || url.password) return 'unavailable'
    // Signed and query-bound URLs stay out of the third-party optimizer.
    return url.search || url.hash ? 'direct' : 'proxy'
  } catch {
    return 'unavailable'
  }
}

type Props = {
  src: string
  alt: string
  sizes: string
  className?: string
  thumbnail?: number
  alternatives?: string[]
}

export function ProductImage(props: Props) {
  // A new gallery source starts with a fresh fallback chain.
  const sources = [...new Set([props.src, ...(props.alternatives ?? [])])]
  return <ProductImageSource key={JSON.stringify(sources)} {...props} sources={sources} />
}

function ProductImageSource({ sources, alt, sizes, className, thumbnail }: Props & { sources: string[] }) {
  const [current, setCurrent] = useState(() => ({ index: 0, stage: sourceKind(sources[0]) }))
  const { index, stage } = current
  const src = sources[index]
  const geometry = thumbnail
    ? { width: thumbnail, height: thumbnail, className: `absolute inset-0 size-full ${className ?? ''}` }
    : { fill: true as const, sizes, className }

  function advance(skipOriginal = false) {
    setCurrent(previous => {
      if (previous !== current) return previous
      if (!skipOriginal && stage === 'proxy') return { index, stage: 'direct' }
      const next = sources.findIndex((source, i) => i > index && sourceKind(source) !== 'unavailable')
      return next === -1
        ? { index, stage: 'unavailable' }
        : { index: next, stage: sourceKind(sources[next]) }
    })
  }

  return <Image
    key={`${index}:${stage}`}
    {...geometry}
    src={stage === 'unavailable' ? placeholder : src}
    alt={stage === 'unavailable' && alt ? `${alt} — снимката е недостъпна` : alt}
    unoptimized={stage !== 'proxy'}
    loader={stage === 'proxy' ? productLoader : undefined}
    onError={stage !== 'unavailable' ? () => advance() : undefined}
    onLoad={stage !== 'unavailable' ? event => {
      const { naturalWidth, naturalHeight } = event.currentTarget
      if (naturalWidth <= 2 && naturalHeight <= 2) advance(stage === 'direct')
    } : undefined}
  />
}
