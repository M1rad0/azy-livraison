import { SellerName } from './SellerFacebook'
import { useCallback, useEffect, useId, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRightLeft, LoaderCircle, MapPin, PackagePlus, X } from 'lucide-react'
import { addAdminDeliveryPackage, listAdminPackageMoveTargets, moveAdminDeliveryPackage, quoteAdminDeliveryPrice, type DeliveryRequest } from '../api/admin'
import { addDeliveryPackage, listPackageMoveTargets, moveDeliveryPackage, type DeliveryRequestRecord } from '../api/client'
import type { Location } from '../api/csvImports'
import { validContacts, CONTACTS_ERROR } from '../parcelContacts'
import { formatDate } from './admin/adminHelpers'
import { Button } from './Button'
import { ClientPackageDialog, emptyClientPackage } from './ClientPackageDialog'
import { locationConfirmed, packageCreationInput, pickupInput } from './clientPackageInput'
import { LocationPicker } from './LocationPicker'
import { PickupDetailsFields, type PickupDetailsDraft } from './PickupDetailsFields'

type Request = DeliveryRequest | DeliveryRequestRecord
type Parcel = Pick<DeliveryRequest['packages'][number], 'id' | 'recipientName' | 'version'>
export type RequestPackageAction = { request: Request; item?: Parcel }

export function canManageRequestPackages(request: Request, today: string) {
  return request.requestKind === 'NORMAL' && request.requestedDate >= today && request.status === 'PENDING'
    && request.packages.length > 0
    && request.packages.every((item) => item.status === 'PENDING' && !item.collectionClosed && item.canEdit && !item.finalOutcome && !item.dispatchPlanId)
}

function pickupLabel({ pickup }: Request) {
  return pickup.label || pickup.query?.split(',').slice(0, 2).join(',') || 'Point de retrait'
}

interface Props {
  context: RequestPackageAction
  accessToken: string
  administration?: boolean
  onSaved: (message: string) => void
  onClose: () => void
}

export function RequestPackageDialog(props: Props) {
  const { context: { request, item }, administration = false, accessToken, onSaved, onClose } = props
  const quotePrice = useCallback<NonNullable<ComponentProps<typeof ClientPackageDialog>['quotePrice']>>(
    (destination, signal, options) => quoteAdminDeliveryPrice(request.ownerAccountId, destination, 'NORMAL', accessToken, signal, options),
    [request.ownerAccountId, accessToken],
  )

  if (item) return <MovePackageDialog {...props} item={item} />

  const number = request.packages.length + 1
  return <ClientPackageDialog accessToken={accessToken} packageNumber={number} initialValue={emptyClientPackage(request.id)}
    geocodingClientAccountId={administration ? request.ownerAccountId : undefined}
    allowManualFee={administration} quotePrice={administration ? quotePrice : undefined}
    headerContent={<p className="request-package-context"><MapPin aria-hidden="true" />
      <SellerName name={request.ownerDisplayName} page={request.sellerPageName} /> · {pickupLabel(request)} · {formatDate(request.requestedDate)}
    </p>}
    onClose={onClose} onSave={async (draft) => {
      const add = administration ? addAdminDeliveryPackage : addDeliveryPackage
      await add(request.id, request.version, packageCreationInput(draft, number, administration), accessToken)
      onSaved(`Colis de ${draft.recipientName} ajouté à la demande « ${pickupLabel(request)} ».`)
    }} />
}

function MovePackageDialog({ context: { request }, item, accessToken, administration, onSaved, onClose }: Props & { item: Parcel }) {
  const titleId = useId()
  const [targets, setTargets] = useState<Request[]>()
  const [targetId, setTargetId] = useState('')
  const [pickup, setPickup] = useState<Location>({})
  const [details, setDetails] = useState<PickupDetailsDraft>(() => ({
    pickupTime: request.pickupTime?.slice(0, 5) ?? '',
    pickupContact: request.pickupContact === request.ownerPhone ? '' : request.pickupContact ?? '',
    pickupNote: request.pickupNote ?? '',
  }))
  const [error, setError] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const existing = targets?.find((target) => target.id === targetId)
  const create = targetId === 'new'

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previousOverflow }
  }, [])

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving && !document.querySelector('.location-modal')) onClose()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose, saving])

  useEffect(() => {
    const controller = new AbortController()
    const list = administration ? listAdminPackageMoveTargets : listPackageMoveTargets
    void list(request.id, accessToken, controller.signal).then((result) => {
      if (controller.signal.aborted) return
      setTargets(result)
      if (result.length === 0) setTargetId('new')
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Chargement des demandes impossible.')
    })
    return () => controller.abort()
  }, [administration, accessToken, request.id, retry])

  async function move() {
    if (saving || (!create && !existing)) return
    if (create && !locationConfirmed(pickup)) { setError('Confirmez le nouveau point de retrait sur la carte.'); return }
    if (create && details.pickupContact.trim() && !validContacts(details.pickupContact)) { setError(CONTACTS_ERROR); return }
    setSaving(true)
    setError(undefined)
    try {
      const transfer = administration ? moveAdminDeliveryPackage : moveDeliveryPackage
      const destination = await transfer(item.id, {
        expectedVersion: item.version,
        ...(existing
          ? { targetRequestId: existing.id, targetRequestVersion: existing.version }
          : pickupInput(pickup, details)),
      }, accessToken)
      onSaved(`Colis de ${item.recipientName} déplacé vers « ${pickupLabel(destination)} ».`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Le colis n’a pas pu être déplacé.')
      setSaving(false)
    }
  }

  return createPortal(
    <div className="client-modal-overlay" role="presentation" onMouseDown={(event) => {
      if (!saving && event.target === event.currentTarget) onClose()
    }}>
      <section role="dialog" className="client-package-dialog request-move-dialog" aria-labelledby={titleId} aria-modal="true">
        <header className="client-modal-header">
          <div className="client-modal-title">
            <span aria-hidden="true"><ArrowRightLeft /></span>
            <div><p className="eyebrow">{formatDate(request.requestedDate)}</p><h2 id={titleId}>Déplacer le colis</h2></div>
          </div>
          <button className="icon-button" type="button" aria-label="Fermer" disabled={saving} onClick={onClose}><X aria-hidden="true" /></button>
        </header>
        <fieldset className="client-package-dialog__body client-package-dialog__fields" disabled={saving}>
          <p className="request-package-context"><MapPin aria-hidden="true" />
            <SellerName name={request.ownerDisplayName} page={request.sellerPageName} /> · Retrait actuel : {pickupLabel(request)}
          </p>
          <p className="request-move-description">Choisissez le nouveau retrait du colis de <strong>{item.recipientName}</strong>.
            {request.packages.length === 1 ? ' C’est le dernier colis : la demande d’origine disparaîtra de la liste.'
              : ' Le retrait des autres colis ne changera pas.'}</p>
          {!targets && !error && <p className="request-move-description" role="status">Chargement des demandes…</p>}
          {targets && <div role="radiogroup" aria-label="Demande de destination" className="client-choice-stack request-move-targets">
            {targets.map((target) => (
              <label key={target.id} className="client-check-card">
                <input type="radio" name="move-target" value={target.id} checked={target.id === targetId}
                  onChange={() => { setTargetId(target.id); setError(undefined) }} />
                <span><strong>{pickupLabel(target)}{target.pickupTime && ` · ${target.pickupTime.slice(0, 5)}`}</strong>
                  <small>{target.packages.length} colis · {target.packages.slice(0, 3).map((parcel) => parcel.recipientName).join(', ')}
                    {target.packages.length > 3 && '…'}</small></span>
              </label>
            ))}
            <label className="client-check-card">
              <input type="radio" name="move-target" value="new" checked={create}
                onChange={() => { setTargetId('new'); setError(undefined) }} />
              <span><strong><PackagePlus aria-hidden="true" />Nouvelle demande</strong>
                <small>{targets.length ? 'Choisir un autre point de retrait pour cette date.' : 'Aucune autre demande disponible pour cette date.'}</small></span>
            </label>
          </div>}
          {create && <>
            <label className="client-field"><span>Libellé du retrait</span>
              <input maxLength={200} value={pickup.label ?? ''} placeholder="Ex. Boutique Analakely"
                onChange={(event) => setPickup({ ...pickup, label: event.target.value })} />
            </label>
            <div className="client-location-block">
              <LocationPicker accessToken={accessToken} value={pickup} title="Point de retrait"
                description="Confirmez le nouveau lieu de récupération de ce colis."
                onChange={(location) => setPickup({ ...location, label: pickup.label?.trim() || location.label || location.destinationQuery })} />
            </div>
            <PickupDetailsFields value={details} onChange={setDetails} defaultContact={request.ownerPhone} />
          </>}
          {error && <p className="client-alert client-alert--error" role="alert">{error}</p>}
          {error && !targets && <Button variant="secondary" onClick={() => { setError(undefined); setRetry(retry + 1) }}>Réessayer</Button>}
        </fieldset>
        <footer className="client-modal-footer">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Annuler</Button>
          <Button disabled={saving || (!existing && !create)} onClick={() => void move()}>
            {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <ArrowRightLeft aria-hidden="true" />}
            {saving ? 'Déplacement…' : 'Déplacer le colis'}
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
