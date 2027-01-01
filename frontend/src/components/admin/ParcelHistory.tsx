import { ContactLinks } from '../ParcelContacts'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, Package, PackageSearch, Search, Zap } from 'lucide-react'
import { parcelHistory, type ParcelHistoryFilters } from '../../api/admin'
import type { CashListFilters } from '../../api/cashLedger'
import { Button } from '../Button'
import { formatAriary, formatDate } from './adminHelpers'
import { FinanceListPagination, useFinanceList } from './FinanceListControls'
import './ParcelHistory.css'

const labels: Record<string, string> = {
  PENDING: 'En attente', DISPATCHED: 'Dispatché', UNASSIGNED: 'Non affecté',
  DELIVERED: 'Livré', POSTPONED: 'Reporté', RESCHEDULED: 'Reprogrammé',
  RETURN_TO_SENDER: 'À retourner', RETURNED: 'Rendu au vendeur', CANCELLED: 'Annulé', OMITTED: 'Omis du rapport',
}
const initialFilters: ParcelHistoryFilters = { pickup: '', courier: '', statuses: [] }
const empty = { q: '', from: '', to: '', ...initialFilters }
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Indian/Antananarivo' })

export function ParcelHistory({ accessToken }: { accessToken: string }) {
  const [draft, setDraft] = useState(empty)
  const [applied, setApplied] = useState(initialFilters)
  const [statesOpen, setStatesOpen] = useState(false)
  const statesRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const statesId = useId()
  useEffect(() => {
    if (!statesOpen) return
    function dismiss(event: PointerEvent) {
      if (!statesRef.current?.contains(event.target as Node)) setStatesOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [statesOpen])
  const load = useCallback((filters: CashListFilters, signal: AbortSignal) =>
    parcelHistory(accessToken, filters, applied, signal), [accessToken, applied])
  const list = useFinanceList(load)
  function apply({ pickup, courier, statuses, ...filters }: typeof empty) {
    setStatesOpen(false)
    setApplied({ pickup, courier, statuses })
    list.change(filters)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    apply(draft)
  }
  return <section className="admin-panel parcel-history" aria-labelledby="parcel-history-title">
    <header className="admin-panel__heading"><div>
      <p className="admin-eyebrow">Livraisons normales et expresses</p>
      <h2 id="parcel-history-title">Historique des colis</h2>
      <p>{list.filters.from || list.filters.to ? 'Période sélectionnée' : 'Toutes les dates'} · {list.data?.totalElements ?? 0} colis</p>
    </div></header>
    <form onSubmit={submit} className="parcel-history__filters">
      <label className="client-field"><span>Rechercher un colis</span>
        <input type="search" placeholder="Nom, numéro, destination, référence…" value={draft.q} maxLength={200} onChange={e => setDraft({ ...draft, q: e.target.value })} /></label>
      <label className="client-field"><span>Lieu de retrait</span>
        <input type="search" placeholder="Libellé ou adresse" value={draft.pickup} maxLength={200} onChange={e => setDraft({ ...draft, pickup: e.target.value })} /></label>
      <label className="client-field"><span>Du</span><input type="date" value={draft.from} max={draft.to || undefined} onChange={e => setDraft({ ...draft, from: e.target.value })} /></label>
      <label className="client-field"><span>Au</span><input type="date" value={draft.to} min={draft.from || undefined} onChange={e => setDraft({ ...draft, to: e.target.value })} /></label>
      <label className="client-field"><span>Livreur</span>
        <input type="search" placeholder="Nom du livreur" maxLength={200} value={draft.courier} onChange={e => setDraft({ ...draft, courier: e.target.value })} /></label>
      <div className="parcel-history__actions">
        <div className="parcel-history__state-filter" ref={statesRef}
          onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setStatesOpen(false)
          }}
          onKeyDown={event => {
            if (statesOpen && event.key === 'Escape') {
              setStatesOpen(false)
              toggleRef.current?.focus()
            }
          }}>
          <Button tone="admin" variant="secondary" size="small" ref={toggleRef}
            aria-expanded={statesOpen} aria-controls={statesId} onClick={() => setStatesOpen(!statesOpen)}>
            États · {draft.statuses.length || 'Tous'} <ChevronDown aria-hidden="true" />
          </Button>
          <fieldset id={statesId} className="parcel-history__states" hidden={!statesOpen}>
            <legend className="sr-only">États des colis</legend>
            {Object.entries(labels).map(([status, label]) => <label key={status}>
              <input type="checkbox" checked={draft.statuses.includes(status)}
                onChange={e => setDraft({ ...draft, statuses: e.target.checked
                  ? [...draft.statuses, status] : draft.statuses.filter(value => value !== status) })} />
              {label}
            </label>)}
          </fieldset>
        </div>
        <Button tone="admin" variant="secondary" size="small" type="button" onClick={() => { setDraft(empty); apply(empty) }}>Réinitialiser</Button>
        <Button tone="admin" size="small" type="submit"><Search aria-hidden="true" />Rechercher</Button>
      </div>
    </form>
    {list.error && <p role="alert" className="admin-form-error">{list.error}</p>}
    {list.loading ? <p role="status">Recherche en cours…</p> : !list.error && !list.items.length
      ? <div className="admin-empty"><PackageSearch aria-hidden="true" /><strong>Aucun colis trouvé</strong></div>
      : list.items.map(p => <details key={p.id} className="parcel-history__row">
        <summary>
          <span>
            <span className={`admin-chip is-${p.kind.toLowerCase()}`}>
              {p.kind === 'EXPRESS' ? <><Zap aria-hidden="true" />Express</> : <><Package aria-hidden="true" />Normale</>}
            </span>
            <strong>{formatDate(p.serviceDate)}</strong>
          </span>
          <span><small>Retrait · {p.seller}</small><strong>{p.pickup}</strong>{p.pickupTime?.slice(0, 5)} <ContactLinks value={p.pickupContact} /></span>
          <span><small>Livraison · {p.recipient}</small><strong>{p.destination}</strong><ContactLinks value={p.contact} /></span>
          <span>
            <span className={`admin-outcome-chip is-${p.status.toLowerCase()}`}>{labels[p.status] ?? p.status}</span>
            {p.courier}
          </span>
        </summary>
        <div>
          <span><small>Création</small>{dateTime.format(new Date(p.createdAt))}<small>Référence</small>{p.id}</span>
          <span><small>Récupération</small>{p.pickupAddress || p.pickup}{p.pickupNote && <strong>{p.pickupNote}</strong>}</span>
          <span><small>Destination</small>{p.destinationAddress || p.destination}{p.packageContent && <strong>Contenu : {p.packageContent}</strong>}{p.comment && <strong>{p.comment}</strong>}</span>
          <span><small>Montant prévu</small>{formatAriary(p.amount)}</span>
        </div>
      </details>)}
    {list.data && !list.error && <FinanceListPagination label="Pagination des colis" data={list.data} filters={list.filters} onChange={list.change} disabled={list.loading} />}
  </section>
}
