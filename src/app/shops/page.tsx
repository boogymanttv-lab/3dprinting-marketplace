import { permanentRedirect } from 'next/navigation'

// Old plural address of the store list (seen in Search Console as a 404). The only equivalent is /stores.
export default function LegacyShopsPage() {
  permanentRedirect('/stores')
}
