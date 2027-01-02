import { SellerName } from '../SellerFacebook'
import { ContactLinks } from '../ParcelContacts'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowRightLeft,
  Ban,
  CalendarDays,
  CircleDollarSign,
  Clock3,
  CheckCircle2,
  Filter,
  MapPin,
  PackageOpen,
  PackagePlus,
  Phone,
  Pencil,
  CalendarClock,
  RefreshCw,
  Search,
  Smartphone,
  UserRound,
  UsersRound,
} from 'lucide-react'
import type { DeliveryPackage, DeliveryRequest } from '../../api/admin'
import { formatOneHourWindow } from '../../deliveryWindows'
import { ConfirmDialog } from '../ConfirmDialog'
import { Button } from '../Button'
import { ExistingPackageActions, type EditablePackageContext } from '../ExistingPackageActions'
import { canManageRequestPackages, RequestPackageDialog, type RequestPackageAction } from '../RequestPackageDialog'
import { AdminPickupDetailsDialog } from './AdminPickupDetailsDialog'
import {
  antananarivoToday,
  formatAriary,
  formatDate,
  locationLabel,
  packageStatusLabel,
  requestStatusLabel,
} from './adminHelpers'

export interface PendingQueueFilters {
  scope: 'ALL' | 'PERIOD'
  from: string
  to: string
  client: string
}

interface AdminQueuePanelProps {
  accessToken?: string
  requests: DeliveryRequest[]
  filters: PendingQueueFilters
  busy: boolean
  onFiltersChange: (filters: PendingQueueFilters) => void
  onReload: () => void
  onCancelPackage: (deliveryPackage: DeliveryPackage) => Promise<void>
  onOpenDispatch: () => void
}

export function AdminQueuePanel({
  accessToken,
  requests,
  filters,
  busy,
  onFiltersChange,
  onReload,
  onCancelPackage,
  onOpenDispatch,
}: AdminQueuePanelProps) {
  const [draft, setDraft] = useState(filters)
  const [filterError, setFilterError] = useState<string>()
  const [packageToCancel, setPackageToCancel] = useState<DeliveryPackage>()
  const [cancelling, setCancelling] = useState(false)
  const [actionError, setActionError] = useState<string>()
  const [packageAction, setPackageAction] = useState<EditablePackageContext>()
  const [requestAction, setRequestAction] = useState<RequestPackageAction>()
  const [success, setSuccess] = useState<string>()
  const [pickupToEdit, setPickupToEdit] = useState<DeliveryRequest>()
  const pendingPackages = requests.flatMap((request) => request.packages)
    .filter((deliveryPackage) => deliveryPackage.status === 'PENDING' && !deliveryPackage.finalOutcome)
  const clientCount = new Set(requests.map((request) => request.ownerAccountId)).size
  const hasActiveFilters = filters.scope === 'PERIOD' || Boolean(filters.client)
  const today = antananarivoToday()

  useEffect(() => setDraft(filters), [filters])

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft.scope === 'PERIOD' && draft.from && draft.to && draft.from > draft.to) {
      setFilterError('La date de début doit précéder la date de fin.')
      return
    }
    setFilterError(undefined)
    onFiltersChange({
      ...draft,
      from: draft.scope === 'PERIOD' ? draft.from : '',
      to: draft.scope === 'PERIOD' ? draft.to : '',
      client: draft.client.trim(),
    })
  }

  function clearFilters() {
    const cleared: PendingQueueFilters = { scope: 'ALL', from: '', to: '', client: '' }
    setDraft(cleared)
    setFilterError(undefined)
    onFiltersChange(cleared)
  }

  async function confirmCancellation() {
    if (!packageToCancel) return
    setCancelling(true)
    setActionError(undefined)
    setSuccess(undefined)
    try {
      await onCancelPackage(packageToCancel)
      setPackageToCancel(undefined)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Le colis n’a pas pu être annulé.')
      setPackageToCancel(undefined)
    } finally {
      setCancelling(false)
    }
  }

  function openRequestAction(action: RequestPackageAction) {
    setSuccess(undefined)
    setActionError(undefined)
    setRequestAction(action)
  }

  return (
    <section className="admin-panel" aria-labelledby="queue-title">
      <header className="admin-panel__heading">
        <div>
          <p className="admin-eyebrow">Vue globale</p>
          <h2 id="queue-title">Livraisons en attente</h2>
          <p>Retrouvez tous les colis encore à dispatcher, quelle que soit leur date demandée.</p>
        </div>
        <div className="admin-toolbar">
          <Button tone="admin" onClick={onOpenDispatch}>Préparer la journée</Button>
          <button className="admin-icon-button" type="button" onClick={onReload} disabled={busy} aria-label="Actualiser les livraisons en attente">
            <RefreshCw className={busy ? 'admin-spin' : undefined} aria-hidden="true" />
          </button>
        </div>
      </header>

      <form className={`admin-queue-filters${draft.scope === 'PERIOD' ? ' admin-queue-filters--period' : ''}`} onSubmit={applyFilters}>
        <div className="admin-queue-filters__scope">
          <span><Filter aria-hidden="true" />Dates demandées</span>
          <div className="admin-segmented" role="group" aria-label="Période des livraisons">
            <button className={draft.scope === 'ALL' ? 'is-active' : undefined} type="button" onClick={() => setDraft((current) => ({ ...current, scope: 'ALL' }))}>Toutes les dates</button>
            <button className={draft.scope === 'PERIOD' ? 'is-active' : undefined} type="button" onClick={() => setDraft((current) => ({ ...current, scope: 'PERIOD' }))}>Une période</button>
          </div>
        </div>
        {draft.scope === 'PERIOD' && (
          <div className="admin-queue-filters__period">
            <label><span>Du</span><input type="date" required value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} /></label>
            <label><span>Au</span><input type="date" required value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} /></label>
          </div>
        )}
        <label className="admin-queue-filters__search">
          <span><Search aria-hidden="true" />Rechercher un client</span>
          <input type="search" value={draft.client} maxLength={100} placeholder="Nom, identifiant ou téléphone" onChange={(event) => setDraft((current) => ({ ...current, client: event.target.value }))} />
        </label>
        <div className="admin-queue-filters__actions">
          {hasActiveFilters && <Button tone="admin" variant="secondary" onClick={clearFilters}>Tout afficher</Button>}
          <Button tone="admin" type="submit" disabled={busy}><Search aria-hidden="true" />Appliquer</Button>
        </div>
        {filterError && <p className="admin-queue-filters__error" role="alert">{filterError}</p>}
      </form>

      {actionError && <div className="admin-callout admin-callout--error" role="alert"><Ban aria-hidden="true" /><div><strong>Annulation impossible</strong><span>{actionError}</span></div></div>}
      {success && <div className="admin-callout" role="status"><CheckCircle2 aria-hidden="true" /><span>{success}</span></div>}

      {!busy || requests.length > 0 ? (
        <div className="admin-stats" aria-label="Situation globale des livraisons en attente">
          <article>
            <span><PackageOpen aria-hidden="true" /></span>
            <div><strong>{pendingPackages.length}</strong><small>colis en attente</small></div>
          </article>
          <article>
            <span><Clock3 aria-hidden="true" /></span>
            <div><strong>{requests.length}</strong><small>demande{requests.length > 1 ? 's' : ''} concernée{requests.length > 1 ? 's' : ''}</small></div>
          </article>
          <article>
            <span><UsersRound aria-hidden="true" /></span>
            <div><strong>{clientCount}</strong><small>client{clientCount > 1 ? 's' : ''}</small></div>
          </article>
        </div>
      ) : null}

      {busy && requests.length === 0 ? (
        <div className="admin-empty"><RefreshCw className="admin-spin" aria-hidden="true" /><strong>Chargement des livraisons…</strong></div>
      ) : requests.length === 0 ? (
        <div className="admin-empty"><PackageOpen aria-hidden="true" /><strong>{hasActiveFilters ? 'Aucun résultat pour ces filtres' : 'Aucune livraison en attente'}</strong><span>{hasActiveFilters ? 'Modifiez la période ou la recherche client.' : 'Les nouvelles demandes apparaîtront ici.'}</span></div>
      ) : (
        <>
          <div className="admin-selection-bar admin-selection-bar--automatic">
            <span><strong>{pendingPackages.length}</strong> colis en attente</span>
            <small>Le plan inclura automatiquement toute la file admissible de la date choisie.</small>
          </div>

          <div className="admin-request-list">
            {requests.map((request) => {
              const canManage = canManageRequestPackages(request, today)
              return (
              <article className="admin-request-card" key={request.id}>
                <header>
                  <div className="admin-request-card__identity">
                    <span aria-hidden="true"><UserRound /></span>
                    <div>
                      <small>Compte client</small>
                      <strong><SellerName name={request.ownerDisplayName} page={request.sellerPageName} /></strong>
                      <span><Phone aria-hidden="true" />{request.ownerPhone ? <ContactLinks stacked value={request.ownerPhone} /> : 'Contact non renseigné'}</span>
                    </div>
                  </div>
                  <div className="admin-request-card__meta">
                    <span className={`admin-request-date${request.requestedDate < today ? ' is-overdue' : ''}`}>
                      <CalendarDays aria-hidden="true" />Demandée pour le {formatDate(request.requestedDate)}
                    </span>
                    {request.capacity.accepted && <span className="admin-chip admin-chip--warning">Ancien dépassement enregistré</span>}
                    <span className="admin-chip">{requestStatusLabel(request.status)}</span>
                    <strong>{request.packages.filter((deliveryPackage) => deliveryPackage.status === 'PENDING' && !deliveryPackage.finalOutcome).length} colis</strong>
                  </div>
                </header>

                <div className="admin-pickup-summary">
                  <MapPin aria-hidden="true" />
                  <div><small>Point de retrait{request.pickupTime ? ` · ${request.pickupTime.slice(0, 5)}` : ''}</small><strong>{locationLabel(request.pickup)}</strong>
                    {request.pickupContact && <small><ContactLinks stacked value={request.pickupContact} /></small>}{request.pickupNote && <small>{request.pickupNote}</small>}</div>
                  {accessToken && <Button tone="admin" variant="secondary" size="small" onClick={() => setPickupToEdit(request)}><Pencil aria-hidden="true" />Consignes</Button>}
                  {accessToken && canManage && (
                    <Button tone="admin" size="small" disabled={busy} onClick={() => openRequestAction({ request })}>
                      <PackagePlus aria-hidden="true" />Ajouter un colis
                    </Button>
                  )}
                </div>

                <div className="admin-package-table" role="table" aria-label={`Colis de ${request.ownerDisplayName}`}>
                  <div className="admin-package-row admin-package-row--header" role="row">
                    <span role="columnheader">Destinataire</span>
                    <span role="columnheader">Destination</span>
                    <span role="columnheader">Contact</span>
                    <span role="columnheader">À récupérer</span>
                    <span role="columnheader">Paiement</span>
                    <span role="columnheader">État</span>
                    <span role="columnheader" className="admin-package-actions-heading">Actions</span>
                  </div>
                  {request.packages.filter((deliveryPackage) => deliveryPackage.status === 'PENDING' && !deliveryPackage.finalOutcome).map((deliveryPackage) => {
                    const cancellable = deliveryPackage.status === 'PENDING' && !deliveryPackage.finalOutcome
                    const deliveryWindow = formatOneHourWindow(
                      deliveryPackage.desiredDeliveryTime,
                      deliveryPackage.desiredDeliveryEndTime,
                      deliveryPackage.desiredDeliveryEndsNextDay,
                      deliveryPackage.deliveryTimePreference,
                    )
                    return (
                      <div className="admin-package-row" role="row" key={deliveryPackage.id}>
                        <span role="cell" className="admin-package-recipient"><strong>{deliveryPackage.recipientName}</strong>{deliveryPackage.packageContent && <small>{deliveryPackage.packageContent}</small>}{deliveryPackage.faritra && <small>Faritra</small>}</span>
                        <span role="cell" className="admin-package-destination"><MapPin aria-hidden="true" /><span>{locationLabel(deliveryPackage.destination)}<small>{deliveryPackage.pricingZoneName ? `Zone ${deliveryPackage.pricingZoneName}` : 'Tarif non disponible'}{deliveryWindow ? ` · créneau ${deliveryWindow}` : ''}</small></span></span>
                        <span role="cell"><ContactLinks stacked value={deliveryPackage.contact} /></span>
                        <span role="cell" className="admin-package-amount"><strong>{formatAriary(deliveryPackage.amountToCollectAriary)}</strong><small>{deliveryPackage.deliveryFeeAriary != null ? `dont ${formatAriary(deliveryPackage.deliveryFeeAriary)} de livraison` : 'Tarif indisponible'}</small></span>
                        <span role="cell" className="admin-package-payment">
                          <CircleDollarSign aria-hidden="true" />
                          <span>À encaisser{deliveryPackage.mobileMoneyPaid && <small><Smartphone aria-hidden="true" />Mobile Money signalé</small>}</span>
                        </span>
                        <span role="cell"><i className={`admin-status-dot admin-status-dot--${deliveryPackage.status.toLowerCase()}`} />{packageStatusLabel(deliveryPackage.status)}</span>
                        <span role="cell" className="admin-package-actions">
                          {deliveryPackage.canEdit && accessToken && <>
                            <button className="admin-table-action" type="button" aria-label={`Modifier le colis de ${deliveryPackage.recipientName}`} title="Modifier"
                              onClick={() => setPackageAction({ item: deliveryPackage, ownerAccountId: request.ownerAccountId, requestedDate: request.requestedDate, requestKind: request.requestKind, action: 'EDIT' })}><Pencil aria-hidden="true" /></button>
                            {canManage && <button className="admin-table-action" type="button" disabled={busy}
                              aria-label={`Déplacer le colis de ${deliveryPackage.recipientName}`} title="Déplacer vers une autre demande"
                              onClick={() => openRequestAction({ request, item: deliveryPackage })}><ArrowRightLeft aria-hidden="true" /></button>}
                            <button className="admin-table-action" type="button" aria-label={`Reprogrammer le colis de ${deliveryPackage.recipientName}`} title="Reprogrammer"
                              onClick={() => setPackageAction({ item: deliveryPackage, ownerAccountId: request.ownerAccountId, requestedDate: request.requestedDate, requestKind: request.requestKind, action: 'RESCHEDULE' })}><CalendarClock aria-hidden="true" /></button>
                          </>}
                          <button
                            className="admin-table-action admin-table-action--danger"
                            type="button"
                            aria-label={`Annuler le colis de ${deliveryPackage.recipientName}`}
                            disabled={!cancellable}
                            onClick={() => setPackageToCancel(deliveryPackage)}
                          ><Ban aria-hidden="true" /></button>
                        </span>
                      </div>
                    )
                  })}
                </div>
              </article>
              )
            })}
          </div>
        </>
      )}

      {packageAction && accessToken && <ExistingPackageActions context={packageAction} accessToken={accessToken} administration onSaved={onReload} onClose={() => setPackageAction(undefined)} />}
      {requestAction && accessToken && <RequestPackageDialog context={requestAction} accessToken={accessToken} administration
        onClose={() => setRequestAction(undefined)} onSaved={(message) => { setRequestAction(undefined); setSuccess(message); onReload() }} />}
      {pickupToEdit && accessToken && <AdminPickupDetailsDialog request={pickupToEdit} accessToken={accessToken} onSaved={onReload} onClose={() => setPickupToEdit(undefined)} />}
      {packageToCancel && (
        <ConfirmDialog
          title="Annuler ce colis ?"
          confirmLabel="Annuler le colis"
          busy={cancelling}
          danger
          onClose={() => setPackageToCancel(undefined)}
          onConfirm={() => void confirmCancellation()}
        >
          <p>Le colis destiné à <strong>{packageToCancel.recipientName}</strong> sera annulé et libérera immédiatement une place. Seuls les colis encore en attente peuvent être annulés.</p>
        </ConfirmDialog>
      )}
    </section>
  )
}
