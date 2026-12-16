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

describe('Retours aux vendeurs', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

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
    expect(rows[0]).toHaveTextContent('0381415216')
    expect(rows[0]).toHaveTextContent('Jean')
    expect(rows[0]).not.toHaveTextContent('Hery')
    expect(rows[0]).toHaveTextContent('Commande refusée')
    expect(rows[1]).toHaveTextContent('18 novembre 2026 · Express')
    expect(rows[1]).toHaveTextContent('Hery')
    expect(rows[1]).toHaveTextContent('0340000000')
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
