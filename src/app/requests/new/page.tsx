import { manufacturingEnabled } from '@/lib/manufacturing/spec'
import LegacyRequestForm from './LegacyRequestForm'
import { Configurator } from './Configurator'

/** 006: with PRINTINGBG_MANUFACTURING=on the request form is the production configurator; otherwise the original form is served unchanged. */
export default function NewRequestPage() {
  return manufacturingEnabled() ? <Configurator /> : <LegacyRequestForm />
}
