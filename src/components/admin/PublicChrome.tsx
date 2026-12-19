'use client'
import { usePathname } from 'next/navigation'
export default function PublicChrome({children,header,footer}:{children:React.ReactNode;header:React.ReactNode;footer:React.ReactNode}){
  const admin=usePathname().startsWith('/admin')
  return admin?<>{children}</>:<>{header}<main id="main" tabIndex={-1} className="outline-none">{children}</main>{footer}</>
}
