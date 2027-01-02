import { SellerName } from '../SellerFacebook'
import { useEffect, useState, type FormEvent } from 'react'
import { Ban, CheckCircle2, ClockArrowUp, EyeOff, PackageX, X } from 'lucide-react'
import type { Courier, DailyOperationPackage, DeliveryPackageOutcome } from '../../api/admin'
import { formatAriary } from './adminHelpers'
import { CourierCombobox } from './CourierCombobox'

type EditableOutcome = DeliveryPackageOutcome

const choices: Array<{
  value: EditableOutcome
  label: string
  detail: string
  icon: typeof CheckCircle2
}> = [
  { value: 'DELIVERED', label: 'Livré', detail: 'Le montant réellement récupéré sera comptabilisé.', icon: CheckCircle2 },
  { value: 'POSTPONED', label: 'Reporté', detail: 'Aucun frais ni encaissement pour cette journée.', icon: ClockArrowUp },
  { value: 'RETURN_TO_SENDER', label: 'À retourner', detail: 'Les frais restent dus, même si aucun montant n’a été récupéré.', icon: PackageX },
  { value: 'CANCELLED', label: 'Annulé', detail: 'Résultat final visible dans le rapport, sans frais ni encaissement.', icon: Ban },
  { value: 'OMITTED', label: 'Omis du rapport', detail: 'Comme une annulation, sans frais ni encaissement, mais absent des rapports et exports.', icon: EyeOff },
]

export interface PackageOutcomeInput {
  outcome: EditableOutcome
  actualCollectedAriary?: number | null
  actualCourierId?: string | null
  note?: string | null
}

export function AdminPackageOutcomeDialog({
  deliveryPackage,
  couriers,
  busy,
  error,
  onSave,
  onClose,
}: {
  deliveryPackage: DailyOperationPackage
  couriers: Courier[]
  busy: boolean
  error?: string
  onSave: (input: PackageOutcomeInput) => void
  onClose: () => void
}) {
  const initialOutcome = deliveryPackage.finalOutcome ?? 'DELIVERED'
  const [outcome, setOutcome] = useState<EditableOutcome>(initialOutcome)
  const [actualAmount, setActualAmount] = useState(() => String(
    deliveryPackage.actualCollectedAriary
      ?? (initialOutcome === 'RETURN_TO_SENDER' ? 0 : deliveryPackage.amountToCollectAriary),
  ))
  const [actualCourierId, setActualCourierId] = useState(
    deliveryPackage.actualCourierId ?? deliveryPackage.followUpCourierId ?? deliveryPackage.distributorCourierId ?? '',
  )
  const [note, setNote] = useState(deliveryPackage.outcomeNote ?? '')
  const [validationError, setValidationError] = useState<string>()
  const courierHelpId = `actual-courier-help-${deliveryPackage.packageId}`
  const selectedCourierIsMissing = actualCourierId !== ''
    && !couriers.some((courier) => courier.id === actualCourierId)
  const missingCourierName = actualCourierId === deliveryPackage.actualCourierId
    ? deliveryPackage.actualCourierName
    : actualCourierId === deliveryPackage.followUpCourierId ? deliveryPackage.followUpCourierName : deliveryPackage.distributorCourierName

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose])

  function choose(next: EditableOutcome) {
    setOutcome(next)
    setValidationError(undefined)
    if (next === 'RETURN_TO_SENDER' && deliveryPackage.actualCollectedAriary == null) setActualAmount('0')
    if (next === 'DELIVERED' && deliveryPackage.actualCollectedAriary == null) {
      setActualAmount(String(deliveryPackage.amountToCollectAriary))
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const needsAmount = outcome === 'DELIVERED' || outcome === 'RETURN_TO_SENDER'
    const parsedAmount = Number(actualAmount)
    if (needsAmount && (!Number.isSafeInteger(parsedAmount) || parsedAmount < 0)) {
      setValidationError('Indiquez un montant réellement récupéré valide, en ariary entiers.')
      return
    }
    if (needsAmount && !actualCourierId) {
      setValidationError('Choisissez le livreur réellement intervenu.')
      return
    }
    onSave({
      outcome,
      actualCollectedAriary: needsAmount ? parsedAmount : null,
      actualCourierId: needsAmount ? actualCourierId : null,
      note: note.trim() || null,
    })
  }

  const applicableFee = deliveryPackage.finalDeliveryFeeAriary ?? deliveryPackage.deliveryFeeAriary ?? 0
  const projectedFee = outcome === 'DELIVERED' || outcome === 'RETURN_TO_SENDER' ? applicableFee : 0
  const projectedRecovered = outcome === 'DELIVERED' || outcome === 'RETURN_TO_SENDER' ? (Number(actualAmount) || 0) : 0

  return (
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <form className="admin-outcome-dialog" role="dialog" aria-modal="true" aria-labelledby="outcome-dialog-title" onSubmit={submit}>
        <header>
          <div><p className="admin-eyebrow">Compte rendu</p><h2 id="outcome-dialog-title">Situation du colis de {deliveryPackage.recipientName}</h2></div>
          <button type="button" aria-label="Fermer" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button>
        </header>

        <div className="admin-outcome-dialog__body">
          <div className="admin-outcome-package-summary">
            <div><small>Compte client</small><strong><SellerName name={deliveryPackage.ownerDisplayName} page={deliveryPackage.sellerPageName} /></strong></div>
            <div><small>Montant prévu</small><strong>{formatAriary(deliveryPackage.amountToCollectAriary)}</strong></div>
            <div><small>Frais de livraison</small><strong>{formatAriary(applicableFee)}</strong></div>
          </div>

          {deliveryPackage.returnCompletedAt && <p>Colis remis au vendeur : son état ne peut plus être modifié.</p>}
          <fieldset className="admin-outcome-choices" disabled={Boolean(deliveryPackage.returnCompletedAt)}>
            <legend>État final du colis</legend>
            {choices.map(({ value, label, detail, icon: Icon }) => (
              <label className={outcome === value ? 'is-selected' : undefined} key={value}>
                <input type="radio" name="outcome" value={value} checked={outcome === value} onChange={() => choose(value)} />
                <span><Icon aria-hidden="true" /></span>
                <div><strong>{label}</strong><small>{detail}</small></div>
              </label>
            ))}
          </fieldset>

          {(outcome === 'DELIVERED' || outcome === 'RETURN_TO_SENDER') && (
            <div className="admin-outcome-field">
              <label htmlFor={`actual-courier-${deliveryPackage.packageId}`}>Livreur réellement intervenu</label>
              <CourierCombobox
                couriers={couriers}
                value={actualCourierId}
                inputId={`actual-courier-${deliveryPackage.packageId}`}
                missingLabel={selectedCourierIsMissing ? (missingCourierName ?? undefined) : undefined}
                describedBy={courierHelpId}
                onChange={(courierId) => {
                  setActualCourierId(courierId)
                  setValidationError(undefined)
                }}
              />
              <small id={courierHelpId}>
                Prévu lors du dispatch : {deliveryPackage.distributorCourierName ?? 'aucun livreur affecté'}.
                {actualCourierId === deliveryPackage.distributorCourierId
                  ? ' Ce choix est repris automatiquement.'
                  : ' Modifiez ce choix si une autre personne a réellement effectué la livraison ou la tentative.'}
              </small>
            </div>
          )}

          {(outcome === 'DELIVERED' || outcome === 'RETURN_TO_SENDER') && (
            <label className="admin-outcome-field">
              <span>Montant réellement récupéré (Ar)</span>
              <input type="number" min="0" step="1" required value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} />
              {deliveryPackage.mobileMoneyPaid && <small>Le signalement Mobile Money reste informatif et ne modifie pas ce montant.</small>}
            </label>
          )}

          <label className="admin-outcome-field">
            <span>Note facultative</span>
            <textarea rows={3} maxLength={1000} value={note} placeholder="Précision communiquée par le livreur…" onChange={(event) => setNote(event.target.value)} />
          </label>

          <div className="admin-outcome-projection">
            <div><small>Récupéré</small><strong>{formatAriary(projectedRecovered)}</strong></div>
            <span>−</span>
            <div><small>Frais</small><strong>{formatAriary(projectedFee)}</strong></div>
            <span>=</span>
            <div><small>À reverser</small><strong>{formatAriary(projectedRecovered - projectedFee)}</strong></div>
          </div>

          {(validationError || error) && <p className="admin-form-error" role="alert">{validationError ?? error}</p>}
        </div>

        <footer>
          <button className="admin-button admin-button--ghost" type="button" disabled={busy} onClick={onClose}>Annuler</button>
          <button className="admin-button" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer cet état'}</button>
        </footer>
      </form>
    </div>
  )
}
