import { useEffect, useState } from 'react'
import { ArrowRight, Bike, CalendarDays, CheckCheck, MapPin, PackageOpen, RefreshCw, Search, UserRound } from 'lucide-react'
import {
  cancelAdminDeliveryPackage, getCollections, rescheduleAdminDeliveryPackage, saveCollection, toggleCollections,
  type CollectionAction, type CollectionBoard, type CollectionParcel,
} from '../../api/admin'
import { Button } from '../Button'
import { ConfirmDialog } from '../ConfirmDialog'
import { SellerName } from '../SellerFacebook'
import { ContactLinks } from '../ParcelContacts'
import { CourierCombobox, type CourierComboboxOption } from './CourierCombobox'
import { antananarivoToday, errorMessage, formatDate, formatDateTime, formatTime } from './adminHelpers'
import './AdminCollectionsPanel.css'

interface Props {
  accessToken: string
  date: string
  couriers: CourierComboboxOption[]
  onDateChange: (date: string) => void
  onDispatch: () => void
  onChanged: () => void
}

type Decision = { action: CollectionAction | 'PERIOD' | 'CANCEL' | 'RESCHEDULE'; parcels: CollectionParcel[] }

function groupBy(parcels: CollectionParcel[], key: (p: CollectionParcel) => string) {
  const groups = new Map<string, CollectionParcel[]>()
  for (const parcel of parcels) {
    const id = key(parcel)
    const group = groups.get(id)
    if (group) group.push(parcel)
    else groups.set(id, [parcel])
  }
  return Array.from(groups.values())
}

export function AdminCollectionsPanel(props: Props) {
  const { date, accessToken } = props
  const [revision, setRevision] = useState(0)
  const [data, setData] = useState<CollectionBoard>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    getCollections(date, accessToken, controller.signal).then(board => {
      if (!controller.signal.aborted) setData(board)
    }).catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)) })
    return () => controller.abort()
  }, [date, accessToken, revision])

  function reload(message = '') {
    setNotice(message)
    setError('')
    setData(undefined)
    setRevision(n => n + 1)
  }

  return <section className="admin-panel collections" aria-labelledby="collections-title">
    <header className="admin-panel__heading">
      <div><p className="admin-eyebrow">Livraisons normales</p><h2 id="collections-title">Récupérations</h2></div>
      <div className="admin-toolbar">
        <CalendarDays aria-hidden="true" />
        <input type="date" aria-label="Jour de récupération" disabled={busy} value={date} onChange={e => {
          if (e.target.value) { setData(undefined); setError(''); setNotice(''); props.onDateChange(e.target.value) }
        }} />
        <button className="admin-icon-button" type="button" aria-label="Actualiser les récupérations"
          disabled={busy} onClick={() => reload()}><RefreshCw /></button>
      </div>
    </header>
    {error && <p role="alert" className="admin-form-error">{error}</p>}
    {notice && <p role="status" className="collections__notice">{notice}</p>}
    {data?.date === date
      ? <Board {...props} board={data} busy={busy} setBusy={setBusy} onSuccess={message => {
        reload(message)
        props.onChanged()
      }} />
      : !error && <p role="status">Chargement des récupérations…</p>}
  </section>
}

function Board({ board, accessToken, date, couriers, onDispatch, busy, setBusy, onSuccess }: Props & {
  board: CollectionBoard; busy: boolean; setBusy: (value: boolean) => void; onSuccess: (message: string) => void
}) {
  const { period, locked, parcels } = board
  const pending = parcels.filter(p => !p.holderId)
  const held = parcels.filter(p => p.holderId)
  const [inventory, setInventory] = useState(pending.length === 0 && held.length > 0)
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [decision, setDecision] = useState<Decision>()
  const [courier, setCourier] = useState('')
  const [time, setTime] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const today = antananarivoToday()
  const canChange = !locked && date <= today
  const canCollect = canChange && !period.closed
  const remainingLabel = period.closed ? 'Non récupérés' : 'À récupérer'
  const chosen = pending.filter(p => selected.includes(p.id))
  const search = query.trim().toLocaleLowerCase('fr')
  const visible = (inventory ? held : pending).filter(p => [p.seller, p.recipient, p.pickup,
    p.destination, p.content, p.holder, p.pickupContact].join(' ').toLocaleLowerCase('fr').includes(search))
  const groups = groupBy(visible, p => inventory ? p.holderId! : p.requestId)
  function check(items: CollectionParcel[], checked: boolean) {
    const ids = new Set(items.filter(p => p.editable).map(p => p.id))
    setSelected(current => checked ? [...new Set([...current, ...ids])] : current.filter(id => !ids.has(id)))
  }

  function ask(action: Decision['action'], items: CollectionParcel[] = []) {
    setCourier(action === 'CORRECT' && couriers.some(c => c.active && c.id === items[0].holderId)
      ? items[0].holderId! : '')
    setTime('')
    setTarget('')
    setError('')
    setDecision({ action, parcels: items })
  }
  const action = decision?.action
  const parcel = decision?.parcels[0]
  const withCourier = action === 'COLLECT' || action === 'CORRECT'
  const labels = {
    COLLECT: 'Valider la récupération', CORRECT: 'Corriger la récupération', UNDO: 'Annuler la récupération',
    PERIOD: period.closed ? 'Rouvrir les récupérations' : 'Terminer les récupérations',
    CANCEL: 'Annuler le colis', RESCHEDULE: 'Reprogrammer le colis',
  }
  async function submit() {
    if (!decision || busy) return
    setBusy(true)
    setError('')
    try {
      const item = decision.parcels[0]
      switch (decision.action) {
        case 'PERIOD': await toggleCollections(board, accessToken); break
        case 'RESCHEDULE': await rescheduleAdminDeliveryPackage(item.id, item.version, target, accessToken); break
        case 'CANCEL': await cancelAdminDeliveryPackage(item.id, item.version, accessToken); break
        default: await saveCollection(date, decision.action, decision.parcels, courier, time, accessToken)
      }
      onSuccess(decision.action === 'COLLECT' ? `Récupération enregistrée · ${decision.parcels.length} colis` : 'Modification enregistrée.')
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="admin-selection-bar admin-selection-bar--automatic collections__summary">
      <div>
        <strong>{held.length} / {parcels.length} colis pris en charge</strong>
        <small>{locked ? 'Journée verrouillée par le dispatch ou la clôture' : period.closed ? 'Récupérations terminées' : date > today ? 'Journée à venir' : 'Récupérations ouvertes'}
          {period.changedAt && !locked && ` · ${period.changedBy} · ${formatDateTime(period.changedAt)}`}</small>
      </div>
      <div className="collections__actions">
        {canChange && <Button tone="admin" variant="secondary" size="small" onClick={() => ask('PERIOD')}>{labels.PERIOD}</Button>}
        {period.closed && !pending.length && held.length > 0 && !locked &&
          <Button tone="admin" size="small" onClick={onDispatch}>Passer au dispatch <ArrowRight /></Button>}
      </div>
    </div>
    {period.closed && !!pending.length && !locked && <p className="collections__notice">
      Reprogrammez ou annulez les colis non récupérés avant le dispatch. Pour enregistrer un retrait oublié, rouvrez les récupérations.
    </p>}
    <div className="admin-queue-filters collections__filters">
      <div className="admin-queue-filters__scope">
        <span><PackageOpen aria-hidden="true" />Vue des récupérations</span>
      <div className="admin-segmented" role="group" aria-label="Vue des récupérations">
        {[false, true].map(view => <button type="button" key={String(view)} aria-pressed={inventory === view}
          className={inventory === view ? 'is-active' : ''} onClick={() => { setInventory(view); setSelected([]); setQuery('') }}>
          {view ? `Par livreur · ${held.length}` : `${remainingLabel} · ${pending.length}`}
        </button>)}
      </div>
      </div>
      <label className="admin-queue-filters__search">
        <span><Search aria-hidden="true" />Rechercher</span>
        <input type="search" aria-label="Filtrer les récupérations" value={query}
        placeholder="Vendeur, lieu, destinataire…" onChange={e => { setQuery(e.target.value); setSelected([]) }} />
      </label>
    </div>
    {canCollect && !inventory && !!visible.length && <div className="admin-selection-bar collections__selection">
      <span><strong>{chosen.length}</strong> colis sélectionné{chosen.length === 1 ? '' : 's'}</span>
      <Button tone="admin" size="small" disabled={!chosen.length || chosen.length > 500}
        onClick={() => ask('COLLECT', chosen)}><CheckCheck />Valider la récupération</Button>
      {chosen.length > 500 && <span>Maximum 500 colis par validation.</span>}
    </div>}
    {!visible.length && <div className="admin-empty"><PackageOpen /><strong>{search ? 'Aucun résultat' :
      inventory ? 'Aucun colis pris en charge' : 'Aucun colis à récupérer'}</strong></div>}
    <div className="admin-request-list">
    {groups.map(group => {
      const first = group[0]
      const available = group.filter(p => p.editable)
      return <article className="admin-request-card collections__group" key={inventory ? first.holderId : first.requestId}>
        <header>
          <div className="admin-request-card__identity">
            <span aria-hidden="true">{inventory ? <Bike /> : <UserRound />}</span>
            <div>
              <small>{inventory ? 'Livreur' : 'Compte client'}</small>
              <strong>{inventory ? first.holder : <SellerName name={first.seller} page={first.sellerPageName} />}</strong>
            </div>
          </div>
          <div className="admin-request-card__meta">
            <strong>{group.length} colis</strong>
            {canCollect && !inventory && available.length > 0 && <label>
              <input type="checkbox" checked={available.every(p => selected.includes(p.id))}
                onChange={e => check(available, e.target.checked)} />{search ? 'Sélectionner les résultats' : 'Tout sélectionner'}
            </label>}
          </div>
        </header>
        {!inventory && <div className="admin-pickup-summary">
          <MapPin aria-hidden="true" />
          <div>
            <small>Point de retrait{first.pickupTime && ' · ' + first.pickupTime.slice(0, 5)}</small>
            <strong>{first.pickup}</strong>
            {first.pickupNote && <small>{first.pickupNote}</small>}
          </div>
          {first.pickupContact && <small><ContactLinks stacked value={first.pickupContact} /></small>}
        </div>}
        {group.map(p => <div className="collections__line" key={p.id}>
          <label>
            {!inventory && canCollect && p.editable && <input type="checkbox" aria-label={`Sélectionner ${p.recipient} · ${p.destination}`}
              checked={selected.includes(p.id)} onChange={e => check([p], e.target.checked)} />}
            <span><strong>{p.recipient}</strong> · {p.destination}
              {p.content && <small>{p.content}</small>}
              {inventory && <small><SellerName name={p.seller} page={p.sellerPageName} /> · {p.pickup} · {p.collectedAt ? formatDateTime(p.collectedAt) : 'Déjà en possession'}</small>}
            </span>
          </label>
          {p.editable && <div className="collections__actions">
            {inventory && canCollect && p.collectedAt &&
              new Date(new Date(p.collectedAt).getTime() + 3 * 3600000).toISOString().startsWith(date) && <>
              <Button tone="admin" variant="secondary" size="small" onClick={() => ask('CORRECT', [p])}>Corriger</Button>
              <Button tone="admin" variant="ghost" size="small" onClick={() => ask('UNDO', [p])}>Annuler la récupération</Button>
            </>}
            {!inventory && period.closed && !locked && <>
              <Button tone="admin" variant="secondary" size="small" onClick={() => ask('RESCHEDULE', [p])}>Reprogrammer</Button>
              <Button tone="admin" variant="ghost" size="small" onClick={() => ask('CANCEL', [p])}>Annuler le colis</Button>
            </>}
          </div>}
        </div>)}
      </article>
    })}
    </div>

    {decision && action && <ConfirmDialog title={labels[action]} busy={busy} confirmLabel={labels[action]}
      danger={action === 'CANCEL' || action === 'UNDO'}
      confirmDisabled={(withCourier && (!courier || (action === 'COLLECT' && date < today && !time)))
        || (action === 'RESCHEDULE' && (!target || target === date || target < today))}
      onClose={() => setDecision(undefined)} onConfirm={() => void submit()}>
      <div className="admin-follow-up collections__dialog">
        <p>{formatDate(date)} · {parcel ? decision.parcels.length === 1 ? `${parcel.recipient} · ${parcel.destination}` :
          `${decision.parcels.length} colis` : `${held.length} pris en charge · ${pending.length} non récupérés`}</p>
        {action === 'PERIOD' && <p>{period.closed
          ? 'Les demandes normales seront de nouveau acceptées pour cette journée.'
          : 'Les nouvelles demandes normales seront bloquées. Les colis non récupérés resteront à traiter.'}</p>}
        {action === 'UNDO' && <p>Ce colis reviendra dans la liste des retraits à effectuer.</p>}
        {action === 'CANCEL' && <p>Ce colis ne figurera pas au compte rendu.</p>}
        {action === 'RESCHEDULE' && <label>Nouvelle date
          <input type="date" min={today} value={target} onChange={e => setTarget(e.target.value)} /></label>}
        {withCourier && <>
          <div><p>Livreur</p><CourierCombobox couriers={couriers.filter(c => c.active)} ariaLabel="Livreur de récupération"
            value={courier} onChange={setCourier} /></div>
          <label>Heure de récupération
            <input type="time" value={time} onChange={e => setTime(e.target.value)} />
          </label>
          <small>{action === 'CORRECT' && parcel?.collectedAt
            ? `Sans modification, l’heure reste ${formatTime(parcel.collectedAt)}.`
            : date === today ? 'Par défaut, l’heure actuelle à Antananarivo.' : 'Précisez l’heure du retrait à Antananarivo.'}</small>
        </>}
        {error && <p className="admin-form-error" role="alert">{error}</p>}
      </div>
    </ConfirmDialog>}
  </>
}
