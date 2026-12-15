import { Badge } from '@/components/ui/Badge'
import { listingStatusBadges, type ListingStatusInput } from '@/lib/listing-status'

export function ListingStatus({ listing }: { listing: ListingStatusInput }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {listingStatusBadges(listing).map(badge => (
        <Badge key={badge.label} variant={badge.variant} className="whitespace-nowrap">
          <span title={badge.title}>{badge.label}</span>
        </Badge>
      ))}
    </span>
  )
}
