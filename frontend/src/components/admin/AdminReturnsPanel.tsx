import { SellerName } from '../SellerFacebook'
import { ContactLinks } from '../ParcelContacts'
import { useCallback, useId, useState } from 'react'
import { Bike, CalendarClock, CheckCircle2, Clock3, History, MapPin, PackageCheck, RefreshCw, Search } from 'lucide-react'
import { listPendingReturns, listReturnHistory, markReturnCompleted, type DatedOperationPackage } from '../../api/admin'
import { Button } from '../Button'
import { ConfirmDialog } from '../ConfirmDialog'
import { errorMessage, formatDate } from './adminHelpers'
import { FinanceListPagination, useFinanceList } from './FinanceListControls'
import { dispatchPlaceText } from './manualDispatchPresentation'
import { usePackageFollowUp } from './usePackageFollowUp'
import { PackageFollowUpDialog } from './PackageFollowUpDialog'

const tabs = [
  { id: 'pending', label: 'En attente', icon: Clock3 },
  { id: 'history', label: 'Historique', icon: History },
] as const

const confirmedAt = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Indian/Antananarivo', dateStyle: 'long', timeStyle: 'short',
})

export function AdminReturnsPanel({ accessToken }: { accessToken: string }) {
  const tabsId = useId()
  const [tab, setTab] = useState<typeof tabs[number]['id']>('pending')
  const showHistory = tab === 'history'
  const pending = usePackageFollowUp(accessToken, listPendingReturns)
  const [historyQuery, setHistoryQuery] = useState('')
  const loadHistory = useCallback((filters: Parameters<typeof listReturnHistory>[1], signal: AbortSignal) =>
    listReturnHistory(accessToken, filters, signal), [accessToken])
  const history = useFinanceList(loadHistory, showHistory)
  const { items, loading, error } = showHistory ? history : pending
  const query = showHistory ? historyQuery : pending.query
  const setQuery = showHistory ? setHistoryQuery : pending.setQuery
  const appliedQuery = showHistory ? history.filters.q : pending.appliedQuery
  const setAppliedQuery = showHistory ? (q: string) => history.change({ q }) : pending.setAppliedQuery
  const load = showHistory ? history.refresh : pending.load
  const [selected, setSelected] = useState<DatedOperationPackage>()
  const [postponeTarget, setPostponeTarget] = useState<DatedOperationPackage>()
  const [saving, setSaving] = useState(false)
  const [dialogError, setDialogError] = useState<string>()
  const [success, setSuccess] = useState<{ title: string; message: string }>()

  async function confirmReturn() {
    if (!selected || saving) return
    const { serviceDate, package: parcel } = selected
    setSaving(true)
    setDialogError(undefined)
    try {
      await markReturnCompleted(serviceDate, parcel.packageId, parcel.version, accessToken)
      pending.remove(parcel.packageId)
      setSelected(undefined)
      setSuccess({ title: 'Retour confirmé', message: `Colis de ${parcel.recipientName} remis à ${parcel.ownerDisplayName}.` })
      await pending.load()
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
          <h2 id="returns-title">{showHistory ? 'Historique des retours' : 'Colis à retourner'}</h2>
          <p>{showHistory ? 'Remises confirmées aux vendeurs, de la plus récente à la plus ancienne.'
            : 'Confirmez la remise au vendeur, même si la journée est clôturée.'}</p>
        </div>
        <button className="admin-icon-button" type="button" disabled={loading || saving}
          aria-label="Actualiser les retours" onClick={() => { setSuccess(undefined); void load() }}>
          <RefreshCw className={loading ? 'admin-spin' : undefined} aria-hidden="true" />
        </button>
      </header>
      <div className="admin-segmented admin-returns-tabs" role="tablist" aria-label="Suivi des retours">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button type="button" key={id} role="tab" id={`${tabsId}-${id}`} aria-controls={`${tabsId}-panel`}
            aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} disabled={saving}
            className={tab === id ? 'is-active' : undefined} onClick={() => setTab(id)}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const next = event.key === 'Home' ? 'pending' : event.key === 'End' ? 'history'
                : showHistory ? 'pending' : 'history'
              setTab(next)
              document.getElementById(`${tabsId}-${next}`)?.focus()
            }}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      {!showHistory && success && <div className="admin-callout" role="status"><CheckCircle2 aria-hidden="true" />
        <div><strong>{success.title}</strong><span>{success.message}</span></div>
      </div>}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <section className="admin-day-workspace" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`}>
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
          <strong>{showHistory ? history.data?.totalElements ?? 0 : items.length} colis</strong>
        </form>
        <div className="admin-day-package-list" key={showHistory ? `history-${history.filters.page}` : tab} aria-busy={loading}>
          {loading && items.length === 0 ? (
            <div className="admin-empty"><RefreshCw className="admin-spin" aria-hidden="true" /><strong>Chargement des retours…</strong></div>
          ) : !error && items.length === 0 ? (
            <div className="admin-empty"><PackageCheck aria-hidden="true" />
              <strong>{appliedQuery ? 'Aucun retour pour cette recherche' : showHistory ? 'Aucun retour confirmé' : 'Aucun retour en attente'}</strong>
              {appliedQuery && <Button tone="admin" variant="secondary" size="small"
                onClick={() => { setQuery(''); setAppliedQuery('') }}>Voir tous les retours</Button>}
            </div>
          ) : items.map((item) => {
            const parcel = item.package
            const contact = parcel.pickupContact?.trim() || parcel.ownerPhone
            const courierContact = parcel.followUpCourierId || parcel.followUpCourierName
              ? parcel.followUpCourierContact : parcel.actualCourierContact
            const completedAt = parcel.followUpReturnCompletedAt ?? parcel.returnCompletedAt
            return (
              <article key={parcel.packageId} className="admin-day-package admin-postponed-package">
                <div className="admin-day-package__identity">
                  <span>{parcel.sequenceNumber}</span>
                  <div>
                    <small>{formatDate(item.serviceDate)}{parcel.requestKind === 'EXPRESS' ? ' · Express' : ''}</small>
                    <strong>{parcel.recipientName}</strong>
                    <em>{dispatchPlaceText(parcel.destination)}</em>
                    <em><ContactLinks value={parcel.contact} /></em>
                  </div>
                </div>
                <div>
                  <small><MapPin aria-hidden="true" />Retour au vendeur</small>
                  <strong><SellerName name={parcel.ownerDisplayName} page={parcel.sellerPageName} /></strong>
                  <em>{dispatchPlaceText(parcel.pickup)}</em>
                  {contact && <em><ContactLinks value={contact} /></em>}
                </div>
                <div>
                  <small><Bike aria-hidden="true" />Livreur</small>
                  <strong>{parcel.followUpCourierName || parcel.actualCourierName || parcel.distributorCourierName || 'Non renseigné'}</strong>
                  {courierContact && <em>{courierContact}</em>}
                </div>
                {showHistory ? (
                  <div className="admin-return-confirmation">
                    <small><CheckCircle2 aria-hidden="true" />Remis au vendeur</small>
                    {completedAt && <strong><time dateTime={completedAt}>
                      {confirmedAt.format(new Date(completedAt))}
                    </time></strong>}
                  </div>
                ) : <div className="admin-day-package__actions">
                  {typeof item.reportClosed === 'boolean' && !completedAt && !parcel.carriedForwardToPackageId && (
                    <Button tone="admin" variant="secondary" size="small" disabled={loading || saving}
                      aria-label={`Reporter le colis de ${parcel.recipientName}`}
                      onClick={() => { setPostponeTarget(item); setSuccess(undefined) }}>
                      <CalendarClock aria-hidden="true" />Reporter
                    </Button>
                  )}
                  <Button tone="admin" size="small" disabled={loading || saving}
                    aria-label={`Retour effectué pour ${parcel.recipientName} à ${parcel.ownerDisplayName}`}
                    onClick={() => { setSelected(item); setDialogError(undefined); setSuccess(undefined) }}>
                    <PackageCheck aria-hidden="true" />Retour effectué
                  </Button>
                </div>}
                {parcel.outcomeNote && <p className="admin-day-package__note">{parcel.outcomeNote}</p>}
              </article>
            )
          })}
        </div>
        {showHistory && history.data && !error && (
          <FinanceListPagination label="Pagination de l’historique des retours" filters={history.filters}
            data={history.data} onChange={history.change} disabled={loading} />
        )}
      </section>
      {postponeTarget && <PackageFollowUpDialog target="POSTPONED" item={postponeTarget}
        accessToken={accessToken} onClose={() => setPostponeTarget(undefined)} onSaved={() => {
          setPostponeTarget(undefined)
          const message = postponeTarget.reportClosed
            ? `Le colis de ${postponeTarget.package.recipientName} est dans Reportés.`
            : `Le colis de ${postponeTarget.package.recipientName} apparaîtra dans Reportés après clôture.`
          setSuccess({ title: 'Colis reporté', message })
          pending.remove(postponeTarget.package.packageId)
          void pending.load()
        }} />}
      {selected && <ConfirmDialog title="Confirmer la remise au vendeur ?" confirmLabel="Confirmer le retour"
        busy={saving} onClose={() => setSelected(undefined)} onConfirm={() => void confirmReturn()}>
        <p>Le colis de <strong>{selected.package.recipientName}</strong> du {formatDate(selected.serviceDate)} a bien été remis à <strong><SellerName name={selected.package.ownerDisplayName} page={selected.package.sellerPageName} /></strong> ?</p>
        <p>Le rappel disparaîtra des prochains briefings.</p>
        {dialogError && <p className="admin-form-error" role="alert">{dialogError}</p>}
      </ConfirmDialog>}
    </section>
  )
}
