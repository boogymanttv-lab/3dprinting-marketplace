'use client'
import { usePathname } from 'next/navigation'
export default function PublicChrome({children,header,footer,studioHeader}:{children:React.ReactNode;header:React.ReactNode;footer:React.ReactNode;studioHeader:React.ReactNode}){
  const path=usePathname(),admin=path.startsWith('/admin')
  if(path==='/studio')return <>{studioHeader}<main id="main" tabIndex={-1} className="outline-none">{children}</main></>
  return admin?<>{children}</>:<>{header}<main id="main" tabIndex={-1} className="outline-none">{children}</main>{footer}</>
}
