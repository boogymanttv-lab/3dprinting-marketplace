import { redirect } from 'next/navigation'

// The credit archive was removed from the interface (Mission 005D). Old Stripe return URLs still point here,
// so the route stays and sends the visitor to the dashboard. Historical data remains in the database.
export default function CreditsRetiredPage() {
  redirect('/dashboard')
}
