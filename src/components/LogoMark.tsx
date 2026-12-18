export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={className}>
      <path d="M20 3 35 11.5v17L20 37 5 28.5v-17L20 3Z" stroke="#6332CE" strokeWidth="3" strokeLinejoin="round" />
      <path d="m5 11.5 15 9 15-9M20 20.5V37" stroke="#6332CE" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  )
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={compact ? 30 : 40} className="shrink-0" />
      <span className="flex flex-col">
        <span className="text-[20px] leading-tight font-bold tracking-[-0.035em] text-ink">3DPrintingBG</span>
        {!compact && <span className="hidden text-[11px] leading-tight text-muted sm:block">Маркетплейс за 3D услуги и продукти</span>}
      </span>
    </span>
  )
}
