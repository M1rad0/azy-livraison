import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PostponedPackage } from '../../api/admin'
import type { Location } from '../../api/csvImports'
import { AdminPostponedPackagesPanel } from './AdminPostponedPackagesPanel'

vi.mock('../LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (location: Location) => void }) => (
    <button type="button" onClick={() => onChange({ destinationQuery: 'Alasora', latitude: -18.96, longitude: 47.57 })}>Choisir un nouveau retrait</button>
  ),
}))

const item: PostponedPackage = {
  serviceDate: '2099-02-01',
  package: {
    packageId: 'package-1', deliveryRequestId: 'request-1', ownerAccountId: 'client-1',
    ownerDisplayName: 'Boutique Soa', requestedDate: '2099-02-01', requestKind: 'NORMAL',
    pickup: { label: 'Boutique', query: 'Analakely', latitude: -18.91, longitude: 47.52 },
    sequenceNumber: 1, recipientName: 'Rakoto', faritra: false,
    destination: { label: 'Ampasampito', latitude: -18.89, longitude: 47.54 },
    contact: '032 00 000 00', amountToCollectAriary: 25_000, mobileMoneyPaid: false,
    technicalStatus: 'DISPATCHED', finalOutcome: 'POSTPONED', outcomeNote: 'Destinataire absent',
    finalState: true, recoveredAriary: 0, chargedDeliveryFeeAriary: 0, amountToRemitAriary: 0, version: 3,
  },
}

const courier = { id: 'courier-final', name: 'Jean', active: true, contact: '0340000000' }
const detailedRequest = {
  id: 'request-1', ownerAccountId: 'client-1', requestKind: 'NORMAL', requestedDate: '2099-02-01',
  packages: [{ ...item.package, id: 'package-1', status: 'DISPATCHED', effectiveWeightKg: 2, weightSource: 'PROVIDED',
    desiredDeliveryTime: '08:00:00', desiredDeliveryEndTime: '10:00:00', deliveryTimePreference: 'CUSTOM',
  }],
}

function response(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

describe('AdminPostponedPackagesPanel', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('passe le report en retour avec le détenteur choisi, sans reprogrammer ni rouvrir le rapport', async () => {
    const held = { ...item, suggestedHolderCourierId: courier.id, suggestedHolderCourierName: courier.name }
    const other = { id: 'courier-2', name: 'Tiana', active: true }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([held]))
      .mockResolvedValueOnce(response(undefined, 204)).mockResolvedValueOnce(response([]))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={onChanged} couriers={[courier, other]} />)
    expect(await screen.findByText('Dernier livreur : Jean')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: /Passer en retour/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Les frais et les encaissements restent inchangés')
    const chooser = within(dialog).getByRole('combobox', { name: 'Livreur qui possède le colis' })
    expect(chooser).toHaveValue('Jean')
    const confirm = within(dialog).getByRole('button', { name: 'Confirmer le passage en retour' })
    fireEvent.change(chooser, { target: { value: 'Tia' } })
    expect(confirm).toBeDisabled()
    fireEvent.mouseDown(within(dialog).getByRole('option', { name: /Tiana/ }))
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    expect(await screen.findByRole('status')).toHaveTextContent('Passage en retour enregistré')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2099-02-01/packages/package-1/follow-up', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ target: 'RETURN_TO_SENDER', version: 3, reportClosed: true, holderCourierId: other.id }),
    }))
    expect(await screen.findByText('Aucun colis à reprogrammer')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1)
    expect(onChanged).toHaveBeenCalledOnce()
  })

  it.each([
    { expected: 'Lala', followUpCourierId: 'c3', followUpCourierName: 'Lala', actualCourierId: 'c2', actualCourierName: 'Hery' },
    { expected: 'Hery', actualCourierId: 'c2', actualCourierName: 'Hery' },
    { expected: 'Jean' },
  ])('propose le dernier détenteur connu ($expected) pour le retour et garde le formulaire en cas de conflit', async ({ expected, ...holders }) => {
    const held = { ...item, package: { ...item.package, distributorCourierId: courier.id, distributorCourierName: courier.name, ...holders } }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([held]))
      .mockResolvedValueOnce(response({ message: 'Ce colis est déjà reprogrammé.' }, 409))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={onChanged} />)
    fireEvent.click(await screen.findByRole('button', { name: /Passer en retour/ }))
    expect(screen.getByRole('combobox')).toHaveValue(expected)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le passage en retour' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce colis est déjà reprogrammé.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('article')).toHaveTextContent('Rakoto')
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('refuse un retour sans détenteur et laisse annuler sans changement', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="token" onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: /Passer en retour/ }))
    expect(screen.getByRole('button', { name: 'Confirmer le passage en retour' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('reprogramme un colis après clôture à la date choisie avec un nouveau retrait', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ deliveryRequestId: 'request-next', packageId: 'package-next', requestedDate: '2099-02-18' }))
      .mockResolvedValueOnce(response([]))
    const onChanged = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={onChanged} />)
    expect(await screen.findByText('Rakoto')).toBeInTheDocument()
    expect(screen.getByText('Destinataire absent')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Reprogrammer Rakoto' }))

    const date = screen.getByLabelText('Date de livraison')
    expect(date).toHaveValue('')
    expect(date).toHaveAttribute('min', '2099-02-02')
    const confirm = screen.getByRole('button', { name: 'Reprogrammer le colis' })
    expect(confirm).toBeDisabled()
    fireEvent.change(date, { target: { value: '2099-02-01' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(date, { target: { value: '2099-02-18' } })
    fireEvent.change(screen.getByLabelText('Libellé du retrait'), { target: { value: 'Colis chez Hery' } })
    fireEvent.click(screen.getByRole('button', { name: 'Choisir un nouveau retrait' }))
    fireEvent.click(confirm)

    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2099-02-01/packages/package-1/carry-forward', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ targetDate: '2099-02-18', pickup: { label: 'Colis chez Hery', query: 'Alasora', latitude: -18.96, longitude: 47.57 }, version: 3 }),
    }))
    expect(await screen.findByText('Aucun colis à reprogrammer')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('18 février 2099')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('conserve le colis et le formulaire lorsque la capacité de la date choisie est dépassée', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ message: 'La capacité journalière est atteinte.' }, 409)))
    const onChanged = vi.fn()
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={onChanged} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Reprogrammer Rakoto' }))
    fireEvent.change(screen.getByLabelText('Date de livraison'), { target: { value: '2099-02-18' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reprogrammer le colis' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('La capacité journalière est atteinte.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('Date de livraison')).toHaveValue('2099-02-18')
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('recherche dans les reports et explique le passage d’un express en livraison normale', async () => {
    const express = { ...item, package: { ...item.package, requestKind: 'EXPRESS' as const } }
    const fetchMock = vi.fn().mockResolvedValue(response([express]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={vi.fn()} />)
    await screen.findByText('Rakoto')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' Boutique Soa ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-packages/postponed?query=Boutique%20Soa', expect.anything()))

    fireEvent.click(screen.getByRole('button', { name: 'Reprogrammer Rakoto' }))
    expect(screen.getByText('Cette livraison express rejoindra les livraisons normales à la date choisie. Son tarif sera conservé.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  })

  it('modifie tous les champs avant de créer la nouvelle livraison, sans modifier le colis d’origine', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response(detailedRequest))
      .mockResolvedValueOnce(response({ requestedDate: '2099-02-18' }))
      .mockResolvedValueOnce(response([]))
    vi.stubGlobal('fetch', fetchMock)
    const onChanged = vi.fn()
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={onChanged} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Modifier et reprogrammer Rakoto' }))
    const dialog = await screen.findByRole('dialog', { name: 'Modifier et reprogrammer le colis' })
    expect(within(dialog).getByLabelText('Nom du client destinataire')).toHaveValue('Rakoto')
    expect(within(dialog).getByLabelText('Début du créneau')).toHaveValue('08:00')
    expect(within(dialog).getByLabelText('Fin du créneau')).toHaveValue('10:00')
    expect(within(dialog).getByText('Le tarif d’origine est conservé, même si vous modifiez les informations du colis.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Date de livraison'), { target: { value: '2099-02-18' } })
    fireEvent.change(within(dialog).getByLabelText('Nom du client destinataire'), { target: { value: 'Miora' } })
    fireEvent.change(within(dialog).getByLabelText('Contact client'), { target: { value: '0341679343' } })
    fireEvent.change(within(dialog).getByLabelText('Total à récupérer (Ar)'), { target: { value: '32000' } })
    fireEvent.change(within(dialog).getByLabelText(/Poids \(kg\)/), { target: { value: '3.5' } })
    fireEvent.change(within(dialog).getByLabelText('Début du créneau'), { target: { value: '14:00' } })
    fireEvent.change(within(dialog).getByLabelText('Fin du créneau'), { target: { value: '16:00' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chez le vendeur' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reprogrammer le colis' }))

    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    const [url, init] = fetchMock.mock.calls.find(([, options]) => options?.method === 'POST')!
    expect(url).toBe('/api/admin/delivery-days/2099-02-01/packages/package-1/carry-forward')
    expect(JSON.parse(init.body)).toEqual(expect.objectContaining({ targetDate: '2099-02-18', version: 3,
      packageDetails: expect.objectContaining({ recipientName: 'Miora', contact: '0341679343', amountToCollectAriary: 32000,
        weightKg: 3.5, desiredDeliveryTime: '14:00', desiredDeliveryEndTime: '16:00', collectDeliveryFeeFromSeller: true,
        destination: { label: 'Ampasampito', latitude: -18.89, longitude: 47.54 },
      }),
    }))
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
    expect(fetchMock.mock.calls.some(([url]) => url.includes('pricing'))).toBe(false)
  })

  it('préremplit le dernier détenteur après échanges et n’envoie aucun retrait pour un colis déjà chez nous', async () => {
    const heldItem = { ...item, suggestedHolderCourierId: 'courier-final', suggestedHolderCourierName: 'Jean' }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([heldItem]))
      .mockResolvedValueOnce(response([courier]))
      .mockResolvedValueOnce(response({ requestedDate: '2099-02-18' }))
      .mockResolvedValueOnce(response([]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reprogrammer Rakoto' }))
    fireEvent.change(screen.getByLabelText('Date de livraison'), { target: { value: '2099-02-18' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Le colis est déjà avec nous/ }))
    expect(await screen.findByRole('combobox', { name: 'Livreur qui possède le colis' })).toHaveValue('Jean')
    expect(screen.queryByLabelText('Libellé du retrait')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reprogrammer le colis' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/carry-forward'), expect.objectContaining({
      method: 'POST', body: JSON.stringify({ targetDate: '2099-02-18', version: 3, heldByCourierId: 'courier-final' }),
    })))
  })

  it('demande un détenteur explicite si aucun dernier livreur n’est connu', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item])).mockResolvedValueOnce(response([courier]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reprogrammer Rakoto' }))
    fireEvent.change(screen.getByLabelText('Date de livraison'), { target: { value: '2099-02-18' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Le colis est déjà avec nous/ }))
    expect(screen.getByRole('button', { name: 'Reprogrammer le colis' })).toBeDisabled()
    const chooser = screen.getByRole('combobox', { name: 'Livreur qui possède le colis' })
    fireEvent.focus(chooser)
    fireEvent.change(chooser, { target: { value: 'Jean' } })
    fireEvent.mouseDown(await screen.findByRole('option', { name: /Jean/ }))
    expect(screen.getByRole('button', { name: 'Reprogrammer le colis' })).toBeEnabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /Le colis est déjà avec nous/ }))
    expect(screen.getByLabelText('Libellé du retrait')).toHaveValue('Boutique')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('garde le formulaire complet et ses modifications si la reprogrammation échoue', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item])).mockResolvedValueOnce(response(detailedRequest))
      .mockResolvedValueOnce(response({ message: 'La date choisie est déjà fermée.' }, 409))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier et reprogrammer Rakoto' }))
    await screen.findByRole('dialog')
    fireEvent.change(screen.getByLabelText('Date de livraison'), { target: { value: '2099-02-18' } })
    fireEvent.change(screen.getByLabelText('Nom du client destinataire'), { target: { value: 'Miora' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reprogrammer le colis' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La date choisie est déjà fermée.')
    expect(screen.getByLabelText('Nom du client destinataire')).toHaveValue('Miora')
    expect(screen.getByLabelText('Date de livraison')).toHaveValue('2099-02-18')
  })

  it('ne crée pas de report lorsque le chargement des détails échoue', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ message: 'Les détails sont indisponibles.' }, 503))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminPostponedPackagesPanel accessToken="admin-token" onChanged={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Modifier et reprogrammer Rakoto' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Les détails sont indisponibles.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })
})
