import { BRAND } from '@/lib/brand'
import Image from 'next/image'

export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return <Image unoptimized src={BRAND.symbol} width={size} height={size} alt="" aria-hidden="true"
    className={className} style={{ objectFit:'contain' }} />
}

export function Logo({ compact = false, dark = false }: { compact?: boolean; dark?: boolean }) {
  return <Image unoptimized src={dark ? BRAND.darkLogo : BRAND.lightLogo} alt={BRAND.name}
    width={compact ? 130 : 190} height={compact ? 30 : 44}
    className="shrink-0" style={{ objectFit:'contain' }} />
}
