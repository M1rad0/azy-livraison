import { SellerName } from '../SellerFacebook'
import { useId, useState } from 'react'
import { changePackageFollowUp, type DatedOperationPackage, type PostponedPackage } from '../../api/admin'
import { ConfirmDialog } from '../ConfirmDialog'
import { CourierCombobox, type CourierComboboxOption } from './CourierCombobox'
import { errorMessage, formatAriary, formatDate, suggestedPackageHolder } from './adminHelpers'

type Props = {
  accessToken: string
  onClose: () => void
  onSaved: () => void
} & (
  | { target: 'RETURN_TO_SENDER'; item: PostponedPackage; couriers: CourierComboboxOption[] }
  | { target: 'POSTPONED'; item: DatedOperationPackage }
)

export function PackageFollowUpDialog(props: Props) {
  const { item, target, accessToken, onClose, onSaved } = props
  const parcel = item.package
  const toReturn = target === 'RETURN_TO_SENDER'
  // Only closed reports enter the postponed queue. For returns, the server
  // must verify that the report is still in the state shown to the admin.
  const reportClosed = toReturn || item.reportClosed
  const suggestion = suggestedPackageHolder(item)
  const [holder, setHolder] = useState(suggestion.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const chooserId = useId()
  const disabled = reportClosed == null || (toReturn && !holder)

  async function confirm() {
    if (busy || disabled || reportClosed == null) return
    setBusy(true)
    setError(undefined)
    try {
      await changePackageFollowUp(item.serviceDate, parcel.packageId, {
        target, version: parcel.version, reportClosed, ...(toReturn ? { holderCourierId: holder } : {}),
      }, accessToken)
      onSaved()
    } catch (failure) {
      setError(errorMessage(failure))
      setBusy(false)
    }
  }

  return <ConfirmDialog title={toReturn ? 'Passer le colis en retour ?' : 'Reporter ce colis ?'}
    confirmLabel={toReturn ? 'Confirmer le passage en retour' : 'Confirmer le report'}
    busy={busy} confirmDisabled={disabled} onClose={onClose} onConfirm={() => void confirm()}>
    <div className="admin-follow-up">
      <p>Destinataire : <strong>{parcel.recipientName}</strong> · Vendeur : <strong><SellerName name={parcel.ownerDisplayName} page={parcel.sellerPageName} /></strong> · {formatDate(item.serviceDate)}</p>
      {reportClosed ? (
        <p>Le rapport est clôturé. Les frais et les encaissements restent inchangés. Seul le suivi du colis change.</p>
      ) : (
        <p>Le report annulera les frais ({formatAriary(parcel.chargedDeliveryFeeAriary)}) et l’encaissement ({formatAriary(parcel.recoveredAriary)}) de ce colis dans le compte rendu.</p>
      )}
      {props.target === 'RETURN_TO_SENDER' ? <>
        <p>Le livreur devra rendre le colis au vendeur. Vous confirmerez la remise dans Retours.</p>
        <fieldset disabled={busy}>
          <label htmlFor={chooserId}>Livreur qui possède le colis</label>
          <CourierCombobox inputId={chooserId} couriers={props.couriers} value={holder}
            missingLabel={holder === suggestion.id ? suggestion.name ?? undefined : undefined}
            onChange={(id) => { setHolder(id); setError(undefined) }} />
        </fieldset>
      </> : (
        <p>{reportClosed ? 'Le colis rejoindra l’onglet Reportés.' : 'Le colis apparaîtra dans Reportés après clôture.'} Vous choisirez la nouvelle date plus tard.</p>
      )}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
    </div>
  </ConfirmDialog>
}
