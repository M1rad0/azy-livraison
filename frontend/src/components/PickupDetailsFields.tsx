import { PhoneInput } from './PhoneInput'

export interface PickupDetailsDraft {
  pickupTime: string
  pickupContact: string
  pickupNote: string
}

/** Pickup instructions are shared by every package in a request. */
export function PickupDetailsFields({ value, onChange, defaultContact }: {
  value: PickupDetailsDraft
  onChange: (value: PickupDetailsDraft) => void
  defaultContact?: string | null
}) {
  return <div className="client-form-grid pickup-details-fields" role="group" aria-label="Consignes de récupération">
    <label className="client-field"><span>Heure de récupération · facultatif</span>
      <input type="time" aria-label="Heure de récupération · facultatif" value={value.pickupTime} onChange={(event) => onChange({ ...value, pickupTime: event.target.value })} />
      <small>Information transmise au livreur, sans bloquer le dispatch.</small>
    </label>
    <label className="client-field"><span>Numéro à appeler au retrait · facultatif</span>
      <PhoneInput aria-label="Numéro à appeler au retrait · facultatif" placeholder={defaultContact || undefined} value={value.pickupContact} onChange={(event) => onChange({ ...value, pickupContact: event.target.value })} />
      <small>Laissez vide pour utiliser le numéro du vendeur{defaultContact ? ` : ${defaultContact}` : ''}.</small>
    </label>
    <label className="client-field"><span>Note de récupération · facultatif</span>
      <textarea rows={3} maxLength={1000} value={value.pickupNote} placeholder="Ex. Sonner à la porte de la boutique"
        onChange={(event) => onChange({ ...value, pickupNote: event.target.value })} />
    </label>
  </div>
}
