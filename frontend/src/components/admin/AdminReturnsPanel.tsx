import { useState } from 'react'
import { Bike, CheckCircle2, MapPin, PackageCheck, RefreshCw, Search } from 'lucide-react'
import { listPendingReturns, markReturnCompleted, type DatedOperationPackage } from '../../api/admin'
import { Button } from '../Button'
import { ConfirmDialog } from '../ConfirmDialog'
import { errorMessage, formatDate } from './adminHelpers'
import { dispatchPlaceText } from './manualDispatchPresentation'
import { usePackageFollowUp } from './usePackageFollowUp'

export function AdminReturnsPanel({ accessToken }: { accessToken: string }) {
  const { items, query, setQuery, appliedQuery, setAppliedQuery, loading, error, load, remove } =
    usePackageFollowUp(accessToken, listPendingReturns)
  const [selected, setSelected] = useState<DatedOperationPackage>()
  const [saving, setSaving] = useState(false)
  const [dialogError, setDialogError] = useState<string>()
  const [success, setSuccess] = useState<string>()

  async function confirmReturn() {
    if (!selected || saving) return
    const { serviceDate, package: parcel } = selected
    setSaving(true)
    setDialogError(undefined)
    try {
      await markReturnCompleted(serviceDate, parcel.packageId, parcel.version, accessToken)
      remove(parcel.packageId)
      setSelected(undefined)
      setSuccess(`Colis de ${parcel.recipientName} remis à ${parcel.ownerDisplayName}.`)
      await load()
    } catch (failure) {
      setDialogError(errorMessage(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-panel" aria-labelledby="returns-title">
      <header className="admin-panel__heading">
        <div>
          <p className="admin-eyebrow">Suivi des retours</p>
          <h2 id="returns-title">Colis à retourner</h2>
          <p>Confirmez la remise au vendeur, même si la journée est clôturée.</p>
        </div>
        <button className="admin-icon-button" type="button" disabled={loading || saving}
          aria-label="Actualiser les retours" onClick={() => { setSuccess(undefined); void load() }}>
          <RefreshCw className={loading ? 'admin-spin' : undefined} aria-hidden="true" />
        </button>
      </header>
      {success && <div className="admin-callout" role="status"><CheckCircle2 aria-hidden="true" />
        <div><strong>Retour confirmé</strong><span>{success}</span></div>
      </div>}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <section className="admin-day-workspace">
        <form className="admin-day-workspace__toolbar" onSubmit={(event) => {
          event.preventDefault()
          setSuccess(undefined)
          if (query.trim() === appliedQuery) void load()
          else setAppliedQuery(query.trim())
        }}>
          <label><Search aria-hidden="true" /><span className="sr-only">Rechercher un retour</span>
            <input type="search" value={query} maxLength={100} placeholder="Vendeur, livreur, destinataire, contact ou lieu"
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          <Button tone="admin" size="small" type="submit" disabled={loading || saving}><Search aria-hidden="true" />Rechercher</Button>
          <strong>{items.length} colis</strong>
        </form>
        <div className="admin-day-package-list" aria-busy={loading}>
          {loading && items.length === 0 ? (
            <div className="admin-empty"><RefreshCw className="admin-spin" aria-hidden="true" /><strong>Chargement des retours…</strong></div>
          ) : !error && items.length === 0 ? (
            <div className="admin-empty"><PackageCheck aria-hidden="true" />
              <strong>{appliedQuery ? 'Aucun retour pour cette recherche' : 'Aucun retour en attente'}</strong>
              {appliedQuery && <Button tone="admin" variant="secondary" size="small"
                onClick={() => { setQuery(''); setAppliedQuery('') }}>Voir tous les retours</Button>}
            </div>
          ) : items.map((item) => {
            const parcel = item.package
            const contact = parcel.pickupContact?.trim() || parcel.ownerPhone
            return (
              <article key={parcel.packageId} className="admin-day-package admin-postponed-package">
                <div className="admin-day-package__identity">
                  <span>{parcel.sequenceNumber}</span>
                  <div>
                    <small>{formatDate(item.serviceDate)}{parcel.requestKind === 'EXPRESS' ? ' · Express' : ''}</small>
                    <strong>{parcel.recipientName}</strong>
                    <em>{dispatchPlaceText(parcel.destination)}</em>
                    <em>{parcel.contact}</em>
                  </div>
                </div>
                <div>
                  <small><MapPin aria-hidden="true" />Retour au vendeur</small>
                  <strong>{parcel.ownerDisplayName}</strong>
                  <em>{dispatchPlaceText(parcel.pickup)}</em>
                  {contact && <em>{contact}</em>}
                </div>
                <div>
                  <small><Bike aria-hidden="true" />Livreur</small>
                  <strong>{parcel.actualCourierName || parcel.distributorCourierName || 'Non renseigné'}</strong>
                  {parcel.actualCourierContact && <em>{parcel.actualCourierContact}</em>}
                </div>
                <div className="admin-day-package__actions">
                  <Button tone="admin" size="small" disabled={loading || saving}
                    aria-label={`Retour effectué pour ${parcel.recipientName} à ${parcel.ownerDisplayName}`}
                    onClick={() => { setSelected(item); setDialogError(undefined); setSuccess(undefined) }}>
                    <PackageCheck aria-hidden="true" />Retour effectué
                  </Button>
                </div>
                {parcel.outcomeNote && <p className="admin-day-package__note">{parcel.outcomeNote}</p>}
              </article>
            )
          })}
        </div>
      </section>
      {selected && <ConfirmDialog title="Confirmer la remise au vendeur ?" confirmLabel="Confirmer le retour"
        busy={saving} onClose={() => setSelected(undefined)} onConfirm={() => void confirmReturn()}>
        <p>Le colis de <strong>{selected.package.recipientName}</strong> du {formatDate(selected.serviceDate)} a bien été remis à <strong>{selected.package.ownerDisplayName}</strong> ?</p>
        <p>Le rappel disparaîtra des prochains briefings.</p>
        {dialogError && <p className="admin-form-error" role="alert">{dialogError}</p>}
      </ConfirmDialog>}
    </section>
  )
}
