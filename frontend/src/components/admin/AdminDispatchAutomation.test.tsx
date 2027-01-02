import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CollectionBoard, Courier, CourierWorkType, OperationalSettings } from '../../api/admin'
import { createManualDraft, getActiveManualDraft } from '../../api/manualDispatch'
import { AdminDispatchPanel } from './AdminDispatchPanel'
import { draftFixture } from './manualDispatch.fixtures'

vi.mock('../../api/manualDispatch', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/manualDispatch')>(),
  createManualDraft: vi.fn(),
  getActiveManualDraft: vi.fn(),
}))
vi.mock('./ManualDispatchWorkspace', () => ({
  ManualDispatchWorkspace: () => <div data-testid="created-workspace">Brouillon créé</div>,
}))

const DATE = '2026-12-14'
const point = { label: 'Analakely', latitude: -18.91, longitude: 47.52 }

function courier(id: string, name: string, workType?: CourierWorkType, active = true): Courier {
  return {
    id, name, workType, active, vehicleType: 'MOTO',
    effectiveMaxWeightKg: 30, effectiveAverageSpeedKmh: 25,
    effectiveCommissionNumerator: 1, effectiveCommissionDenominator: 3,
    effectiveFuelReimbursementEnabled: false, effectiveFuelPricePerLiterAriary: 5000,
    defaultDepartureTime: '06:00', departureLocation: point,
    version: 0, createdAt: `${DATE}T06:00:00Z`, updatedAt: `${DATE}T06:00:00Z`,
  }
}

function board(date = DATE): CollectionBoard {
  return {
    date, locked: false, period: { revision: 1, closed: true },
    parcels: [{ id: 'parcel', version: 1, requestId: 'request', seller: 'Boutique',
      pickup: 'Analakely', recipient: 'Destinataire', destination: 'Ivato', holderId: 'c1', editable: true }],
  }
}

const settings: OperationalSettings = {
  salariedDeliveryLoadPercent: 70, reliefDeliveryLoadPercent: 30,
  dailyPackageLimit: 30, defaultHub: point, defaultPackageWeightKg: 1,
  pickupServiceMinutes: 10, hubServiceMinutes: 15, deliveryServiceMinutes: 5,
  earlyToleranceMinutes: 0, lateToleranceMinutes: 30, optimizationTimeLimitSeconds: 20,
  routingPreset: 'MAIN_ROADS', defaultCourierCommissionNumerator: 1,
  defaultCourierCommissionDenominator: 3, defaultFuelPricePerLiterAriary: 5000,
  defaultExpressReturnToPickup: true, version: 0,
  createdAt: `${DATE}T06:00:00Z`, updatedAt: `${DATE}T06:00:00Z`,
}

function props(couriers = [courier('c1', 'Baptiste', 'SALARIED'), courier('c2', 'Jean', 'SALARIED'), courier('c3', 'Hery', 'RELIEF')], date = DATE) {
  return {
    accessToken: 'token', date, board: board(date), couriers, settings,
    history: [], busy: false, onDateChange: vi.fn(), onCreated: vi.fn(),
  }
}

function select(name: string) {
  fireEvent.click(screen.getByRole('checkbox', { name: `Sélectionner ${name}` }))
}

function roleGroup(name: string) {
  return screen.getByRole('group', { name: `Type de ${name}` })
}

function courierRow(name: string) {
  return roleGroup(name).closest('.admin-courier-selection__item') as HTMLElement
}

async function ready() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Organiser 1 colis' })).toBeEnabled())
}

beforeEach(() => {
  vi.mocked(getActiveManualDraft).mockResolvedValue(undefined)
  vi.mocked(createManualDraft).mockResolvedValue(draftFixture())
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('dispatch delivery automation setup', () => {
  it('requiert la fin des récupérations et le traitement des colis manquants', async () => {
    const input = props()
    const open = vi.fn()
    const inventory = board()
    inventory.period.closed = false
    const view = render(<AdminDispatchPanel {...input} board={inventory} onOpenCollections={open} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Voir les récupérations' }))
    expect(open).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Organiser 1 colis' })).toBeDisabled()
    view.rerender(<AdminDispatchPanel {...input} board={{ ...board(), parcels: [
      ...inventory.parcels, { ...inventory.parcels[0], id: 'missing', holderId: null },
    ] }} />)
    expect(screen.getByText(/Reportez ou annulez/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Organiser 1 colis' })).toBeDisabled()
  })

  it('reprend les types des fiches et traite un profil historique comme salarié', async () => {
    render(<AdminDispatchPanel {...props([
      courier('c1', 'Baptiste'), courier('c2', 'Hery', 'RELIEF'), courier('inactive', 'Absent', 'RELIEF', false),
    ])} />)
    await ready()
    const holder = screen.getByRole('checkbox', { name: 'Sélectionner Baptiste' })
    expect(holder).toBeChecked()
    expect(holder).toBeDisabled()
    expect(within(roleGroup('Baptiste')).getByRole('button', { name: 'Salarié' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(roleGroup('Hery')).getByRole('button', { name: 'Secours' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('checkbox', { name: 'Sélectionner Absent' })).not.toBeInTheDocument()
    expect(within(roleGroup('Hery')).getByRole('button', { name: 'Salarié' })).toBeDisabled()
  })

  it('affiche 35/35/30 pour deux salariés et un secours, puis envoie le mode automatique', async () => {
    render(<AdminDispatchPanel {...props()} />)
    await ready()
    select('Jean'); select('Hery')
    expect(within(courierRow('Baptiste')).getByText('35 %')).toBeInTheDocument()
    expect(within(courierRow('Jean')).getByText('35 %')).toBeInTheDocument()
    expect(within(courierRow('Hery')).getByText('30 %')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Organiser 1 colis' }))
    await waitFor(() => expect(createManualDraft).toHaveBeenCalledWith({
      serviceDate: DATE, courierIds: ['c1', 'c2', 'c3'],
      courierWorkTypes: { c1: 'SALARIED', c2: 'SALARIED', c3: 'RELIEF' },
      deliveryAutomationMode: 'AUTOMATIC',
    }, expect.any(String), 'token'))
    expect(await screen.findByTestId('created-workspace')).toBeInTheDocument()
  })

  it.each(['SALARIED', 'RELIEF'] as const)('répartit 100 %% quand seul le groupe %s travaille', async (workType) => {
    render(<AdminDispatchPanel {...props([courier('c1', 'Baptiste', workType), courier('c2', 'Jean', workType)])} />)
    await ready()
    select('Jean')
    expect(within(courierRow('Baptiste')).getByText('50 %')).toBeInTheDocument()
    expect(within(courierRow('Jean')).getByText('50 %')).toBeInTheDocument()
  })

  it('autorise un type journalier différent sans muter la fiche et transmet le mode semi-auto', async () => {
    const input = props()
    render(<AdminDispatchPanel {...input} />)
    await ready()
    select('Hery')
    fireEvent.click(within(roleGroup('Baptiste')).getByRole('button', { name: 'Secours' }))
    expect(within(courierRow('Baptiste')).getByText('50 %')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Semi-auto' }))
    expect(within(courierRow('Baptiste')).queryByText('50 %')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Organiser 1 colis' }))
    await waitFor(() => expect(createManualDraft).toHaveBeenCalledWith({
      serviceDate: DATE, courierIds: ['c1', 'c3'],
      courierWorkTypes: { c1: 'RELIEF', c3: 'RELIEF' }, deliveryAutomationMode: 'CUSTOM',
    }, expect.any(String), 'token'))
    expect(input.couriers[0].workType).toBe('SALARIED')
  })

  it('exclut les livreurs désélectionnés et leurs changements temporaires de la requête', async () => {
    render(<AdminDispatchPanel {...props()} />)
    await ready()
    select('Hery')
    fireEvent.click(within(roleGroup('Hery')).getByRole('button', { name: 'Salarié' }))
    select('Hery')
    fireEvent.click(screen.getByRole('button', { name: 'Organiser 1 colis' }))
    await waitFor(() => expect(createManualDraft).toHaveBeenCalledWith({
      serviceDate: DATE, courierIds: ['c1'], courierWorkTypes: { c1: 'SALARIED' },
      deliveryAutomationMode: 'AUTOMATIC',
    }, expect.any(String), 'token'))
  })

  it('réinitialise les types temporaires et le mode lors du changement de journée', async () => {
    const initial = props()
    const view = render(<AdminDispatchPanel {...initial} />)
    await ready()
    fireEvent.click(within(roleGroup('Baptiste')).getByRole('button', { name: 'Secours' }))
    fireEvent.click(screen.getByRole('button', { name: 'Semi-auto' }))
    view.rerender(<AdminDispatchPanel {...initial} date="2026-12-15" board={board('2026-12-15')} />)
    await ready()
    expect(within(roleGroup('Baptiste')).getByRole('button', { name: 'Salarié' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Automatique' })).toHaveAttribute('aria-pressed', 'true')
    expect(getActiveManualDraft).toHaveBeenLastCalledWith('2026-12-15', 'token', expect.any(AbortSignal))
    expect(initial.couriers[0].workType).toBe('SALARIED')
  })
})
