import { SellerName } from '../SellerFacebook'
import { ContactLinks } from '../ParcelContacts'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarClock, CalendarDays, CheckCircle2, MapPin, PackageX, Pencil, RefreshCw, Search, X } from 'lucide-react'
import { carryForwardDeliveryPackage, getAdminDeliveryRequest, listCouriers, listPostponedPackages, type CarryForwardOptions, type Courier, type DeliveryPackage, type PostponedPackage } from '../../api/admin'
import type { Location } from '../../api/csvImports'
import { ClientPackageDialog, packageWindowInput, type ClientPackageDraft } from '../ClientPackageDialog'
import { LocationPicker } from '../LocationPicker'
import { CourierCombobox, type CourierComboboxOption } from './CourierCombobox'
import { PackageFollowUpDialog } from './PackageFollowUpDialog'
import { antananarivoToday, errorMessage, formatAriary, formatDate, locationLabel, suggestedPackageHolder } from './adminHelpers'
import { usePackageFollowUp } from './usePackageFollowUp'

function firstTargetDate(sourceDate: string): string {
  const next = new Date(`${sourceDate}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const afterSource = next.toISOString().slice(0, 10)
  return [afterSource, antananarivoToday()].sort().at(-1)!
}

function originalPickup(item: PostponedPackage): Location {
  return { ...item.package.pickup, destinationQuery: item.package.pickup.destinationQuery ?? item.package.pickup.query }
}

function RescheduleFields({ item, accessToken, targetDate, setTargetDate, pickup, setPickup, alreadyHeld, setAlreadyHeld,
  holderCourierId, setHolderCourierId }: {
  item: PostponedPackage; accessToken: string; targetDate: string; setTargetDate: (date: string) => void
  pickup: Location; setPickup: (pickup: Location) => void; alreadyHeld: boolean; setAlreadyHeld: (held: boolean) => void
  holderCourierId: string; setHolderCourierId: (id: string) => void
}) {
  const [couriers, setCouriers] = useState<Courier[]>([])
  const [couriersError, setCouriersError] = useState<string>()
  const [loadingCouriers, setLoadingCouriers] = useState(false)
  const [retry, setRetry] = useState(0)
  const suggestion = suggestedPackageHolder(item)
  useEffect(() => {
    if (!alreadyHeld) return
    const controller = new AbortController()
    setLoadingCouriers(true)
    setCouriersError(undefined)
    void listCouriers(accessToken, controller.signal).then((result) => {
      if (!controller.signal.aborted) setCouriers(result)
    }).catch((failure) => {
      if (!controller.signal.aborted) setCouriersError(errorMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoadingCouriers(false) })
    return () => controller.abort()
  }, [accessToken, alreadyHeld, retry])

  return <div className="client-form-grid admin-reschedule-fields">
    <label className="client-field"><span>Date de livraison</span><input type="date" required min={firstTargetDate(item.serviceDate)} value={targetDate} onChange={(event) => setTargetDate(event.target.value)} /></label>
    <label className="client-check-card"><input type="checkbox" checked={alreadyHeld} onChange={(event) => setAlreadyHeld(event.target.checked)} /><span><strong>Le colis est déjà avec nous</strong><small>Il reste chez un livreur : aucune récupération chez le vendeur ne sera créée.</small></span></label>
    {alreadyHeld ? <div className="client-field">
      <span>Livreur qui possède le colis</span>
      <CourierCombobox couriers={couriers} value={holderCourierId} ariaLabel="Livreur qui possède le colis"
        missingLabel={holderCourierId === suggestion.id ? suggestion.name ?? undefined : undefined}
        onChange={setHolderCourierId} />
      {loadingCouriers && <small role="status">Chargement des livreurs…</small>}
      {couriersError && <><p className="admin-form-error" role="alert">{couriersError}</p><button type="button" className="admin-button admin-button--ghost admin-button--small" onClick={() => setRetry((value) => value + 1)}>Réessayer</button></>}
      <small>Le dernier livreur connu est proposé. Confirmez qui détient réellement le colis.</small>
    </div> : <>
      <label className="client-field"><span>Libellé du retrait</span><input value={pickup.label ?? ''} maxLength={200} onChange={(event) => setPickup({ ...pickup, label: event.target.value })} /></label>
      <LocationPicker accessToken={accessToken} value={pickup} title="Nouveau point de retrait"
        description="Confirmez le lieu où le colis sera récupéré à la date choisie."
        onChange={(next) => setPickup({ ...next, label: pickup.label?.trim() || next.label || next.destinationQuery || 'Nouveau retrait' })} />
    </>}
  </div>
}

function CompleteRescheduleDialog({ item, details, accessToken, onConfirm, onClose }: {
  item: PostponedPackage; details: DeliveryPackage; accessToken: string
  onConfirm: (date: string, pickup: Location | undefined, options: CarryForwardOptions) => Promise<void>; onClose: () => void
}) {
  const [targetDate, setTargetDate] = useState('')
  const [pickup, setPickup] = useState<Location>(() => originalPickup(item))
  const [alreadyHeld, setAlreadyHeld] = useState(false)
  const [holderCourierId, setHolderCourierId] = useState(() => suggestedPackageHolder(item).id)
  const initialValue: ClientPackageDraft = {
    localId: details.id, recipientName: details.recipientName, faritra: details.faritra,
    destination: { ...details.destination, destinationQuery: details.destination.query ?? details.destination.destinationQuery },
    packageContent: details.packageContent ?? '', deliveryComment: details.deliveryComment ?? '',
    contact: details.contact, amountToCollectAriary: String(details.amountToCollectAriary), mobileMoneyPaid: details.mobileMoneyPaid,
    collectDeliveryFeeFromSeller: details.collectDeliveryFeeFromSeller ?? false,
    weightKg: details.weightSource === 'PROVIDED' ? String(details.effectiveWeightKg) : '',
    desiredDeliveryTime: details.desiredDeliveryTime?.slice(0, 5) ?? '', desiredDeliveryEndTime: details.desiredDeliveryEndTime?.slice(0, 5) ?? '',
    deliveryTimePreference: details.deliveryTimePreference,
  }
  return <ClientPackageDialog accessToken={accessToken} initialValue={initialValue} packageNumber={details.sequenceNumber}
    requestKind="NORMAL" geocodingClientAccountId={item.package.ownerAccountId} reportCorrection
    dialogTitle="Modifier et reprogrammer le colis" saveLabel="Reprogrammer le colis"
    pricingNotice="Le tarif d’origine est conservé, même si vous modifiez les informations du colis."
    headerContent={<><p>Les modifications concernent la nouvelle livraison. Le compte rendu d’origine reste inchangé.</p>
      {item.package.requestKind === 'EXPRESS' && <p>Cette livraison express rejoindra les livraisons normales à la date choisie. Son tarif sera conservé.</p>}
      <RescheduleFields {...{ item, accessToken, targetDate, setTargetDate, pickup, setPickup, alreadyHeld, setAlreadyHeld, holderCourierId, setHolderCourierId }} />
    </>}
    onClose={onClose} onSave={async (value) => {
      if (targetDate < firstTargetDate(item.serviceDate)) throw new Error('Choisissez une date de livraison après la journée d’origine et au plus tôt aujourd’hui.')
      if (alreadyHeld && !holderCourierId) throw new Error('Choisissez le livreur qui possède le colis.')
      if (!alreadyHeld && (!Number.isFinite(pickup.latitude) || !Number.isFinite(pickup.longitude))) throw new Error('Confirmez le nouveau point de retrait sur la carte.')
      await onConfirm(targetDate, alreadyHeld ? undefined : pickup, {
        ...(alreadyHeld ? { heldByCourierId: holderCourierId } : {}),
        packageDetails: {
          recipientName: value.recipientName, faritra: value.faritra,
          destination: { label: value.destination.label!, query: value.destination.destinationQuery, latitude: value.destination.latitude!, longitude: value.destination.longitude! },
          packageContent: value.packageContent?.trim(), deliveryComment: value.deliveryComment?.trim(),
          contact: value.contact, amountToCollectAriary: Number(value.amountToCollectAriary), mobileMoneyPaid: value.mobileMoneyPaid,
          collectDeliveryFeeFromSeller: value.collectDeliveryFeeFromSeller ?? false,
          ...(value.weightKg ? { weightKg: Number(value.weightKg) } : {}), ...packageWindowInput(value),
        },
      })
    }} />
}

function RescheduleDialog({
  item, accessToken, busy, error, onConfirm, onClose,
}: {
  item: PostponedPackage
  accessToken: string
  busy: boolean
  error?: string
  onConfirm: (date: string, pickup: Location | undefined, options: CarryForwardOptions) => void
  onClose: () => void
}) {
  const [targetDate, setTargetDate] = useState('')
  const [pickup, setPickup] = useState<Location>(() => originalPickup(item))
  const [alreadyHeld, setAlreadyHeld] = useState(false)
  const [holderCourierId, setHolderCourierId] = useState(() => suggestedPackageHolder(item).id)
  const minimumDate = firstTargetDate(item.serviceDate)
  const canConfirm = targetDate >= minimumDate
    && (alreadyHeld ? Boolean(holderCourierId) : Number.isFinite(pickup.latitude) && Number.isFinite(pickup.longitude))

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !busy) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!busy && canConfirm) onConfirm(targetDate, alreadyHeld ? undefined : pickup, alreadyHeld ? { heldByCourierId: holderCourierId } : {})
  }

  return (
    <div className="admin-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <form className="admin-carry-dialog" role="dialog" aria-modal="true" aria-labelledby="reschedule-title" onSubmit={submit}>
        <header>
          <div><p className="admin-eyebrow">Nouvelle programmation</p><h2 id="reschedule-title">Reprogrammer {item.package.recipientName}</h2></div>
          <button type="button" aria-label="Fermer" disabled={busy} onClick={onClose}><X aria-hidden="true" /></button>
        </header>
        <div className="admin-carry-dialog__body">
          <p>Choisissez la date et le lieu où récupérer ce colis. Il conservera son tarif et sa priorité d’origine, et comptera dans la capacité de la date choisie.</p>
          {item.package.requestKind === 'EXPRESS' && <p>Cette livraison express rejoindra les livraisons normales à la date choisie. Son tarif sera conservé.</p>}
          <fieldset disabled={busy} className="client-package-dialog__fields"><RescheduleFields {...{ item, accessToken, targetDate, setTargetDate, pickup, setPickup, alreadyHeld, setAlreadyHeld, holderCourierId, setHolderCourierId }} /></fieldset>
          {error && <p className="admin-form-error" role="alert">{error}</p>}
        </div>
        <footer>
          <button className="admin-button admin-button--ghost" type="button" disabled={busy} onClick={onClose}>Annuler</button>
          <button className="admin-button" type="submit" disabled={busy || !canConfirm}><CalendarClock aria-hidden="true" />{busy ? 'Programmation…' : 'Reprogrammer le colis'}</button>
        </footer>
      </form>
    </div>
  )
}

export function AdminPostponedPackagesPanel({ accessToken, onChanged, couriers = [] }: {
  accessToken: string; onChanged: () => void; couriers?: CourierComboboxOption[]
}) {
  const { items, query, setQuery, appliedQuery, setAppliedQuery, loading, error, setError, load, remove } =
    usePackageFollowUp(accessToken, listPostponedPackages)
  const [success, setSuccess] = useState<{ title: string; message: string }>()
  const [returnTarget, setReturnTarget] = useState<PostponedPackage>()
  const [selected, setSelected] = useState<PostponedPackage>()
  const [editingDetails, setEditingDetails] = useState<DeliveryPackage>()
  const [loadingDetailsId, setLoadingDetailsId] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [dialogError, setDialogError] = useState<string>()
  const detailsController = useRef<AbortController | null>(null)

  useEffect(() => () => detailsController.current?.abort(), [])

  async function openCompleteReschedule(item: PostponedPackage) {
    detailsController.current?.abort()
    const controller = new AbortController()
    detailsController.current = controller
    setLoadingDetailsId(item.package.packageId)
    setError(undefined)
    try {
      const request = await getAdminDeliveryRequest(item.package.deliveryRequestId, accessToken, controller.signal)
      if (controller.signal.aborted) return
      const details = request.packages.find((candidate) => candidate.id === item.package.packageId)
      if (!details || request.ownerAccountId !== item.package.ownerAccountId || request.id !== item.package.deliveryRequestId) {
        throw new Error('Ce colis a changé. Actualisez la liste avant de le reprogrammer.')
      }
      setDialogError(undefined)
      setEditingDetails(details)
      setSelected(item)
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    } finally {
      if (!controller.signal.aborted) setLoadingDetailsId(undefined)
    }
  }

  async function reschedule(targetDate: string, pickup: Location | undefined, options: CarryForwardOptions = {}) {
    if (!selected || saving) return
    if (!options.heldByCourierId && (!pickup || !Number.isFinite(pickup.latitude) || !Number.isFinite(pickup.longitude))) return
    setSaving(true)
    setDialogError(undefined)
    try {
      const result = await carryForwardDeliveryPackage(selected.serviceDate, selected.package.packageId, targetDate, pickup ? {
        label: pickup.label,
        destinationQuery: pickup.destinationQuery,
        latitude: pickup.latitude as number,
        longitude: pickup.longitude as number,
      } : undefined, selected.package.version, accessToken, options)
      setSelected(undefined)
      setEditingDetails(undefined)
      setSuccess({ title: 'Colis reprogrammé', message: `${selected.package.recipientName} est reprogrammé pour le ${formatDate(result.requestedDate)}.` })
      remove(selected.package.packageId)
      onChanged()
      await load()
    } catch (saveError) {
      setDialogError(errorMessage(saveError))
      throw saveError
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-panel" aria-labelledby="postponed-title">
      <header className="admin-panel__heading">
        <div><p className="admin-eyebrow">À reprogrammer</p><h2 id="postponed-title">Colis reportés</h2><p>Après clôture du client ou de la journée, choisissez librement quand reprendre chaque colis.</p></div>
        <button className="admin-icon-button" type="button" disabled={loading} aria-label="Actualiser les colis reportés" onClick={() => void load()}><RefreshCw className={loading ? 'admin-spin' : undefined} aria-hidden="true" /></button>
      </header>

      {success && <div className="admin-callout" role="status"><CheckCircle2 aria-hidden="true" /><div><strong>{success.title}</strong><span>{success.message}</span></div></div>}
      {error && <p className="admin-form-error" role="alert">{error}</p>}

      <section className="admin-day-workspace">
        <form className="admin-day-workspace__toolbar admin-postponed-toolbar" onSubmit={(event) => { event.preventDefault(); setAppliedQuery(query.trim()) }}>
          <label><Search aria-hidden="true" /><span className="sr-only">Rechercher un colis reporté</span><input type="search" value={query} maxLength={100} placeholder="Client, destinataire, contact ou lieu" onChange={(event) => setQuery(event.target.value)} /></label>
          <button className="admin-button admin-button--small" type="submit" disabled={loading}><Search aria-hidden="true" />Rechercher</button>
          <strong>{items.length} colis</strong>
        </form>
        <div className="admin-day-package-list" aria-busy={loading}>
          {loading && items.length === 0 ? <div className="admin-empty"><RefreshCw className="admin-spin" aria-hidden="true" /><strong>Chargement des colis reportés…</strong></div> : items.length === 0 ? <div className="admin-empty"><CalendarClock aria-hidden="true" /><strong>{appliedQuery ? 'Aucun colis pour cette recherche' : 'Aucun colis à reprogrammer'}</strong><span>Les colis reportés apparaîtront ici après clôture.</span></div> : items.map((item) => (
            <article className="admin-day-package admin-postponed-package" key={item.package.packageId}>
              <div className="admin-day-package__identity"><span>{item.package.sequenceNumber}</span><div><small><SellerName name={item.package.ownerDisplayName} page={item.package.sellerPageName} />{item.package.requestKind === 'EXPRESS' ? ' · Express' : ''}</small><strong>{item.package.recipientName}</strong><em><ContactLinks value={item.package.contact} /></em></div></div>
              <div>
                <small><CalendarDays aria-hidden="true" />Journée d’origine</small>
                <strong>{formatDate(item.serviceDate)}</strong>
                <em>Retrait initial : {locationLabel(item.package.pickup)}</em>
                {suggestedPackageHolder(item).name && <em>Dernier livreur : {suggestedPackageHolder(item).name}</em>}
              </div>
              <div><small>Destination</small><strong><MapPin aria-hidden="true" />{locationLabel(item.package.destination)}</strong><em>À encaisser : {formatAriary(item.package.amountToCollectAriary)}</em></div>
              <div className="admin-day-package__actions">
                <button className="admin-button admin-button--ghost admin-button--small" type="button"
                  disabled={loading || saving || Boolean(loadingDetailsId)} aria-label={`Passer en retour le colis de ${item.package.recipientName}`}
                  onClick={() => { setReturnTarget(item); setSuccess(undefined) }}><PackageX aria-hidden="true" />Passer en retour</button>
                <button className="admin-button admin-button--ghost admin-button--small" type="button" disabled={Boolean(loadingDetailsId)} aria-label={`Modifier et reprogrammer ${item.package.recipientName}`} onClick={() => void openCompleteReschedule(item)}><Pencil aria-hidden="true" />{loadingDetailsId === item.package.packageId ? 'Chargement…' : 'Modifier et reprogrammer'}</button>
                <button className="admin-button admin-button--small" type="button" disabled={Boolean(loadingDetailsId)} aria-label={`Reprogrammer ${item.package.recipientName}`} onClick={() => { setDialogError(undefined); setEditingDetails(undefined); setSelected(item) }}><CalendarClock aria-hidden="true" />Reprogrammer</button>
              </div>
              {item.package.outcomeNote && <p className="admin-day-package__note">{item.package.outcomeNote}</p>}
            </article>
          ))}
        </div>
      </section>
      {returnTarget && <PackageFollowUpDialog target="RETURN_TO_SENDER" item={returnTarget} couriers={couriers}
        accessToken={accessToken} onClose={() => setReturnTarget(undefined)} onSaved={() => {
          setReturnTarget(undefined)
          setSuccess({ title: 'Passage en retour enregistré', message: `Le colis de ${returnTarget.package.recipientName} est dans Retours.` })
          remove(returnTarget.package.packageId)
          onChanged()
          void load()
        }} />}
      {selected && (editingDetails ? <CompleteRescheduleDialog item={selected} details={editingDetails} accessToken={accessToken}
        onClose={() => { setSelected(undefined); setEditingDetails(undefined) }} onConfirm={reschedule} />
        : <RescheduleDialog item={selected} accessToken={accessToken} busy={saving} error={dialogError} onClose={() => setSelected(undefined)} onConfirm={(date, pickup, options) => void reschedule(date, pickup, options).catch(() => undefined)} />)}
    </section>
  )
}
