import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DatedOperationPackage } from '../../api/admin'
import { AdminReturnsPanel } from './AdminReturnsPanel'

const item: DatedOperationPackage = {
  serviceDate: '2026-11-12',
  package: {
    packageId: 'p1', deliveryRequestId: 'r1', ownerAccountId: 'seller-1',
    ownerDisplayName: 'Boutique Soa', ownerPhone: '0340000000', requestedDate: '2026-11-12',
    requestKind: 'NORMAL', pickupContact: '0381415216',
    pickup: { label: 'Portail bleu', query: 'Isoraka, Tana, Analamanga, Madagascar', latitude: -18.91, longitude: 47.52 },
    sequenceNumber: 2, recipientName: 'Rakoto', faritra: false,
    destination: { label: 'Marché', latitude: -18.89, longitude: 47.54 },
    contact: '0320000000', amountToCollectAriary: 25000, mobileMoneyPaid: false,
    technicalStatus: 'DISPATCHED', finalOutcome: 'RETURN_TO_SENDER', outcomeNote: 'Commande refusée',
    actualCourierName: 'Jean', distributorCourierName: 'Hery', actualCourierContact: '0341234567',
    finalState: true, recoveredAriary: 0, chargedDeliveryFeeAriary: 5000, amountToRemitAriary: -5000, version: 7,
  },
}

function response(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body }
}

function historyPage(items: DatedOperationPackage[], page = 0, totalElements = items.length) {
  return response({ items, page, size: 20, totalElements, totalPages: Math.ceil(totalElements / 20) })
}

const completed: DatedOperationPackage = {
  ...item,
  package: { ...item.package, returnCompletedAt: '2026-11-13T22:45:00Z' },
}

describe('Retours aux vendeurs', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it.each([false, true])('reporte un retour sans date et explique les conséquences (clôturé : %s)', async (reportClosed) => {
    const pending = { ...item, reportClosed, package: { ...item.package, requestedDate: '2026-11-10', recoveredAriary: 1500 } }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([pending]))
      .mockResolvedValueOnce(response(undefined, 204)).mockResolvedValueOnce(response([]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    fireEvent.click(await screen.findByRole('button', { name: /Reporter le colis de Rakoto/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('input[type="date"]')).toBeNull()
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
    if (reportClosed) {
      expect(dialog).toHaveTextContent('Le rapport est clôturé')
      expect(dialog).toHaveTextContent('Les frais et les encaissements restent inchangés')
    } else {
      expect(dialog).toHaveTextContent('Le report annulera les frais (5 000 Ar) et l’encaissement (1 500 Ar)')
      expect(dialog).toHaveTextContent('apparaîtra dans Reportés après clôture')
    }
    expect(fetchMock).toHaveBeenCalledOnce()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmer le report' }))
    const message = await screen.findByRole('status')
    expect(message).toHaveTextContent(reportClosed ? 'est dans Reportés' : 'apparaîtra dans Reportés après clôture')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-11-12/packages/p1/follow-up', expect.objectContaining({
      method: 'PUT', body: JSON.stringify({ target: 'POSTPONED', version: 7, reportClosed }),
    }))
    expect(await screen.findByText('Aucun retour en attente')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method)).toHaveLength(1)
  })

  it('ne propose pas le report sans savoir si le rapport est clôturé', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response([item])))
    render(<AdminReturnsPanel accessToken="token" />)
    await screen.findByText('Rakoto')
    expect(screen.queryByRole('button', { name: /Reporter/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retour effectué/ })).toBeEnabled()
  })

  it('conserve le retour si le rapport vient d’être clôturé et affiche le nouveau détenteur', async () => {
    const reassigned = { ...item, reportClosed: false, package: { ...item.package,
      followUpCourierId: 'courier-2', followUpCourierName: 'Hanta', followUpCourierContact: '0320000001' } }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([reassigned]))
      .mockResolvedValueOnce(response({ message: 'Le rapport a été clôturé.' }, 409))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    const row = await screen.findByRole('article')
    expect(row).toHaveTextContent('Hanta')
    expect(row).toHaveTextContent('0320000001')
    expect(row).not.toHaveTextContent('Jean')
    expect(row).not.toHaveTextContent('0341234567')
    fireEvent.click(within(row).getByRole('button', { name: /Reporter le colis/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le report' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Le rapport a été clôturé.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('article')).toHaveTextContent('Rakoto')
  })

  it('affiche dans l’historique la remise du suivi sans autoriser un nouveau report', async () => {
    const returned: DatedOperationPackage = { ...item, reportClosed: true, package: { ...item.package,
      finalOutcome: 'POSTPONED', followUpOutcome: 'RETURN_TO_SENDER', followUpReturnCompletedAt: '2026-11-20T12:45:00Z',
      followUpCourierId: 'courier-2', followUpCourierName: 'Hanta' } }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response([])).mockResolvedValueOnce(historyPage([returned])))
    render(<AdminReturnsPanel accessToken="token" />)
    await screen.findByText('Aucun retour en attente')
    fireEvent.click(screen.getByRole('tab', { name: 'Historique' }))
    const row = await screen.findByRole('article')
    expect(row).toHaveTextContent('Hanta')
    expect(row).not.toHaveTextContent('Jean')
    expect(row).toHaveTextContent(/20 novembre 2026.*15:45/)
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()
  })

  it('charge l’historique à la demande après confirmation, en lecture seule et à l’heure de Tana', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ serviceDate: item.serviceDate }))
      .mockResolvedValueOnce(response([])).mockResolvedValueOnce(historyPage([completed]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    const pending = screen.getByRole('tab', { name: 'En attente', selected: true })
    fireEvent.click(await screen.findByRole('button', { name: /Retour effectué/ }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le retour' }))
    await screen.findByText('Aucun retour en attente')
    fireEvent.click(screen.getByRole('tab', { name: 'Historique' }))
    const row = await screen.findByRole('article')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/delivery-packages/returns/history?page=0&size=20', expect.anything())
    expect(screen.getByRole('tabpanel', { name: 'Historique' })).toContainElement(row)
    expect(row).toHaveTextContent('12 novembre 2026')
    expect(row).toHaveTextContent('Remis au vendeur')
    expect(row).toHaveTextContent(/14 novembre 2026.*01:45/)
    expect(row).toHaveTextContent('Boutique Soa')
    expect(row).toHaveTextContent('Jean')
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('Retour confirmé')).not.toBeInTheDocument()
    fireEvent.click(pending)
    expect(screen.getByText('Aucun retour en attente')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })

  it('pagine côté API, repart à la première page après recherche et conserve les saisies de chaque onglet', async () => {
    const older = { ...completed, package: { ...completed.package, recipientName: 'Miora', packageId: 'p2' } }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(historyPage([completed], 0, 21))
      .mockResolvedValueOnce(historyPage([older], 1, 21))
      .mockResolvedValueOnce(historyPage([]))
      .mockResolvedValueOnce(historyPage([]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    await screen.findByText('Rakoto')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Jean' } })
    fireEvent.keyDown(screen.getByRole('tab', { name: 'En attente' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Historique' })).toHaveFocus()
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(await screen.findByText('21 colis')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page suivante' }))
    await screen.findByText('Miora')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/delivery-packages/returns/history?page=1&size=20', expect.anything())
    expect(screen.getByRole('button', { name: 'Page suivante' })).toBeDisabled()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Soa & Cie' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
    await screen.findByText('Aucun retour pour cette recherche')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/delivery-packages/returns/history?page=0&size=20&query=Soa+%26+Cie', expect.anything())
    fireEvent.click(screen.getByRole('tab', { name: 'En attente' }))
    expect(screen.getByRole('searchbox')).toHaveValue('Jean')
    expect(screen.getByRole('button', { name: /Retour effectué/ })).toBeEnabled()
    fireEvent.click(screen.getByRole('tab', { name: 'Historique' }))
    expect(screen.getByRole('searchbox')).toHaveValue('Soa & Cie')
    await screen.findByText('Aucun retour pour cette recherche')
  })

  it('isole une erreur d’historique et peut réessayer sans modifier les retours à traiter', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ message: 'Historique indisponible.' }, 503))
      .mockResolvedValueOnce(historyPage([]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    await screen.findByText('Rakoto')
    fireEvent.click(screen.getByRole('tab', { name: 'Historique' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Historique indisponible.')
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser les retours' }))
    await screen.findByText('Aucun retour confirmé')
    fireEvent.click(screen.getByRole('tab', { name: 'En attente' }))
    expect(screen.getByText('Rakoto')).toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method)).toBe(true)
  })

  it('affiche toutes les dates, le point de retrait et le livreur réel puis confirme uniquement le bon colis', async () => {
    const express: DatedOperationPackage = { serviceDate: '2026-11-18', package: {
      ...item.package, packageId: 'p2', requestKind: 'EXPRESS', recipientName: 'Miora', requestedDate: '2026-11-18',
      pickupContact: null, actualCourierName: null, actualCourierContact: null,
    } }
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item, express]))
      .mockResolvedValueOnce(response({ serviceDate: item.serviceDate }))
      .mockResolvedValueOnce(response([express]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    const rows = await screen.findAllByRole('article')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('12 novembre 2026')
    expect(rows[0]).toHaveTextContent('Portail bleu · Isoraka, Tana')
    expect(rows[0]).not.toHaveTextContent('Madagascar')
    expect(rows[0]).toHaveTextContent('038 14 152 16')
    expect(rows[0].querySelector('a[href="tel:0381415216"]')).toBeVisible()
    expect(rows[0]).toHaveTextContent('Jean')
    expect(rows[0]).not.toHaveTextContent('Hery')
    expect(rows[0]).toHaveTextContent('Commande refusée')
    expect(rows[1]).toHaveTextContent('18 novembre 2026 · Express')
    expect(rows[1]).toHaveTextContent('Hery')
    expect(rows[1]).toHaveTextContent('034 00 000 00')
    fireEvent.click(within(rows[0]).getByRole('button', { name: /Retour effectué/ }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Rakoto')
    expect(dialog).toHaveTextContent('Boutique Soa')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmer le retour' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Retour confirmé')
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-days/2026-11-12/packages/p1/return-completed',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ version: 7 }) }))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1))
    expect(screen.getByRole('article')).toHaveTextContent('Miora')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('recherche dans toutes les journées et permet de réafficher la liste complète', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([item]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    await screen.findByText('Rakoto')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  Andry & Soa  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
    expect(await screen.findByText('Aucun retour pour cette recherche')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/delivery-packages/returns?query=Andry%20%26%20Soa', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Voir tous les retours' }))
    expect(await screen.findByText('Rakoto')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/delivery-packages/returns', expect.anything())
  })

  it('ne confirme rien après annulation et garde la ligne si la version du colis a changé', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(response([item]))
      .mockResolvedValueOnce(response({ message: 'Le colis a été modifié entre-temps.' }, 409))
      .mockResolvedValueOnce(response([]))
    vi.stubGlobal('fetch', fetchMock)
    render(<AdminReturnsPanel accessToken="token" />)
    const action = await screen.findByRole('button', { name: /Retour effectué/ })
    fireEvent.click(action)
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(action)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer le retour' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Le colis a été modifié entre-temps.')
    expect(screen.getByRole('article')).toHaveTextContent('Rakoto')
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
    fireEvent.click(screen.getByRole('button', { name: 'Actualiser les retours' }))
    expect(await screen.findByText('Aucun retour en attente')).toBeInTheDocument()
  })
})
