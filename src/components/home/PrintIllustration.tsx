/**
 * Line drawing of a part being printed layer by layer: the visual signature of the brand.
 * Pure SVG in the brand palette (no stock imagery, no gradients), decorative only.
 */
export function PrintIllustration({ className }: { className?: string }) {
  const layers = Array.from({ length: 13 }, (_, i) => 200 + i * 10)

  return (
    <svg viewBox="0 0 560 420" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" className={className}>
      <defs>
        <pattern id="bed-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M24 0H0V24" stroke="#E4DCCB" strokeWidth="1" />
        </pattern>
      </defs>

      {/* Print bed grid */}
      <rect width="560" height="420" fill="url(#bed-grid)" />

      {/* Gantry rail */}
      <rect x="40" y="121" width="496" height="10" rx="2" fill="#FFFFFF" stroke="#CFCEC9" />
      <circle cx="56" cy="126" r="2" fill="#CFCEC9" />
      <circle cx="520" cy="126" r="2" fill="#CFCEC9" />

      {/* The object sits right of centre so the request card can overlap the empty bed. */}
      <g transform="translate(100 0)">

      {/* Build plate */}
      <path d="M96 346H384L430 384H50L96 346Z" fill="#FFFFFF" stroke="#0A0A0A" strokeWidth="1.25" strokeLinejoin="round" />
      <path d="M50 384H430V392H50V384Z" fill="#0A0A0A" />

      {/* Printed part: body */}
      <path d="M152 190V330A88 26 0 0 0 328 330V190A88 26 0 0 1 152 190Z" fill="#FFFFFF" />
      {/* Layer lines */}
      {layers.map(y => (
        <path key={y} d={`M152 ${y}A88 26 0 0 0 328 ${y}`} stroke="#D9D3C6" strokeWidth="1" />
      ))}
      {/* Outline */}
      <path d="M152 190V330A88 26 0 0 0 328 330V190" stroke="#0A0A0A" strokeWidth="1.5" strokeLinejoin="round" />
      <ellipse cx="240" cy="190" rx="88" ry="26" fill="#FAF9F6" stroke="#0A0A0A" strokeWidth="1.5" />
      {/* Infill hint on the open top layer */}
      <path d="M180 178L300 202M168 188L282 211M196 171L314 194" stroke="#E6E6E3" strokeWidth="1" />
      {/* The layer being printed */}
      <path d="M152 190A88 26 0 0 0 307.4 206.7" stroke="#7A5A1E" strokeWidth="3" strokeLinecap="round" />

      {/* Hotend */}
      <rect x="295" y="84" width="24" height="44" rx="2" fill="#FFFFFF" stroke="#0A0A0A" strokeWidth="1.25" />
      <path d="M295 94H319M295 102H319M295 110H319M295 118H319" stroke="#0A0A0A" strokeWidth="1" />
      <rect x="289" y="138" width="36" height="34" rx="3" fill="#0A0A0A" />
      <path d="M299 172H315L307.4 204Z" fill="#0A0A0A" />
      <circle cx="307.4" cy="206.7" r="3.2" fill="#7A5A1E" />

      {/* Dimension: height */}
      <path d="M118 190V330M112 190H124M112 330H124" stroke="#0A0A0A" strokeWidth="1" />
      <text x="104" y="264" fill="#5F5E59" fontSize="12" fontFamily="var(--font-plex-mono), monospace" textAnchor="end">h</text>

      {/* Leader: layer height */}
      <path d="M316 212L350 236H420" stroke="#0A0A0A" strokeWidth="1" />
      <text x="352" y="230" fill="#0A0A0A" fontSize="12" fontFamily="var(--font-plex-mono), monospace">слой 0,2 мм</text>
      </g>
    </svg>
  )
}
