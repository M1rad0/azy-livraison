import { useCallback, useState, type FormEvent } from 'react'
import { PackageSearch, Search } from 'lucide-react'
import { parcelHistory } from '../../api/admin'
import type { CashListFilters } from '../../api/cashLedger'
import { Button } from '../Button'
import { formatAriary, formatDate } from './adminHelpers'
import { FinanceListPagination, useFinanceList } from './FinanceListControls'
import './ParcelHistory.css'

const labels: Record<string, string> = {
  DELIVERED: 'Livré', CANCELLED: 'Annulé', POSTPONED: 'Reporté', RETURN_TO_SENDER: 'À retourner',
  OMITTED: 'Omis du rapport', RETURNED: 'Rendu au vendeur', RESCHEDULED: 'Reprogrammé',
  PENDING: 'En attente', DISPATCHED: 'Dispatché', UNASSIGNED: 'Non affecté',
}
const empty = { q: '', pickup: '', from: '', to: '' }
const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Indian/Antananarivo' })

export function ParcelHistory({ accessToken }: { accessToken: string }) {
  const [draft, setDraft] = useState(empty)
  const [pickup, setPickup] = useState('')
  const load = useCallback((filters: CashListFilters, signal: AbortSignal) =>
    parcelHistory(accessToken, filters, pickup, signal), [accessToken, pickup])
  const list = useFinanceList(load)
  function apply({ pickup, ...filters }: typeof empty) {
    setPickup(pickup)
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
      <Button tone="admin" variant="secondary" size="small" type="button" onClick={() => { setDraft(empty); apply(empty) }}>Réinitialiser</Button>
      <Button tone="admin" size="small" type="submit"><Search aria-hidden="true" />Rechercher</Button>
    </form>
    {list.error && <p role="alert" className="admin-form-error">{list.error}</p>}
    {list.loading ? <p role="status">Recherche en cours…</p> : !list.error && !list.items.length
      ? <div className="admin-empty"><PackageSearch aria-hidden="true" /><strong>Aucun colis trouvé</strong></div>
      : list.items.map(p => <details key={p.id} className="parcel-history__row">
        <summary>
          <span><small>{p.kind === 'EXPRESS' ? 'Express' : 'Normale'}</small><strong>{formatDate(p.serviceDate)}</strong></span>
          <span><small>Retrait · {p.seller}</small><strong>{p.pickup}</strong>{p.pickupTime?.slice(0, 5)} {p.pickupContact}</span>
          <span><small>Livraison · {p.recipient}</small><strong>{p.destination}</strong>{p.contact}</span>
          <span><strong>{labels[p.status] ?? p.status}</strong>{p.courier}</span>
        </summary>
        <div>
          <span><small>Création</small>{dateTime.format(new Date(p.createdAt))}<small>Référence</small>{p.id}</span>
          <span><small>Récupération</small>{p.pickupAddress || p.pickup}{p.pickupNote && <strong>{p.pickupNote}</strong>}</span>
          <span><small>Destination</small>{p.destinationAddress || p.destination}{p.comment && <strong>{p.comment}</strong>}</span>
          <span><small>Montant prévu</small>{formatAriary(p.amount)}</span>
        </div>
      </details>)}
    {list.data && !list.error && <FinanceListPagination label="Pagination des colis" data={list.data} filters={list.filters} onChange={list.change} disabled={list.loading} />}
  </section>
}
