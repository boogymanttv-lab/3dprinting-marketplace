import { availableSubscriptionPlans } from '@/lib/billing/plan-availability'
import OpenShopForm from './OpenShopForm'

export const dynamic = 'force-dynamic'

export default async function OpenShopPage() {
  return <OpenShopForm purchasable={await availableSubscriptionPlans()} />
}
