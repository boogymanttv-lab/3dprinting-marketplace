'use client'

import { cn } from '@/lib/utils'
import { Field, Input } from '@/components/ui/Input'
import { CourierOfficePicker } from '@/components/checkout/CourierOfficePicker'

export type Courier = 'econt' | 'speedy' | 'pigeon'
export type DeliveryType = 'office' | 'address' | 'in_person'

export const COURIERS: { key: Courier; label: string }[] = [
  { key: 'econt', label: 'Еконт' },
  { key: 'speedy', label: 'Спиди' },
  { key: 'pigeon', label: 'Pigeon Express' },
]

export const DELIVERY_OPTIONS: { key: DeliveryType; label: string }[] = [
  { key: 'office', label: 'До офис' },
  { key: 'address', label: 'До адрес' },
  { key: 'in_person', label: 'Лично предаване' },
]

/** Segmented single-choice control with radio semantics. */
export function Choice<T extends string>({ label, value, options, onChange, className }: {
  label: string; value: T; options: { key: T; label: string }[]; onChange: (key: T) => void; className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex flex-wrap gap-2', className)}>
      {options.map(opt => (
        <button key={opt.key} type="button" role="radio" aria-checked={value === opt.key} onClick={() => onChange(opt.key)}
          className={cn('min-h-11 flex-1 rounded-md border px-3 text-sm font-medium transition-colors',
            value === opt.key ? 'border-gold bg-gold-soft text-gold' : 'border-line-strong bg-white text-ink hover:border-ink')}>
          {opt.label}
        </button>
      ))}
    </div>
  )
}

interface Props {
  deliveryType: DeliveryType; onDeliveryType: (t: DeliveryType) => void
  courier: Courier; onCourier: (c: Courier) => void
  address: string; onAddress: (v: string) => void
  phone: string; onPhone: (v: string) => void
  inPersonNote: string
}

/** Delivery method, courier, address and phone — shared by the product order form and the cart. */
export function DeliveryFields(p: Props) {
  const needsCourier = p.deliveryType !== 'in_person'
  const courierLabel = COURIERS.find(c => c.key === p.courier)?.label
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-medium text-ink">Доставка</p>
        <Choice label="Начин на доставка" value={p.deliveryType} options={DELIVERY_OPTIONS} onChange={p.onDeliveryType} />
      </div>
      {needsCourier && (
        <>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Куриер</p>
            <Choice label="Куриерска фирма" value={p.courier} options={COURIERS} onChange={courier => {
              if (courier !== p.courier) p.onAddress('')
              p.onCourier(courier)
            }} />
          </div>
          {p.deliveryType === 'office' && p.courier !== 'pigeon'
            ? <CourierOfficePicker key={p.courier} courier={p.courier} value={p.address} onChange={p.onAddress} />
            : <Field label={p.deliveryType === 'office' ? 'Офис за доставка' : 'Адрес за доставка'} required>
            {f => <Input {...f} type="text" value={p.address} onChange={e => p.onAddress(e.target.value)}
              placeholder={p.deliveryType === 'office' ? `Офис на ${courierLabel}, напр. „Ленин 5, София“` : 'ул. Витоша 12, ет. 3, София 1000'} />}
          </Field>}
        </>
      )}
      {p.deliveryType === 'in_person' && <p className="rounded-lg bg-subtle px-3.5 py-3 text-sm text-muted">{p.inPersonNote}</p>}
      <Field label="Телефон за връзка" required hint="За куриера и продавача.">
        {f => <Input {...f} type="tel" autoComplete="tel" value={p.phone} onChange={e => p.onPhone(e.target.value)} placeholder="0888 123 456" />}
      </Field>
    </div>
  )
}
