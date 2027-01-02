import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeliveryRequest } from '../../api/admin'
import { AdminQueuePanel, type PendingQueueFilters } from './AdminQueuePanel'

vi.mock('../LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (value: { latitude: number; longitude: number; destinationQuery: string }) => void }) =>
    <button type="button" onClick={() => onChange({ latitude: -18.92, longitude: 47.53, destinationQuery: 'Ivandry' })}>Confirmer la position</button>,
}))

const filters: PendingQueueFilters = { scope: 'ALL', from: '', to: '', client: '' }
const request: DeliveryRequest = {
  id: 'request-1', ownerAccountId: 'client-1', ownerDisplayName: 'Boutique Miora',
  requestKind: 'NORMAL', createdByAdministration: false, requestedDate: '2099-11-16',
  pickup: { label: 'Boutique', query: 'Analakely', latitude: -18.91, longitude: 47.52 },
  capacity: { limit: 30, current: 0, requested: 1, projected: 1, warning: false, accepted: false },
  status: 'PENDING', version: 0, createdAt: '', updatedAt: '',
  packages: [{
    id: 'package-1', sequenceNumber: 1, recipientName: 'Miora', faritra: false,
    destination: { label: 'Bureau', query: 'Ankorondrano', latitude: -18.87, longitude: 47.52 },
    contact: '034 00 000 00', amountToCollectAriary: 25000, mobileMoneyPaid: false,
    effectiveWeightKg: 1, weightSource: 'DEFAULT_SETTING', status: 'PENDING', canEdit: true,
    version: 0, createdAt: '', updatedAt: '',
  }],
}

function setup(overrides: Partial<Parameters<typeof AdminQueuePanel>[0]> = {}) {
  const props = {
    accessToken: 'admin-token', requests: [request], filters, busy: false,
    onFiltersChange: vi.fn(), onReload: vi.fn(), onCancelPackage: vi.fn().mockResolvedValue(undefined), onOpenDispatch: vi.fn(),
    ...overrides,
  }
  render(<AdminQueuePanel {...props} />)
  return props
}

describe('AdminQueuePanel action layout', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('distingue la page du nom du compte et empile les contacts du retrait et du destinataire', () => {
    setup({ requests: [{ ...request, ownerDisplayName: 'Mode · Tana · Boutique Miora',
      sellerPageName: 'Mode · Tana', pickupContact: '0340000001|0320000002',
      packages: [{ ...request.packages[0], contact: '0330000003|0380000004' }] }] })
    const icon = screen.getByRole('img', { name: 'Facebook' })
    expect(icon.parentElement).toHaveTextContent('Mode · Tana')
    expect(icon.closest('strong')?.textContent).toBe('Mode · Tana · Boutique Miora')
    const calls = screen.getAllByRole('link', { name: /Appeler le/ })
    expect(calls.map(link => link.getAttribute('href'))).toEqual([
      'tel:0340000001', 'tel:0320000002', 'tel:0330000003', 'tel:0380000004',
    ])
    for (const link of calls) expect(link.parentElement).toHaveClass('parcel-contact-stack')
  })

  it('ne marque pas un nom de compte ordinaire comme page Facebook', () => {
    setup({ requests: [{ ...request, ownerDisplayName: 'Test · Boutique' }] })
    expect(screen.queryByRole('img', { name: 'Facebook' })).toBeNull()
    expect(screen.getByText('Test · Boutique')).toBeVisible()
  })

  it('places package actions after all information columns', () => {
    setup()
    const table = screen.getByRole('table', { name: 'Colis de Boutique Miora' })
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((header) => header.textContent)).toEqual([
      'Destinataire', 'Destination', 'Contact', 'À récupérer', 'Paiement', 'État', 'Actions',
    ])
    const row = within(table).getAllByRole('row')[1]
    const cells = within(row).getAllByRole('cell')
    expect(cells[0]).toHaveTextContent('Miora')
    expect(cells.at(-1)).toHaveClass('admin-package-actions')
    expect(within(cells.at(-1)!).getAllByRole('button')).toHaveLength(4)
  })

  it('déplace un colis vers une demande du même client absente de la liste filtrée', async () => {
    const target = { ...request, id: 'request-2', version: 7, pickup: { ...request.pickup, label: 'Autre dépôt' } }
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json([target])).mockResolvedValueOnce(Response.json(target))
    vi.stubGlobal('fetch', fetchMock)
    const props = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer le colis de Miora' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('dernier colis')
    const save = within(dialog).getByRole('button', { name: 'Déplacer le colis' })
    expect(save).toBeDisabled()
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Autre dépôt/ }))
    fireEvent.click(save)
    await waitFor(() => expect(props.onReload).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/admin/delivery-requests/request-1/move-targets',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer admin-token' }) }))
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/admin/delivery-packages/package-1/move',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ expectedVersion: 0, targetRequestId: 'request-2', targetRequestVersion: 7 }) }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('ajoute au retrait avec le tarif du compte client et les options administrateur', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({
      pricingZoneId: 'centre', pricingZoneName: 'Centre', deliveryFeeAriary: 3000, distanceFromCenterMeters: 1000,
      pricingZoneMaxDistanceMeters: 4000, pricingPolicyVersion: 1, distanceMode: 'AIR_DISTANCE',
    })).mockResolvedValueOnce(Response.json(request))
    vi.stubGlobal('fetch', fetchMock)
    const props = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un colis' }))
    expect(screen.getByRole('radio', { name: /Écrasement manuel/ })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nom du client destinataire'), { target: { value: 'Lova' } })
    fireEvent.change(screen.getByLabelText('Contact client'), { target: { value: '034 00 000 00' } })
    fireEvent.change(screen.getByLabelText(/Libellé \/ repère de livraison/), { target: { value: 'Bureau' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer la position' }))
    await screen.findByText(/3.*000 Ar de livraison/)
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le colis' }))
    await waitFor(() => expect(props.onReload).toHaveBeenCalledOnce())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/clients/client-1/delivery-pricing/quote')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/admin/delivery-requests/request-1/packages')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      expectedVersion: 0, packageInput: { recipientName: 'Lova', contact: '0340000000', destination: { label: 'Bureau' } },
    })
  })

  it.each([
    { ...request, requestKind: 'EXPRESS' as const },
    { ...request, requestedDate: '2020-01-01' },
    { ...request, packages: [{ ...request.packages[0], canEdit: false }] },
  ])('masque les actions hors du périmètre avant dispatch', (locked) => {
    setup({ requests: [locked] })
    expect(screen.queryByRole('button', { name: 'Ajouter un colis' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Déplacer le colis/ })).not.toBeInTheDocument()
  })

  it('keeps dispatch and filter controls accessible with shared buttons', () => {
    const props = setup()
    const dispatch = screen.getByRole('button', { name: 'Préparer la journée' })
    expect(dispatch).toHaveClass('ui-button', 'admin-button')
    fireEvent.click(dispatch)
    expect(props.onOpenDispatch).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  Miora  ' } })
    const apply = screen.getByRole('button', { name: 'Appliquer' })
    expect(apply).toHaveAttribute('type', 'submit')
    fireEvent.click(apply)
    expect(props.onFiltersChange).toHaveBeenCalledWith({ ...filters, client: 'Miora' })
  })

  it('uses the dedicated period grid only when dates are displayed', () => {
    setup()
    const form = screen.getByRole('button', { name: 'Appliquer' }).closest('form')
    expect(form).not.toHaveClass('admin-queue-filters--period')
    fireEvent.click(screen.getByRole('button', { name: 'Une période' }))
    expect(form).toHaveClass('admin-queue-filters--period')
    expect(screen.getByLabelText('Du')).toBeVisible()
    expect(screen.getByLabelText('Au')).toBeVisible()
  })

  it('preserves disabled filter actions during loading', () => {
    setup({ busy: true })
    expect(screen.getByRole('button', { name: 'Appliquer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Actualiser les livraisons en attente' })).toBeDisabled()
  })
})
