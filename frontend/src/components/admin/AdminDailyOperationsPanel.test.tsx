import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientClosureOverview, Courier, DailyOperation, DailyOperationPackage, DeliveryRequest } from '../../api/admin'
import { AdminDailyOperationsPanel } from './AdminDailyOperationsPanel'

vi.mock('../LocationPicker', () => ({ LocationPicker: () => <span>Position confirmée sur la carte</span> }))

function jsonResponse(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload }
}

const packageFixture: DailyOperationPackage = {
  packageId: 'package-1',
  deliveryRequestId: 'request-1',
  ownerAccountId: 'account-1',
  ownerDisplayName: 'Boutique Soa',
  ownerPhone: '034 00 000 00',
  requestedDate: '2026-08-24',
  pickup: { label: 'Boutique', query: 'Analakely', latitude: -18.91, longitude: 47.52 },
  sequenceNumber: 1,
  recipientName: 'Rakoto',
  faritra: false,
  destination: { label: 'Ampasampito', latitude: -18.89, longitude: 47.54 },
  contact: '032 00 000 00',
  amountToCollectAriary: 25_000,
  mobileMoneyPaid: true,
  pricingZoneName: 'Centre-ville',
  deliveryFeeAriary: 3_000,
  technicalStatus: 'DISPATCHED',
  distributorCourierId: 'courier-1',
  distributorCourierName: 'Hery',
  finalOutcome: null,
  actualCollectedAriary: null,
  finalState: false,
  recoveredAriary: 0,
  chargedDeliveryFeeAriary: 0,
  amountToRemitAriary: 0,
  version: 2,
}

const couriers: Courier[] = [
  {
    id: 'courier-1', name: 'Hery', contact: '034 00 000 01', active: true,
    vehicleType: 'MOTO', effectiveMaxWeightKg: 30, effectiveAverageSpeedKmh: 25,
    effectiveCommissionNumerator: 1, effectiveCommissionDenominator: 3,
    effectiveFuelReimbursementEnabled: true, effectiveFuelEfficiencyKmPerLiter: 40,
    effectiveFuelPricePerLiterAriary: 5_000,
    defaultDepartureTime: '06:00:00', departureLocation: { label: 'Analakely', latitude: -18.91, longitude: 47.52 },
    version: 1, createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
  },
  {
    id: 'courier-2', name: 'Tiana', contact: '034 00 000 02', active: false,
    vehicleType: 'BICYCLE', effectiveMaxWeightKg: 10, effectiveAverageSpeedKmh: 12,
    effectiveCommissionNumerator: 1, effectiveCommissionDenominator: 3,
    effectiveFuelReimbursementEnabled: false, effectiveFuelEfficiencyKmPerLiter: null,
    effectiveFuelPricePerLiterAriary: 5_000,
    defaultDepartureTime: '06:30:00', departureLocation: { label: 'Alasora', latitude: -18.96, longitude: 47.57 },
    version: 2, createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-20T00:00:00Z',
  },
]

function dayFixture(deliveryPackage: DailyOperationPackage = packageFixture): DailyOperation {
  const finalized = deliveryPackage.finalState ? 1 : 0
  return {
    serviceDate: '2026-08-24',
    status: 'DISPATCHED',
    admissionsClosed: true,
    dispatchPlanId: 'plan-1',
    closureRevision: 0,
    version: 3,
    counts: {
      total: 1,
      finalized,
      awaitingOutcome: 1 - finalized,
      delivered: deliveryPackage.finalOutcome === 'DELIVERED' ? 1 : 0,
      cancelled: deliveryPackage.finalOutcome === 'CANCELLED' ? 1 : 0,
      omitted: deliveryPackage.finalOutcome === 'OMITTED' ? 1 : 0,
      postponed: deliveryPackage.finalOutcome === 'POSTPONED' ? 1 : 0,
      returnToSender: deliveryPackage.finalOutcome === 'RETURN_TO_SENDER' ? 1 : 0,
      returnsCompleted: deliveryPackage.returnCompletedAt ? 1 : 0,
    },
    totals: {
      recoveredAriary: deliveryPackage.recoveredAriary,
      deliveryFeesAriary: deliveryPackage.chargedDeliveryFeeAriary,
      amountToRemitAriary: deliveryPackage.amountToRemitAriary,
    },
    clients: [{
      accountId: 'account-1', displayName: 'Boutique Soa', phone: '034 00 000 00',
      packageCount: 1, finalizedCount: finalized,
      totals: { recoveredAriary: 0, deliveryFeesAriary: 0, amountToRemitAriary: 0 },
    }],
    packages: [deliveryPackage],
  }
}

function expressOnlyDayFixture(deliveryPackage: DailyOperationPackage): DailyOperation {
  return {
    ...dayFixture(deliveryPackage),
    status: 'OPEN',
    admissionsClosed: false,
    dispatchPlanId: null,
  }
}

function closureFixture(day: DailyOperation, closed = day.status === 'CLOSED'): ClientClosureOverview {
  const ready = day.counts.awaitingOutcome === 0
  return {
    serviceDate: day.serviceDate,
    dayStatus: day.status,
    dayVersion: day.version,
    currentClosureRevision: day.closureRevision,
    clientCount: day.clients.length,
    closedClientCount: closed ? day.clients.length : 0,
    allClientsClosed: closed && day.clients.length > 0,
    clients: day.clients.map((client) => ({
      clientAccountId: client.accountId,
      clientDisplayName: client.displayName,
      clientPhone: client.phone,
      readyToClose: !closed && ready,
      blockers: !closed && !ready ? ['Un colis reste à finaliser.'] : [],
      packageCount: client.packageCount,
      recoveredAriary: client.totals.recoveredAriary,
      deliveryFeesAriary: client.totals.deliveryFeesAriary,
      amountToRemitAriary: client.totals.amountToRemitAriary,
      closed,
      closureRevision: closed ? Math.max(day.closureRevision, 1) : null,
      reportId: closed ? 'report-1' : null,
      closedAt: closed ? '2026-08-24T18:00:00Z' : null,
      closedByAccountId: closed ? 'admin-1' : null,
      courierCompensationFinalized: false,
      version: closed ? 0 : null,
    })),
  }
}

function dayFetch(day: DailyOperation) {
  return vi.fn().mockImplementation((input: string | URL | Request) => {
    const url = String(input)
    return Promise.resolve(jsonResponse(url.endsWith('/client-closures') ? closureFixture(day) : day))
  })
}

describe('AdminDailyOperationsPanel', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each(['NORMAL', 'EXPRESS'] as const)('renseigne Omis du rapport pour un colis %s sans conserver son encaissement ni son livreur réel', async (requestKind) => {
    const delivered: DailyOperationPackage = { ...packageFixture, requestKind, finalOutcome: 'DELIVERED', finalState: true,
      actualCollectedAriary: 25_000, actualCourierId: 'courier-1', actualCourierName: 'Hery', recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000, amountToRemitAriary: 22_000 }
    let operation = requestKind === 'EXPRESS' ? expressOnlyDayFixture(delivered) : dayFixture(delivered)
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/outcome')) {
        const omitted = { ...delivered, finalOutcome: 'OMITTED' as const, actualCollectedAriary: null,
          actualCourierId: null, actualCourierName: null, recoveredAriary: 0, chargedDeliveryFeeAriary: 0,
          amountToRemitAriary: 0, outcomeNote: 'Doublon à ne pas transmettre', version: 3 }
        operation = requestKind === 'EXPRESS' ? expressOnlyDayFixture(omitted) : dayFixture(omitted)
        return Promise.resolve(jsonResponse(operation))
      }
      return Promise.resolve(jsonResponse(url.endsWith('/client-closures') ? closureFixture(operation) : operation))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    fireEvent.click(screen.getByRole('radio', { name: /^Omis du rapport/ }))
    expect(screen.queryByLabelText('Livreur réellement intervenu')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Montant réellement récupéré/)).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Note facultative'), { target: { value: 'Doublon à ne pas transmettre' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer cet état' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-08-24/packages/package-1/outcome', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ outcome: 'OMITTED', actualCollectedAriary: null, actualCourierId: null,
        note: 'Doublon à ne pas transmettre', version: 2 }),
    }))
    expect(screen.getByText('Omis du rapport', { selector: '.admin-outcome-chip' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Tarif' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox', { name: /état/i }), { target: { value: 'OMITTED' } })
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox', { name: /état/i }), { target: { value: 'CANCELLED' } })
    expect(screen.queryByText('Rakoto')).not.toBeInTheDocument()
  })

  it.each(['CANCELLED', 'DELIVERED'] as const)('peut remplacer Omis du rapport par %s avant clôture', async (outcome) => {
    const omitted: DailyOperationPackage = { ...packageFixture, finalOutcome: 'OMITTED', finalState: true }
    const operation = dayFixture(omitted)
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => Promise.resolve(jsonResponse(
      String(input).endsWith('/client-closures') ? closureFixture(operation) : operation,
    )))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    expect(screen.getByRole('radio', { name: /^Omis du rapport/ })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: outcome === 'CANCELLED' ? /^Annulé/ : /^Livré/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer cet état' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-08-24/packages/package-1/outcome', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ outcome, actualCollectedAriary: outcome === 'DELIVERED' ? 25_000 : null,
        actualCourierId: outcome === 'DELIVERED' ? 'courier-1' : null, note: null, version: 2 }),
    })))
  })

  it.each([
    { query: '  pOrTaIl Bl  ', description: 'le libellé personnalisé même avec une adresse enregistrée' },
    { query: 'aNaLaMaNgA', description: 'la partie masquée de l’adresse complète' },
    { query: 'hIsToRiQuE', description: 'l’adresse alternative destinationQuery même avec query renseigné' },
  ])('recherche dans $description et rétablit les colis quand la recherche est effacée', async ({ query }) => {
    const first: DailyOperationPackage = {
      ...packageFixture,
      destination: {
        label: 'Portail bleu', query: 'Analakely, Antananarivo, Analamanga, Madagascar',
        destinationQuery: 'Ambohimanarina, Antananarivo, secteur historique', latitude: -18.91, longitude: 47.52,
      },
    }
    const second: DailyOperationPackage = {
      ...packageFixture, packageId: 'package-2', sequenceNumber: 2, recipientName: 'Rabe',
      destination: { label: 'Entrée rouge', query: 'Alasora, Avaradrano', latitude: -18.96, longitude: 47.57 },
    }
    const day: DailyOperation = {
      ...dayFixture(first), packages: [first, second],
      counts: { ...dayFixture(first).counts, total: 2, awaitingOutcome: 2 },
      clients: [{ ...dayFixture(first).clients[0], packageCount: 2 }],
    }
    vi.stubGlobal('fetch', dayFetch(day))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    await screen.findByText('Rakoto')
    expect(screen.getByText('Rabe')).toBeInTheDocument()
    const search = screen.getByRole('searchbox', { name: 'Rechercher dans le compte rendu' })
    fireEvent.change(search, { target: { value: query } })
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    expect(screen.queryByText('Rabe')).not.toBeInTheDocument()
    expect(screen.getByText('1 résultat')).toBeInTheDocument()
    expect(screen.queryByText(/Analamanga|historique/)).not.toBeInTheDocument()

    fireEvent.change(search, { target: { value: '' } })
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    expect(screen.getByText('Rabe')).toBeInTheDocument()
    expect(screen.getByText('2 résultats')).toBeInTheDocument()
  })

  it('combine la recherche par libellé avec le filtre d’état', async () => {
    const awaiting: DailyOperationPackage = {
      ...packageFixture,
      destination: { label: 'Portail bleu', query: 'Analakely, Antananarivo', latitude: -18.91, longitude: 47.52 },
    }
    const delivered: DailyOperationPackage = {
      ...packageFixture, packageId: 'package-2', sequenceNumber: 2, recipientName: 'Rabe',
      destination: { label: 'Portail vert', query: 'Alasora, Avaradrano', latitude: -18.96, longitude: 47.57 },
      finalOutcome: 'DELIVERED', finalState: true, actualCourierId: 'courier-1', actualCourierName: 'Hery',
    }
    const day: DailyOperation = {
      ...dayFixture(awaiting), packages: [awaiting, delivered],
      counts: { ...dayFixture(awaiting).counts, total: 2, finalized: 1, awaitingOutcome: 1, delivered: 1 },
      clients: [{ ...dayFixture(awaiting).clients[0], packageCount: 2, finalizedCount: 1 }],
    }
    vi.stubGlobal('fetch', dayFetch(day))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    await screen.findByText('Rakoto')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Rechercher dans le compte rendu' }), { target: { value: 'portail' } })
    const status = screen.getByRole('combobox', { name: 'Filtrer par état' })
    fireEvent.change(status, { target: { value: 'AWAITING' } })
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    expect(screen.queryByText('Rabe')).not.toBeInTheDocument()
    fireEvent.change(status, { target: { value: 'DELIVERED' } })
    expect(screen.queryByText('Rakoto')).not.toBeInTheDocument()
    expect(screen.getByText('Rabe')).toBeInTheDocument()
  })

  it('affiche le libellé et seulement deux éléments de position dans le compte rendu', async () => {
    vi.stubGlobal('fetch', dayFetch(dayFixture({ ...packageFixture,
      destination: { label: 'Portail bleu', query: 'Analakely, Antananarivo, Analamanga, Madagascar', latitude: -18.91, longitude: 47.52 },
      deliveryComment: 'Appeler devant le portail',
    })))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    expect(await screen.findByText('Portail bleu')).toBeInTheDocument()
    expect(screen.getByText('Analakely, Antananarivo')).toBeInTheDocument()
    expect(screen.queryByText(/Analamanga|Madagascar/)).not.toBeInTheDocument()
    expect(screen.getByText('Commentaire : Appeler devant le portail')).toBeInTheDocument()
  })

  it('modifie les consignes de récupération avec la version de la demande et actualise le compte rendu', async () => {
    let operationDay = dayFixture({ ...packageFixture, pickupTime: '08:00:00', pickupContact: '0381415216', pickupNote: 'Ancienne consigne' })
    const request: DeliveryRequest = {
      id: 'request-1', ownerAccountId: 'account-1', ownerDisplayName: 'Boutique Soa', ownerPhone: '0340000000',
      requestedDate: '2026-08-24', requestKind: 'NORMAL', createdByAdministration: false,
      pickup: packageFixture.pickup, pickupTime: '08:00:00', pickupContact: '0381415216', pickupNote: 'Ancienne consigne',
      status: 'DISPATCHED', version: 8, createdAt: '2026-08-23T12:00:00Z', updatedAt: '2026-08-24T05:00:00Z',
      capacity: { limit: 30, current: 1, requested: 1, projected: 1, warning: false, accepted: true }, packages: [],
    }
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/admin/delivery-requests/request-1') return Promise.resolve(jsonResponse(request))
      if (url === '/api/admin/delivery-requests/request-1/pickup-details') {
        const saved = JSON.parse(String(init?.body)) as { pickupTime: string; pickupContact: string; pickupNote: string }
        operationDay = dayFixture({ ...operationDay.packages[0], ...saved })
        return Promise.resolve(jsonResponse({ ...request, ...saved, version: 9 }))
      }
      if (url.endsWith('/client-closures')) return Promise.resolve(jsonResponse(closureFixture(operationDay)))
      if (url === '/api/admin/delivery-days/2026-08-24') return Promise.resolve(jsonResponse(operationDay))
      throw new Error(`Appel inattendu : ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Récupération' }))
    const dialog = await screen.findByRole('dialog', { name: 'Consignes de récupération' })
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-requests/request-1', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }),
    }))
    expect(within(dialog).getByLabelText('Heure de récupération · facultatif')).toHaveValue('08:00')
    fireEvent.change(within(dialog).getByLabelText('Heure de récupération · facultatif'), { target: { value: '10:15' } })
    fireEvent.change(within(dialog).getByLabelText('Numéro à appeler au retrait · facultatif'), { target: { value: '0321111111' } })
    fireEvent.change(within(dialog).getByLabelText('Note de récupération · facultatif'), { target: { value: ' Sonner à la porte arrière ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer les consignes' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-requests/request-1/pickup-details', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ expectedVersion: 8, pickupTime: '10:15', pickupContact: '0321111111', pickupNote: 'Sonner à la porte arrière' }),
    }))
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === '/api/admin/delivery-days/2026-08-24')).toHaveLength(2)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([
    { desiredDeliveryTime: '09:15:00', desiredDeliveryEndTime: '11:45:00', deliveryTimePreference: 'CUSTOM' as const, expected: '09:15–11:45' },
    { desiredDeliveryTime: '23:30:00', desiredDeliveryEndTime: '01:00:00', desiredDeliveryEndsNextDay: true, deliveryTimePreference: 'CUSTOM' as const, expected: '23:30–01:00 (lendemain)' },
    { deliveryTimePreference: 'MORNING' as const, expected: 'Matin' },
    { deliveryTimePreference: 'AFTERNOON' as const, expected: 'Soir' },
    { expected: 'Non précisé' },
  ])('affiche le créneau demandé $expected dans le compte rendu', async ({ expected, ...window }) => {
    vi.stubGlobal('fetch', dayFetch(dayFixture({ ...packageFixture, ...window })))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    expect(await screen.findByText(`Créneau demandé : ${expected}`)).toBeInTheDocument()
  })

  it.each(['NORMAL', 'EXPRESS'] as const)('corrige tous les détails %s après dispatch depuis la demande complète et conserve le tarif', async (requestKind) => {
    let operationDay = requestKind === 'EXPRESS'
      ? expressOnlyDayFixture({ ...packageFixture, requestKind }) : dayFixture({ ...packageFixture, requestKind })
    const request: DeliveryRequest = {
      id: 'request-1', ownerAccountId: 'account-1', ownerDisplayName: 'Boutique Soa', requestedDate: '2026-08-24', requestKind,
      createdByAdministration: false, pickup: packageFixture.pickup, status: 'DISPATCHED', version: 1,
      createdAt: '2026-08-23T12:00:00Z', updatedAt: '2026-08-24T05:00:00Z',
      capacity: { limit: 30, current: 1, requested: 1, projected: 1, warning: false, accepted: true },
      packages: [{ id: 'package-1', sequenceNumber: 1, recipientName: 'Rakoto complet', contact: '0320000000', faritra: false,
        destination: { label: 'Repère détaillé', query: 'Adresse complète', latitude: -18.9, longitude: 47.5 },
        amountToCollectAriary: 25000, mobileMoneyPaid: true, collectDeliveryFeeFromSeller: false,
        effectiveWeightKg: 3.2, weightSource: 'PROVIDED', desiredDeliveryTime: '00:00:00', desiredDeliveryEndTime: '01:30:00', deliveryTimePreference: 'CUSTOM',
        deliveryFeeAriary: 3000, finalDeliveryFeeAriary: 2500, deliveryFeeOverrideReason: 'Tarif convenu', status: 'DISPATCHED', version: 9,
        createdAt: '2026-08-23T12:00:00Z', updatedAt: '2026-08-24T05:00:00Z' }],
    }
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/admin/delivery-requests/request-1') return Promise.resolve(jsonResponse(request))
      if (url === '/api/admin/delivery-packages/package-1/report-details') {
        const saved = JSON.parse(String(init?.body)) as { recipientName: string }
        operationDay = { ...operationDay, packages: [{ ...operationDay.packages[0], recipientName: saved.recipientName, version: 10 }] }
        return Promise.resolve(jsonResponse(request))
      }
      if (url.endsWith('/client-closures')) return Promise.resolve(jsonResponse(closureFixture(operationDay)))
      if (url === '/api/admin/delivery-days/2026-08-24') return Promise.resolve(jsonResponse(operationDay))
      throw new Error(`Appel inattendu : ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier le colis' }))
    const dialog = await screen.findByRole('dialog', { name: 'Modifier le colis' })
    expect(within(dialog).getByLabelText('Nom du client destinataire')).toHaveValue('Rakoto complet')
    expect(within(dialog).getByLabelText('Poids (kg) · facultatif')).toHaveValue(3.2)
    expect(within(dialog).getByLabelText('Début du créneau')).toHaveValue('00:00')
    expect(within(dialog).getByLabelText('Fin du créneau')).toHaveValue('01:30')
    fireEvent.change(within(dialog).getByLabelText('Nom du client destinataire'), { target: { value: 'Destinataire corrigé' } })
    fireEvent.change(within(dialog).getByLabelText(/Libellé \/ repère de livraison/), { target: { value: 'Nouveau repère' } })
    fireEvent.change(within(dialog).getByLabelText('Poids (kg) · facultatif'), { target: { value: '5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chez le vendeur' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer le colis' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-packages/package-1/report-details', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ expectedVersion: 9, recipientName: 'Destinataire corrigé', faritra: false,
        destination: { label: 'Nouveau repère', query: 'Adresse complète', latitude: -18.9, longitude: 47.5 },
        contact: '0320000000', amountToCollectAriary: 25000, mobileMoneyPaid: true, collectDeliveryFeeFromSeller: true,
        weightKg: 5, deliveryTimePreference: 'CUSTOM', desiredDeliveryTime: '00:00', desiredDeliveryEndTime: '01:30' }),
    }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Destinataire corrigé')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/delivery-pricing/quote'))).toBe(false)
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/reschedule'))).toBe(false)
  })

  it.each(['CLIENT', 'DAY'] as const)('masque la correction des détails après clôture %s', async (scope) => {
    const operationDay = { ...dayFixture(), status: scope === 'DAY' ? 'CLOSED' as const : 'DISPATCHED' as const }
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => Promise.resolve(jsonResponse(
      String(input).endsWith('/client-closures') ? closureFixture(operationDay, true) : operationDay,
    )))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    await screen.findByText('Rakoto')
    expect(screen.queryByRole('button', { name: 'Modifier le colis' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Récupération' })).not.toBeInTheDocument()
  })

  it('downloads a closed client report as a photo without waiting for the general report', async () => {
    const finalized = dayFixture({
      ...packageFixture, finalState: true, finalOutcome: 'DELIVERED',
    })
    const closedClient = closureFixture(finalized, true)
    const photo = new Blob(['photo'], { type: 'image/png' })
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/reports/clients/account-1.image')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'Content-Disposition': 'attachment; filename="soa-2026-08-24.png"' }),
          blob: async () => photo,
        })
      }
      return Promise.resolve(jsonResponse(url.endsWith('/client-closures') ? closedClient : finalized))
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Télécharger le rapport photo de Boutique Soa' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/delivery-days/2026-08-24/reports/clients/account-1.image',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }) }),
    ))
    expect(screen.getByRole('button', { name: 'Télécharger le rapport général en photo' })).toBeDisabled()
  })

  it('enregistre un état final et conserve Mobile Money comme information', async () => {
    const initial = dayFixture()
    const updatedPackage = {
      ...packageFixture,
      finalOutcome: 'DELIVERED' as const,
      actualCollectedAriary: 25_000,
      actualCourierId: 'courier-2',
      actualCourierName: 'Tiana',
      finalState: true,
      recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: 22_000,
      version: 3,
    }
    const updatedDay = dayFixture(updatedPackage)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(initial))
      .mockResolvedValueOnce(jsonResponse(closureFixture(initial)))
      .mockResolvedValueOnce(jsonResponse(updatedDay))
      .mockResolvedValueOnce(jsonResponse(closureFixture(updatedDay)))
    vi.stubGlobal('fetch', fetchMock)

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Renseigner' }))
    expect(screen.getByText(/Mobile Money reste informatif/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Montant réellement récupéré/)).toHaveValue(25_000)
    expect(screen.getByLabelText('Livreur réellement intervenu')).toHaveValue('Hery')
    fireEvent.change(screen.getByLabelText('Livreur réellement intervenu'), { target: { value: 'Tiana' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Tiana/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer cet état' }))

    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/admin/delivery-days/2026-08-24/packages/package-1/outcome',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ outcome: 'DELIVERED', actualCollectedAriary: 25_000, actualCourierId: 'courier-2', note: null, version: 2 }),
      }),
    ))
    expect(await screen.findByText('Réalisé par : Tiana')).toBeInTheDocument()
    expect(screen.getByText('Prévu : Hery')).toBeInTheDocument()
  })

  it('préremplit une correction avec le livreur réel plutôt que le livreur planifié', async () => {
    const delivered = {
      ...packageFixture,
      finalOutcome: 'DELIVERED' as const,
      actualCollectedAriary: 25_000,
      actualCourierId: 'courier-2',
      actualCourierName: 'Tiana',
      finalState: true,
      recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: 22_000,
    }
    vi.stubGlobal('fetch', dayFetch(dayFixture(delivered)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))

    expect(screen.getByLabelText('Livreur réellement intervenu')).toHaveValue('Tiana (inactif)')
    expect(screen.getByText(/Prévu lors du dispatch : Hery/)).toBeInTheDocument()
  })

  it.each((['NORMAL', 'EXPRESS'] as const).flatMap((requestKind) =>
    (['DELIVERED', 'POSTPONED', 'RETURN_TO_SENDER'] as const).map((outcome) => ({ requestKind, outcome })),
  ))('corrige un colis $requestKind annulé en $outcome avant clôture', async ({ requestKind, outcome }) => {
    const cancelledPackage: DailyOperationPackage = {
      ...packageFixture, requestKind, finalOutcome: 'CANCELLED', finalState: true,
      actualCollectedAriary: null, actualCourierId: null, actualCourierName: null,
      outcomeNote: 'Annulation saisie par erreur', version: 7,
    }
    let operationDay = requestKind === 'EXPRESS'
      ? expressOnlyDayFixture(cancelledPackage) : dayFixture(cancelledPackage)
    const recovered = outcome === 'DELIVERED' ? 25_000 : 0
    const hasActualCourier = outcome !== 'POSTPONED'
    const note = 'Situation corrigée avec le livreur'
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith('/packages/package-1/outcome')) {
        const chargedFee = hasActualCourier ? 3_000 : 0
        const updatedPackage: DailyOperationPackage = {
          ...cancelledPackage, finalOutcome: outcome,
          actualCollectedAriary: hasActualCourier ? recovered : null,
          actualCourierId: hasActualCourier ? 'courier-1' : null,
          actualCourierName: hasActualCourier ? 'Hery' : null,
          recoveredAriary: recovered, chargedDeliveryFeeAriary: chargedFee,
          amountToRemitAriary: recovered - chargedFee, outcomeNote: note, version: 8,
        }
        operationDay = requestKind === 'EXPRESS'
          ? expressOnlyDayFixture(updatedPackage) : dayFixture(updatedPackage)
        return Promise.resolve(jsonResponse(operationDay))
      }
      return Promise.resolve(jsonResponse(url.endsWith('/client-closures') ? closureFixture(operationDay) : operationDay))
    })
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={onChanged} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    expect(screen.getByRole('radio', { name: /^Annulé/ })).toBeChecked()
    expect(screen.queryByLabelText(/Montant réellement récupéré/)).not.toBeInTheDocument()
    const outcomeLabel = { DELIVERED: /^Livré/, POSTPONED: /^Reporté/, RETURN_TO_SENDER: /^À retourner/ }[outcome]
    fireEvent.click(screen.getByRole('radio', { name: outcomeLabel }))
    if (hasActualCourier) {
      expect(screen.getByLabelText('Livreur réellement intervenu')).toHaveValue('Hery')
      expect(screen.getByLabelText(/Montant réellement récupéré/)).toHaveValue(recovered)
    } else {
      expect(screen.queryByLabelText('Livreur réellement intervenu')).not.toBeInTheDocument()
    }
    fireEvent.change(screen.getByLabelText('Note facultative'), { target: { value: note } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer cet état' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-08-24/packages/package-1/outcome', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ outcome, actualCollectedAriary: hasActualCourier ? recovered : null,
        actualCourierId: hasActualCourier ? 'courier-1' : null, note, version: 7 }),
    }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(note)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeEnabled()
  })

  it.each((['NORMAL', 'EXPRESS'] as const).flatMap((requestKind) =>
    (['CLIENT', 'DAY'] as const).map((scope) => ({ requestKind, scope })),
  ))('interdit la correction d’une annulation $requestKind après clôture $scope', async ({ requestKind, scope }) => {
    const cancelledPackage: DailyOperationPackage = {
      ...packageFixture, requestKind, finalOutcome: 'CANCELLED', finalState: true,
    }
    const operationDay = {
      ...(requestKind === 'EXPRESS' ? expressOnlyDayFixture(cancelledPackage) : dayFixture(cancelledPackage)),
      ...(scope === 'DAY' ? { status: 'CLOSED' as const } : {}),
    }
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => Promise.resolve(jsonResponse(
      String(input).endsWith('/client-closures') ? closureFixture(operationDay, true) : operationDay,
    )))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    await screen.findByText('Rakoto')
    if (scope === 'CLIENT') {
      const modify = screen.getByRole('button', { name: 'Modifier' })
      expect(modify).toBeDisabled()
      fireEvent.click(modify)
    } else {
      expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/outcome'))).toBe(false)
  })

  it.each(['NORMAL', 'EXPRESS'] as const)('ne rétablit pas une annulation %s avant traitement depuis le compte rendu', async (requestKind) => {
    const cancelledPackage: DailyOperationPackage = {
      ...packageFixture, requestKind, technicalStatus: 'PENDING', finalOutcome: 'CANCELLED', finalState: true,
    }
    vi.stubGlobal('fetch', dayFetch(requestKind === 'EXPRESS' ? expressOnlyDayFixture(cancelledPackage) : dayFixture(cancelledPackage)))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    await screen.findByText('Rakoto')
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier le colis' })).not.toBeInTheDocument()
  })

  it('efface le livreur réel quand un colis est finalement reporté', async () => {
    const delivered = {
      ...packageFixture,
      finalOutcome: 'DELIVERED' as const,
      actualCollectedAriary: 25_000,
      actualCourierId: 'courier-2',
      actualCourierName: 'Tiana',
      finalState: true,
      recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: 22_000,
    }
    const postponed = {
      ...delivered,
      finalOutcome: 'POSTPONED' as const,
      actualCollectedAriary: null,
      actualCourierId: null,
      actualCourierName: null,
      recoveredAriary: 0,
      chargedDeliveryFeeAriary: 0,
      amountToRemitAriary: 0,
      version: 3,
    }
    const deliveredDay = dayFixture(delivered)
    const postponedDay = dayFixture(postponed)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(deliveredDay))
      .mockResolvedValueOnce(jsonResponse(closureFixture(deliveredDay)))
      .mockResolvedValueOnce(jsonResponse(postponedDay))
      .mockResolvedValueOnce(jsonResponse(closureFixture(postponedDay)))
    vi.stubGlobal('fetch', fetchMock)

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    fireEvent.click(screen.getByRole('radio', { name: /Reporté/ }))
    expect(screen.queryByLabelText('Livreur réellement intervenu')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer cet état' }))

    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/admin/delivery-days/2026-08-24/packages/package-1/outcome',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ outcome: 'POSTPONED', actualCollectedAriary: null, actualCourierId: null, note: null, version: 2 }),
      }),
    ))
  })

  it('conserve le livreur planifié comme option de secours si les fiches ne sont pas chargées', async () => {
    vi.stubGlobal('fetch', dayFetch(dayFixture()))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={[]} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Renseigner' }))

    expect(screen.getByLabelText('Livreur réellement intervenu')).toHaveValue('Hery')
    fireEvent.focus(screen.getByLabelText('Livreur réellement intervenu'))
    expect(screen.getByRole('option', { name: 'Hery (fiche indisponible)' })).toBeInTheDocument()
  })

  it('permet de renseigner une journée composée uniquement de demandes express sans plan', async () => {
    const expressPackage = {
      ...packageFixture,
      deliveryRequestId: 'express-1',
      requestKind: 'EXPRESS' as const,
      dispatchPlanId: null,
    }
    vi.stubGlobal('fetch', dayFetch(expressOnlyDayFixture(expressPackage)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('Express en cours')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Renseigner' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeDisabled()
    expect(screen.queryByText(/Aucun plan enregistré/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Renseigner' }))
    expect(screen.getByRole('radio', { name: /Reporté/ })).toBeEnabled()
  })

  it('demande de clôturer le client avant une journée express finalisée sans dispatch normal', async () => {
    const deliveredExpress = {
      ...packageFixture,
      deliveryRequestId: 'express-1',
      requestKind: 'EXPRESS' as const,
      dispatchPlanId: null,
      finalOutcome: 'DELIVERED' as const,
      actualCollectedAriary: 25_000,
      actualCourierId: 'courier-1',
      actualCourierName: 'Hery',
      finalState: true,
      recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: 22_000,
    }
    vi.stubGlobal('fetch', dayFetch(expressOnlyDayFixture(deliveredExpress)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('Prêt à clôturer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clôturer le compte de Boutique Soa' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeDisabled()
  })

  it('considère un express reporté comme final sans créer automatiquement la demande suivante', async () => {
    const postponedExpress = {
      ...packageFixture,
      deliveryRequestId: 'express-1',
      requestKind: 'EXPRESS' as const,
      dispatchPlanId: null,
      finalOutcome: 'POSTPONED' as const,
      finalState: true,
      actualCollectedAriary: null,
      recoveredAriary: 0,
      chargedDeliveryFeeAriary: 0,
      amountToRemitAriary: 0,
    }
    vi.stubGlobal('fetch', dayFetch(expressOnlyDayFixture(postponedExpress)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('À reprogrammer dans l’onglet Reportés après clôture')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Programmer demain' })).not.toBeInTheDocument()
    expect(screen.getByText('Prêt à clôturer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clôturer le compte de Boutique Soa' })).toBeEnabled()
  })

  it('déverrouille immédiatement les documents et rémunérations du client clôturé', async () => {
    const delivered = {
      ...packageFixture,
      finalOutcome: 'DELIVERED' as const,
      actualCollectedAriary: 25_000,
      actualCourierId: 'courier-1',
      actualCourierName: 'Hery',
      finalState: true,
      recoveredAriary: 25_000,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: 22_000,
    }
    const operationDay = dayFixture(delivered)
    const readyOverview = closureFixture(operationDay)
    const closedOverview: ClientClosureOverview = {
      ...readyOverview,
      dayVersion: 4,
      currentClosureRevision: 1,
      closedClientCount: 1,
      allClientsClosed: true,
      clients: [{
        ...readyOverview.clients[0],
        readyToClose: false,
        closed: true,
        closureRevision: 1,
        reportId: 'report-1',
        closedAt: '2026-08-24T18:00:00Z',
        closedByAccountId: 'admin-1',
        version: 0,
      }],
    }
    const compensation = {
      serviceDate: '2026-08-24', closureRevision: 1, finalized: false,
      totalSuggestedAriary: 0, totalFinalAriary: 0,
      totalSuggestedCommissionAriary: 0, totalFinalCommissionAriary: 0,
      totalSuggestedFuelAriary: 0, totalFinalFuelAriary: 0,
      pendingReturnCount: 0, unresolvedFuelCalculationCount: 0,
      lines: [], fuelLines: [], fuelCalculations: [],
    }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(operationDay))
      .mockResolvedValueOnce(jsonResponse(readyOverview))
      .mockResolvedValueOnce(jsonResponse(closedOverview))
      .mockResolvedValueOnce(jsonResponse(compensation))
    vi.stubGlobal('fetch', fetchMock)

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Clôturer le compte de Boutique Soa' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clôturer ce client' }))

    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/admin/delivery-days/2026-08-24/clients/account-1/close',
      expect.objectContaining({ body: JSON.stringify({ version: 3 }) }),
    ))
    expect(await screen.findByRole('button', { name: 'Télécharger le rapport PDF de Boutique Soa' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeEnabled()

    expect(screen.queryByRole('button', { name: 'Rémunérations livreurs' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('conserve le statut du rapport clôturé tout en affichant le report opérationnel', async () => {
    const day = dayFixture({ ...packageFixture, finalOutcome: 'RETURN_TO_SENDER', finalState: true,
      actualCourierId: 'courier-1', actualCourierName: 'Hery', chargedDeliveryFeeAriary: 3_000,
      followUpOutcome: 'POSTPONED', followUpCourierName: 'Tiana' })
    vi.stubGlobal('fetch', dayFetch({ ...day, status: 'CLOSED', closureRevision: 1 }))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date={day.serviceDate} couriers={couriers}
      onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    const row = (await screen.findByText('Suivi : Reporté')).closest('article')!
    expect(row).toHaveTextContent('À retourner')
    expect(row).toHaveTextContent('Livreur du suivi : Tiana')
    expect(row).toHaveTextContent('À reprogrammer dans l’onglet Reportés')
    expect(row).not.toHaveTextContent('Retour en attente')
    expect(row).not.toHaveTextContent('Réalisé par : Hery')
    expect(within(row).queryByRole('button', { name: 'Retour effectué' })).not.toBeInTheDocument()
  })

  it('permet de confirmer le retour opérationnel d’un report clôturé sans changer son état d’origine', async () => {
    const parcel: DailyOperationPackage = { ...packageFixture, finalOutcome: 'POSTPONED', finalState: true,
      followUpOutcome: 'RETURN_TO_SENDER', followUpCourierId: 'courier-2', followUpCourierName: 'Tiana' }
    const day: DailyOperation = { ...dayFixture(parcel), status: 'CLOSED', closureRevision: 1 }
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (input.endsWith('/return-completed')) return Promise.resolve(jsonResponse({ ...day, packages: [{
        ...parcel, followUpReturnCompletedAt: '2026-08-27T09:00:00Z', version: 3,
      }] }))
      return Promise.resolve(jsonResponse(input.endsWith('/client-closures') ? closureFixture(day) : day))
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminDailyOperationsPanel accessToken="admin-token" date={day.serviceDate} couriers={couriers}
      onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    const row = (await screen.findByText('Suivi : À retourner')).closest('article')!
    expect(row).toHaveTextContent('Reporté')
    expect(row).toHaveTextContent('Retour en attente')
    expect(row).not.toHaveTextContent('À reprogrammer')
    fireEvent.click(within(row).getByRole('button', { name: 'Retour effectué' }))
    expect(await screen.findByText('Remis à l’expéditeur')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-08-24/packages/package-1/return-completed',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ version: 2 }) }))
    expect(within(row).queryByRole('button', { name: 'Retour effectué' })).not.toBeInTheDocument()
    expect(row).toHaveTextContent('Reporté')
  })

  it('ne propose plus de reclasser un colis déjà rendu au vendeur, même avant clôture', async () => {
    const day = dayFixture({ ...packageFixture, finalOutcome: 'RETURN_TO_SENDER', finalState: true,
      actualCourierId: 'courier-1', actualCourierName: 'Hery', actualCollectedAriary: 0,
      returnCompletedAt: '2026-08-24T15:00:00Z' })
    vi.stubGlobal('fetch', dayFetch(day))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date={day.serviceDate} couriers={couriers}
      onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }))
    expect(screen.getByRole('radio', { name: /^Reporté/ })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /^À retourner/ })).toBeChecked()
  })

  it('laisse confirmer le retour physique après la clôture du client', async () => {
    const returnedPackage = {
      ...packageFixture,
      finalOutcome: 'RETURN_TO_SENDER' as const,
      actualCollectedAriary: 0,
      actualCourierId: 'courier-1',
      actualCourierName: 'Hery',
      finalState: true,
      recoveredAriary: 0,
      chargedDeliveryFeeAriary: 3_000,
      amountToRemitAriary: -3_000,
    }
    const operationDay = dayFixture(returnedPackage)
    const closedOverview = closureFixture({ ...operationDay, status: 'CLOSED', closureRevision: 1 }, true)
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(operationDay))
      .mockResolvedValueOnce(jsonResponse({ ...closedOverview, dayStatus: 'DISPATCHED' }))
    vi.stubGlobal('fetch', fetchMock)

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByRole('button', { name: 'Modifier' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Retour effectué/ })).toBeEnabled()
  })

  it('autorise la clôture sans reprogrammer les reports et fige ceux déjà transmis', async () => {
    const postponed = {
      ...packageFixture,
      finalOutcome: 'POSTPONED' as const,
      finalState: true,
      actualCollectedAriary: null,
    }
    vi.stubGlobal('fetch', dayFetch(dayFixture(postponed)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('Prêt à clôturer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clôturer le compte de Boutique Soa' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Programmer demain' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeDisabled()

    cleanup()
    const carried = { ...postponed, carriedForwardToPackageId: 'package-next', version: 4 }
    vi.stubGlobal('fetch', dayFetch(dayFixture(carried)))
    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('Prêt à clôturer')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clôturer le compte de Boutique Soa' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Clôturer la journée' })).toBeDisabled()
  })

  it('affiche les montants réellement facturés pour un colis reporté', async () => {
    const postponed = {
      ...packageFixture,
      finalOutcome: 'POSTPONED' as const,
      finalState: true,
      actualCollectedAriary: null,
      recoveredAriary: 0,
      chargedDeliveryFeeAriary: 0,
      amountToRemitAriary: 0,
    }
    vi.stubGlobal('fetch', dayFetch(dayFixture(postponed)))

    render(<AdminDailyOperationsPanel accessToken="admin-token" date="2026-08-24" couriers={couriers} onDateChange={vi.fn()} onOpenDispatch={vi.fn()} onChanged={vi.fn()} />)

    expect(await screen.findByText('Montants réalisés')).toBeInTheDocument()
    expect(screen.queryByText(/25.000 Ar/)).not.toBeInTheDocument()
    expect(screen.queryByText(/frais 3.000 Ar/)).not.toBeInTheDocument()
  })
})
