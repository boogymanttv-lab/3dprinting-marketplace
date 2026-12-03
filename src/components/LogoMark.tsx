export function LogoMark({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="logomark-grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f08a24" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="9" fill="url(#logomark-grad)" />
      <rect x="15" y="5" width="6" height="6" rx="1.5" fill="white" fillOpacity="0.95" />
      <polygon points="15,11 18,15 21,11" fill="white" fillOpacity="0.95" />
      <polygon points="18,15 27,19.5 18,24 9,19.5" fill="white" fillOpacity="0.97" />
      <polygon points="9,19.5 9,27 18,31.5 18,24" fill="white" fillOpacity="0.62" />
      <polygon points="27,19.5 27,27 18,31.5 18,24" fill="white" fillOpacity="0.82" />
      <line x1="18.5" y1="26" x2="26.5" y2="21.8" stroke="#f08a24" strokeWidth="0.8" strokeOpacity="0.55" />
      <line x1="18.5" y1="28.5" x2="26.5" y2="24.3" stroke="#f08a24" strokeWidth="0.8" strokeOpacity="0.55" />
    </svg>
  )
}
