import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { updateAdminPickupDetails, type DeliveryRequest } from '../../api/admin'
import { AdminPickupDetailsDialog } from './AdminPickupDetailsDialog'

vi.mock('../../api/admin', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../api/admin')>(), updateAdminPickupDetails: vi.fn(),
}))

const request = { id: 'request-1', version: 7, ownerDisplayName: 'Boutique Soa', pickup: { label: 'Boutique' },
  pickupTime: '08:30:00', pickupContact: '0381415216', pickupNote: 'Entrée côté cour' } as DeliveryRequest

describe('AdminPickupDetailsDialog', () => {
  afterEach(() => { cleanup(); vi.resetAllMocks() })

  it('modifie les consignes partagées sans modifier la demande ni créer de nouveaux colis', async () => {
    const onSaved = vi.fn()
    const onClose = vi.fn()
    vi.mocked(updateAdminPickupDetails).mockResolvedValue(request)
    render(<AdminPickupDetailsDialog request={request} accessToken="token" onSaved={onSaved} onClose={onClose} />)
    expect(screen.getByLabelText('Heure de récupération · facultatif')).toHaveValue('08:30')
    fireEvent.change(screen.getByLabelText('Heure de récupération · facultatif'), { target: { value: '09:45' } })
    fireEvent.change(screen.getByLabelText('Numéro à appeler au retrait · facultatif'), { target: { value: '0341679343' } })
    fireEvent.change(screen.getByLabelText('Note de récupération · facultatif'), { target: { value: ' Appeler la gardienne ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les consignes' }))
    await waitFor(() => expect(updateAdminPickupDetails).toHaveBeenCalledExactlyOnceWith('request-1', 7,
      { pickupTime: '09:45', pickupContact: '0341679343', pickupNote: 'Appeler la gardienne' }, 'token'))
    expect(onSaved).toHaveBeenCalledOnce()
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('permet d’effacer le numéro personnalisé pour revenir au contact du vendeur', async () => {
    vi.mocked(updateAdminPickupDetails).mockResolvedValue(request)
    render(<AdminPickupDetailsDialog request={request} accessToken="token" onSaved={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Numéro à appeler au retrait · facultatif'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les consignes' }))
    await waitFor(() => expect(updateAdminPickupDetails).toHaveBeenCalledWith('request-1', 7,
      expect.objectContaining({ pickupContact: undefined }), 'token'))
  })

  it('ne ferme pas le formulaire quand la journée ou le client a été clôturé entre temps', async () => {
    vi.mocked(updateAdminPickupDetails).mockRejectedValue(new Error('Ce client a déjà été clôturé.'))
    const onSaved = vi.fn()
    const onClose = vi.fn()
    render(<AdminPickupDetailsDialog request={request} accessToken="token" onSaved={onSaved} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les consignes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('client a déjà été clôturé')
    expect(onSaved).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('refuse un contact incomplet avant de contacter le serveur', () => {
    render(<AdminPickupDetailsDialog request={request} accessToken="token" onSaved={vi.fn()} onClose={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Numéro à appeler au retrait · facultatif'), { target: { value: '038' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les consignes' }))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(updateAdminPickupDetails).not.toHaveBeenCalled()
  })
})
