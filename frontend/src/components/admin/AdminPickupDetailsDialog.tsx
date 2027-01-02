import { SellerName } from '../SellerFacebook'
import { useState } from 'react'
import { updateAdminPickupDetails, type DeliveryRequest } from '../../api/admin'
import { validContacts, normalizeContacts, CONTACTS_ERROR } from '../../parcelContacts'
import { ConfirmDialog } from '../ConfirmDialog'
import { PickupDetailsFields, type PickupDetailsDraft } from '../PickupDetailsFields'

export function AdminPickupDetailsDialog({ request, accessToken, onSaved, onClose }: {
  request: DeliveryRequest
  accessToken: string
  onSaved: () => void | Promise<void>
  onClose: () => void
}) {
  const [value, setValue] = useState<PickupDetailsDraft>({ pickupTime: request.pickupTime?.slice(0, 5) ?? '',
    pickupContact: request.pickupContact === request.ownerPhone ? '' : request.pickupContact ?? '', pickupNote: request.pickupNote ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  async function save() {
    if (busy) return
    if (value.pickupContact.trim() && !validContacts(value.pickupContact)) { setError(CONTACTS_ERROR); return }
    setBusy(true); setError(undefined)
    try {
      await updateAdminPickupDetails(request.id, request.version, {
        pickupTime: value.pickupTime || undefined,
        pickupContact: value.pickupContact.trim() ? normalizeContacts(value.pickupContact) : undefined,
        pickupNote: value.pickupNote.trim() || undefined,
      }, accessToken)
      await onSaved(); onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Les consignes n’ont pas pu être enregistrées.') }
    finally { setBusy(false) }
  }
  return <ConfirmDialog title="Consignes de récupération" confirmLabel="Enregistrer les consignes" busy={busy} onClose={onClose} onConfirm={() => void save()}>
    <p><strong>{request.pickup.label || 'Point de retrait'}</strong> · <SellerName name={request.ownerDisplayName} page={request.sellerPageName} /></p>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}><PickupDetailsFields value={value} onChange={setValue} defaultContact={request.ownerPhone} /></fieldset>
    {error && <p className="client-alert client-alert--error" role="alert">{error}</p>}
  </ConfirmDialog>
}
