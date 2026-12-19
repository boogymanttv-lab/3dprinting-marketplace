export default function StudioViewportEmpty(){
  return <div className="relative flex min-h-[320px] flex-col items-center justify-center overflow-hidden rounded-2xl bg-[#20133d] px-5 py-8 text-center text-white lg:min-h-[480px]">
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full opacity-30" xmlns="http://www.w3.org/2000/svg">
      <defs><pattern id="studio-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="#a78bfa" strokeWidth=".65"/></pattern></defs>
      <rect width="100%" height="100%" fill="url(#studio-grid)"/>
    </svg>
    <svg aria-hidden="true" viewBox="0 0 260 190" className="relative mb-4 w-52 sm:w-64" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M130 12 211 56 130 102 49 56Z" fill="#6242a0" fillOpacity=".45" stroke="#c4b5fd" strokeWidth="1.5"/>
      <path d="M49 56 130 102 130 174 49 127Z" fill="#56358d" fillOpacity=".5" stroke="#a78bfa" strokeWidth="1.5"/>
      <path d="M130 102 211 56 211 127 130 174Z" fill="#382260" fillOpacity=".6" stroke="#c4b5fd" strokeWidth="1.5"/>
      <path d="m76 41 81 45m-54-60 81 45M76 72l81-45m-54 60 81-46M76 72v71m27-56v71m54-72v72m27-87v72M49 92l81 46 81-46" stroke="#a78bfa" strokeOpacity=".65"/>
      <path d="M22 146v16h16m184-144h16v16" stroke="#a78bfa" strokeWidth="1.5"/>
    </svg>
    <p className="relative text-base font-semibold">3D работно пространство</p>
    <p className="relative mt-2 max-w-xs text-sm leading-6 text-[#d9cef3]">Избери завършена генерация от историята, за да разгледаш модела тук.</p>
  </div>
}
