/**
 * 3DPrintingBG mark: a nozzle over three printed layers, the top layer in gold.
 * Flat ink and gold only, so it reads at 20px and prints in one colour.
 */
export function LogoMark({ size = 56, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="7" fill="#0A0A0A" />
      <path d="M12.5 5.5h7v3.2L17.6 11h-3.2l-1.9-2.3V5.5Z" fill="#FFFFFF" />
      <rect x="11" y="14" width="10" height="2.6" rx="1.3" fill="#C9A46A" />
      <rect x="9" y="18.2" width="14" height="2.6" rx="1.3" fill="#FFFFFF" />
      <rect x="7" y="22.4" width="18" height="2.6" rx="1.3" fill="#FFFFFF" />
    </svg>
  )
}

/** Mark + wordmark. The wordmark is real text so it stays crisp and searchable. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={compact ? 28 : 32} className="shrink-0" />
      <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink sm:text-lg">
        3DPrinting<span className="text-gold">BG</span>
      </span>
    </span>
  )
}
