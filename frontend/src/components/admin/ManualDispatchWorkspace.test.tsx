import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearPendingDeliveryLoadEdits, ManualDispatchWorkspace, ManualDispatchReview } from './ManualDispatchWorkspace'
import { assignPoint, changeManualStep } from './manualDispatchLayout'
import { draftFixture } from './manualDispatch.fixtures'
import { finalizeManualDraft, getActiveManualDraft, saveManualDraft } from '../../api/manualDispatch'
import { automaticallyAssignPhase } from './manualDispatchAutomatic'

vi.mock('./ManualDispatchMap', () => ({ ManualDispatchMap: ({ onSelect }: { onSelect: (id: string) => void }) => <div>Carte de test<button type="button" onClick={() => onSelect('r1')}>Sélectionner le retrait sur la carte</button></div> }))
vi.mock('../LocationPicker', () => ({ LocationPicker: () => <div>Lieu de départ</div> }))
vi.mock('../../api/manualDispatch', () => ({
  saveManualDraft: vi.fn(), finalizeManualDraft: vi.fn(), cancelManualDraft: vi.fn(), getActiveManualDraft: vi.fn(),
}))
vi.mock('./manualDispatchAutomatic', () => ({ automaticallyAssignPhase: vi.fn() }))

function deliveryDraft() {
  return changeManualStep(assignPoint(assignPoint(draftFixture(), 'COLLECTION', 'r1', 'c1'), 'COLLECTION', 'r2', 'c2'), 'DELIVERY')
}

describe('espace de dispatch manuel', () => {
  beforeEach(() => {
    vi.mocked(saveManualDraft).mockImplementation(async (id, version, layout) => ({ ...draftFixture(), id, ...layout, version: version + 1 }))
    vi.mocked(finalizeManualDraft).mockResolvedValue({ plan: { id: 'plan' } } as Awaited<ReturnType<typeof finalizeManualDraft>>)
    vi.mocked(automaticallyAssignPhase).mockImplementation(async (draft, phase) => phase === 'COLLECTION'
      ? assignPoint(assignPoint(draft, phase, 'r1', 'c1'), phase, 'r2', 'c2')
      : assignPoint(draft, phase, 'p2', 'c2'))
  })
  afterEach(() => { cleanup(); clearPendingDeliveryLoadEdits('draft-1'); vi.useRealTimers(); vi.clearAllMocks(); vi.restoreAllMocks() })

  it('calcule les charges du mode automatique et permet de changer le type uniquement pour la journée', async () => {
    const draft = deliveryDraft()
    draft.deliveryAutomationMode = 'AUTOMATIC'
    draft.salariedDeliveryLoadPercent = 80; draft.reliefDeliveryLoadPercent = 20
    draft.couriers[0] = { ...draft.couriers[0], workType: 'SALARIED', deliveryLoadPercent: 40 }
    draft.couriers[1] = { ...draft.couriers[1], workType: 'RELIEF', deliveryLoadPercent: 20 }
    draft.couriers.push({ ...draft.couriers[0], courierId: 'c3', name: 'Lova' })
    const before = structuredClone(draft)
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.getByRole('button', { name: /^Automatique$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('40')
    fireEvent.click(within(screen.getByRole('group', { name: 'Type de Baptiste' })).getByRole('button', { name: 'Secours' }))
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('10')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('10')
    expect(screen.getByLabelText('Charge de Lova')).toHaveValue('80')
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith(draft.id, draft.version, expect.objectContaining({
      deliveryAutomationMode: 'AUTOMATIC', collections: before.collections, deliveries: before.deliveries,
      couriers: [expect.objectContaining({ courierId: 'c1', workType: 'RELIEF', deliveryLoadPercent: 10 }),
        expect.objectContaining({ courierId: 'c2', workType: 'RELIEF', deliveryLoadPercent: 10 }),
        expect.objectContaining({ courierId: 'c3', workType: 'SALARIED', deliveryLoadPercent: 80 })],
    }), 'token'))
    expect(draft).toEqual(before)
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
  })

  it('rétablit 100 % pour un seul groupe et passe en semi-auto sans bouger les colis', async () => {
    const draft = deliveryDraft()
    draft.deliveryAutomationMode = 'AUTOMATIC'
    draft.couriers.forEach((courier, index) => { courier.workType = index ? 'RELIEF' : 'SALARIED'; courier.deliveryLoadPercent = index ? 30 : 70 })
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Type de Jean' })).getByRole('button', { name: 'Salarié' }))
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('50')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('50')
    fireEvent.click(screen.getByRole('button', { name: 'Semi-auto' }))
    expect(screen.getByLabelText('Charge de Baptiste')).not.toHaveAttribute('readonly')
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '60' } })
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith(draft.id, draft.version, expect.objectContaining({
      deliveryAutomationMode: 'CUSTOM', deliveries: draft.deliveries,
      couriers: [expect.objectContaining({ deliveryLoadPercent: 60 }), expect.objectContaining({ deliveryLoadPercent: 40 })],
    }), 'token'))
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
  })

  it('permet de quitter une saisie semi-auto invalide pour revenir au calcul automatique', () => {
    const draft = deliveryDraft()
    draft.couriers[0].workType = 'SALARIED'; draft.couriers[1].workType = 'RELIEF'
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /^Automatique$/ }))
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('70')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('30')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled()
  })

  it('affiche des charges égales exactes pour les anciens brouillons sans les modifier à leur ouverture', () => {
    const draft = deliveryDraft()
    draft.couriers.push({ ...draft.couriers[0], courierId: 'c3', name: 'Lova' })
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('33.34')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('33.33')
    expect(screen.getByLabelText('Charge de Lova')).toHaveValue('33.33')
    expect(screen.getByText('Total : 100 %')).toBeInTheDocument()
    expect(screen.getAllByText('Environ 1 colis')).toHaveLength(3)
    expect(saveManualDraft).not.toHaveBeenCalled()
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
  })

  it('ne propose les charges que pour les livraisons et conserve le fonctionnement des récupérations', () => {
    render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.queryByRole('region', { name: 'Charge des livraisons' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Répartition automatique des récupérations' })).toBeEnabled()
  })

  it('enregistre une répartition valide sans modifier les affectations manuelles', async () => {
    const draft = deliveryDraft()
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '30' } })
    expect(within(container.querySelectorAll('.manual-lane')[0] as HTMLElement).getByText('2 colis')).toBeInTheDocument()
    expect(within(container.querySelectorAll('.manual-lane')[1] as HTMLElement).getByText('1 colis')).toBeInTheDocument()
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith(draft.id, draft.version, {
      step: 'DELIVERY', collections: draft.collections, deliveries: draft.deliveries,
      couriers: [{ ...draft.couriers[0], deliveryLoadPercent: 70 }, { ...draft.couriers[1], deliveryLoadPercent: 30 }],
    }, 'token'))
  })

  it('bloque navigation, fermeture, calcul et sauvegardes tant que le total est invalide, sans perdre la saisie', async () => {
    vi.useFakeTimers()
    const onClose = vi.fn()
    const { unmount } = render(<ManualDispatchWorkspace accessToken="token" draft={deliveryDraft()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} onClose={onClose} />)
    fireEvent.change(screen.getByLabelText('Heure de départ de Baptiste'), { target: { value: '07:30' } })
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Le total des charges doit être égal à 100 %.')
    expect(screen.getByRole('alert')).toHaveTextContent('Les modifications restent à l’écran')
    expect(screen.getByText('Total : 120 %')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Fermer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Retour' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Vérifier le dispatch' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Répartition automatique des livraisons' })).toBeDisabled()
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(saveManualDraft).not.toHaveBeenCalled()
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    expect(leave.defaultPrevented).toBe(true)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('70')
    expect(screen.getByLabelText('Heure de départ de Baptiste')).toHaveValue('07:30')
    unmount()
    expect(saveManualDraft).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('reprend la sauvegarde automatique après correction et conserve les autres modifications en attente', async () => {
    vi.useFakeTimers()
    render(<ManualDispatchWorkspace accessToken="token" draft={deliveryDraft()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Heure de départ de Baptiste'), { target: { value: '07:30' } })
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(saveManualDraft).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '30' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(saveManualDraft).toHaveBeenCalledWith('draft-1', 0, expect.objectContaining({
      couriers: [expect.objectContaining({ courierId: 'c1', deliveryLoadPercent: 70, departureAt: '2026-11-14T07:30:00+03:00' }),
        expect.objectContaining({ courierId: 'c2', deliveryLoadPercent: 30 })],
    }), 'token')
  })

  it('restaure la saisie incomplète et les autres modifications après un passage dans un autre onglet', async () => {
    const props = { accessToken: 'token', onDraftChange: vi.fn(), onFinalized: vi.fn(), onCancelled: vi.fn() }
    const first = render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    fireEvent.change(screen.getByLabelText('Heure de départ de Baptiste'), { target: { value: '07:45' } })
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    first.unmount()
    expect(saveManualDraft).not.toHaveBeenCalled()
    render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('70')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('50')
    expect(screen.getByLabelText('Heure de départ de Baptiste')).toHaveValue('07:45')
    expect(screen.getByRole('alert')).toHaveTextContent('Le total des charges doit être égal à 100 %.')
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith('draft-1', 0, expect.objectContaining({
      couriers: [expect.objectContaining({ courierId: 'c1', deliveryLoadPercent: 70, departureAt: '2026-11-14T07:45:00+03:00' }),
        expect.objectContaining({ courierId: 'c2', deliveryLoadPercent: 30 })],
    }), 'token'))
  })

  it('abandonne le cache local lorsqu’une nouvelle version serveur remplace le brouillon', () => {
    const props = { accessToken: 'token', onDraftChange: vi.fn(), onFinalized: vi.fn(), onCancelled: vi.fn() }
    const first = render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    first.unmount()
    const newer = deliveryDraft()
    newer.version = 1
    newer.couriers = newer.couriers.map((courier, index) => ({ ...courier, deliveryLoadPercent: index ? 75 : 25 }))
    const second = render(<ManualDispatchWorkspace {...props} draft={newer} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('25')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('75')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    second.unmount()
    render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('50')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('efface la saisie temporaire dès que les charges deviennent valides', () => {
    const props = { accessToken: 'token', onDraftChange: vi.fn(), onFinalized: vi.fn(), onCancelled: vi.fn() }
    const first = render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '30' } })
    first.unmount()
    expect(saveManualDraft).toHaveBeenCalledTimes(1)
    render(<ManualDispatchWorkspace {...props} draft={deliveryDraft()} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('50')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reprend les charges enregistrées et accepte une saisie décimale avec virgule', async () => {
    const draft = deliveryDraft()
    draft.couriers = draft.couriers.map((courier, index) => ({ ...courier, deliveryLoadPercent: index ? 30 : 70 }))
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('70')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('30')
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '66,67' } })
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '33,33' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith('draft-1', 0, expect.objectContaining({
      couriers: [expect.objectContaining({ deliveryLoadPercent: 66.67 }), expect.objectContaining({ deliveryLoadPercent: 33.33 })],
    }), 'token'))
  })

  it('remplace aussi la saisie des charges lors du rechargement après un conflit', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(saveManualDraft).mockRejectedValueOnce(new Error('Rechargez le brouillon avant de continuer.'))
    const newer = deliveryDraft()
    newer.version = 4
    newer.couriers = newer.couriers.map((courier, index) => ({ ...courier, deliveryLoadPercent: index ? 60 : 40 }))
    vi.mocked(getActiveManualDraft).mockResolvedValueOnce(newer)
    render(<ManualDispatchWorkspace accessToken="token" draft={deliveryDraft()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '70' } })
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Rechargez le brouillon')
    fireEvent.click(screen.getByRole('button', { name: 'Recharger le brouillon' }))
    await waitFor(() => expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('40'))
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('60')
    expect(screen.getByText('Total : 100 %')).toBeInTheDocument()
  })

  it.each(['', '0', '-1', '100.001', 'abc'])('garde une charge invalide « %s » à l’écran sans l’envoyer', (value) => {
    render(<ManualDispatchWorkspace accessToken="token" draft={deliveryDraft()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value } })
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue(value)
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Répartition automatique des livraisons' })).toBeDisabled()
    expect(saveManualDraft).not.toHaveBeenCalled()
  })

  it('rétablit des charges égales sans générer de nouvelle affectation', () => {
    render(<ManualDispatchWorkspace accessToken="token" draft={deliveryDraft()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Répartir également' }))
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('50')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('50')
    expect(screen.getByText('Total : 100 %')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
  })

  it('transmet les charges à la proposition puis annule uniquement ses affectations', async () => {
    const draft = deliveryDraft()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Charge de Baptiste'), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText('Charge de Jean'), { target: { value: '80' } })
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des livraisons' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la proposition' })).toBeEnabled())
    expect(automaticallyAssignPhase).toHaveBeenCalledWith(expect.objectContaining({
      couriers: [expect.objectContaining({ deliveryLoadPercent: 20 }), expect.objectContaining({ deliveryLoadPercent: 80 })],
    }), 'DELIVERY', 'token', expect.any(AbortSignal))
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la proposition' }))
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('20')
    expect(screen.getByLabelText('Charge de Jean')).toHaveValue('80')
    expect(within(container.querySelectorAll('.manual-lane')[0] as HTMLElement).getByText('Destinataire 2')).toBeInTheDocument()
    fireEvent.drop(container.querySelectorAll('.manual-lane')[1], { dataTransfer: { getData: () => 'package:p2' } })
    expect(within(container.querySelectorAll('.manual-lane')[1] as HTMLElement).getByText('Destinataire 2')).toBeInTheDocument()
    expect(screen.getByLabelText('Charge de Baptiste')).toHaveValue('20')
  })

  it('reprend la carte blanche commune aux autres onglets administrateur', () => {
    render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const panel = screen.getByRole('region', { name: 'Organiser la journée' })
    expect(panel).toHaveClass('admin-panel', 'manual-workspace')
    expect(panel.querySelector('.admin-panel')).toBeNull()
    expect(within(panel).getByRole('navigation', { name: 'Étapes du dispatch' })).toBeInTheDocument()
  })

  it('ouvre directement les livraisons sans étape de récupération pour un nouvel inventaire', () => {
    const initial = draftFixture()
    const parcel = { ...initial.packages[0], heldByCourierId: 'c2' }
    const draft = { ...initial, step: 'DELIVERY' as const, packages: [parcel], pickups: [],
      deliveries: [{ packageId: parcel.packageId, courierId: 'c2', order: 0 }] }
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Récupérations/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retour' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Vérification/ })).toBeEnabled()
  })

  it('montre le stock déjà détenu sans récupération et initialise la livraison chez le détenteur', () => {
    const initial = draftFixture()
    const draft = { ...initial, packages: [{ ...initial.packages[0], heldByCourierId: 'c2' }], pickups: [] }
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.getByText('Colis déjà chez les livreurs · aucune récupération à refaire')).toBeInTheDocument()
    expect(screen.getByText('Boutique · déjà en possession')).toBeInTheDocument()
    expect(container.querySelectorAll('.manual-pool .manual-card')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Répartir les colis' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Répartir les colis' }))
    const lane = container.querySelectorAll('.manual-lane')[1] as HTMLElement
    expect(within(lane).getByText('Déjà chez Jean')).toBeInTheDocument()
    expect(within(lane).getByText('1 colis')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vérifier le dispatch' })).toBeEnabled()
  })

  it('bloque la suite avant affectation de toutes les récupérations', () => {
    render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Répartir les colis' })).toBeDisabled()
    expect(screen.getByText('2 à affecter')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Carte' }))
    expect(screen.getByText('Carte de test')).toBeInTheDocument()
  })

  it('conserve la saisie horaire native et enregistre uniquement le départ du livreur concerné', async () => {
    const draft = draftFixture()
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const input = screen.getByLabelText('Heure de départ de Baptiste')
    expect(input).toHaveAttribute('type', 'time')
    expect(input).toHaveAttribute('step', '60')
    expect(input.closest('.manual-departure-time')).not.toBeNull()
    fireEvent.change(input, { target: { value: '07:45' } })
    expect(screen.getByLabelText('Heure de départ de Jean')).toHaveValue('06:00')
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(saveManualDraft).toHaveBeenCalledWith(draft.id, draft.version, {
      step: draft.step, collections: draft.collections, deliveries: draft.deliveries,
      couriers: [{ ...draft.couriers[0], departureAt: '2026-11-14T07:45:00+03:00' }, draft.couriers[1]],
    }, 'token'))
  })

  it('affecte par glisser-déposer et initialise les colis chez leur collecteur', async () => {
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const lanes = container.querySelectorAll('.manual-lane')
    fireEvent.drop(lanes[0], { dataTransfer: { getData: () => 'pickup:r1' } })
    fireEvent.drop(lanes[1], { dataTransfer: { getData: () => 'pickup:r2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Répartir les colis' }))
    expect(screen.getByText('Colis récupérés par livreur')).toBeInTheDocument()
    expect(within(container.querySelectorAll('.manual-lane')[0] as HTMLElement).getByText('2 colis')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Vérifier le dispatch' }))
    fireEvent.click(screen.getByRole('button', { name: 'Valider le dispatch' }))
    await waitFor(() => expect(finalizeManualDraft).toHaveBeenCalledWith('draft-1', 1, 'token'))
    expect(saveManualDraft).toHaveBeenCalledWith('draft-1', 0, expect.objectContaining({ step: 'REVIEW' }), 'token')
  })

  it('affiche un transfert sans rendez-vous ou horaire inventé au siège', () => {
    let draft = assignPoint(draftFixture(), 'COLLECTION', 'r1', 'c1')
    draft = assignPoint(draft, 'COLLECTION', 'r2', 'c2')
    draft = changeManualStep(draft, 'DELIVERY')
    draft = assignPoint(draft, 'DELIVERY', 'p1', 'c2')
    render(<ManualDispatchReview draft={draft} />)
    expect(screen.getByText('Baptiste → Jean')).toBeInTheDocument()
    expect(screen.queryByText(/Rendez-vous au siège/)).not.toBeInTheDocument()
    expect(screen.queryByText(/distance/i)).not.toBeInTheDocument()
  })

  it('donne le vendeur une seule fois pour le retrait, pas pour chacun de ses colis', () => {
    const draft = draftFixture()
    draft.pickups[0].location = { ...draft.pickups[0].location, label: 'Magasin de départ', destinationQuery: 'Analakely, Antananarivo, Analamanga, Madagascar' }
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const card = container.querySelector('.manual-pool .manual-card') as HTMLElement
    expect(within(card).getByText('Magasin de départ')).toBeInTheDocument()
    expect(within(card).getByText('Analakely, Antananarivo')).toBeInTheDocument()
    expect(within(card).getByText('2 colis · Boutique')).toBeInTheDocument()
    fireEvent.click(card.querySelector('.manual-card__main')!)
    const details = card.querySelector('.manual-card__details') as HTMLElement
    expect(within(details).getByText('Destinataire 1')).toBeInTheDocument()
    expect(within(details).queryByText(/Boutique/)).not.toBeInTheDocument()
    expect(card.textContent).not.toContain('Analamanga')
    expect(card.title).not.toContain('Madagascar')
  })

  it('ne développe pas les détails des colis dans le résumé du retrait sur la carte', () => {
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Carte' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sélectionner le retrait sur la carte' }))
    const pool = container.querySelector('.manual-pool') as HTMLElement
    expect(within(pool).getByText('2 colis · Boutique')).toBeInTheDocument()
    expect(within(pool).queryByText('Destinataire 1')).not.toBeInTheDocument()
    expect(pool.querySelector('.manual-card__details')).not.toBeInTheDocument()
    fireEvent.click(pool.querySelector('.manual-card__main')!)
    expect(pool.querySelector('.manual-card__details')).not.toBeInTheDocument()
  })

  it('affiche le vendeur sur chaque colis pendant la répartition des livraisons', () => {
    let draft = assignPoint(draftFixture(), 'COLLECTION', 'r1', 'c1')
    draft = assignPoint(draft, 'COLLECTION', 'r2', 'c2')
    draft = changeManualStep(draft, 'DELIVERY')
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const cards = container.querySelectorAll('.manual-pool .manual-card')
    expect(cards).toHaveLength(3)
    cards.forEach((card) => expect(within(card as HTMLElement).getByText('Boutique')).toBeInTheDocument())
  })

  it('propose seulement les récupérations sans avancer ni finaliser et permet d’annuler', async () => {
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des récupérations' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la proposition' })).toBeEnabled())
    expect(automaticallyAssignPhase).toHaveBeenCalledWith(expect.objectContaining({ step: 'COLLECTION', deliveries: [] }), 'COLLECTION', 'token', expect.any(AbortSignal))
    expect(screen.getByRole('button', { name: 'Répartir les colis' })).toBeEnabled()
    expect(screen.queryByText('Colis récupérés par livreur')).not.toBeInTheDocument()
    expect(finalizeManualDraft).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la proposition' }))
    expect(screen.getByRole('button', { name: 'Répartir les colis' })).toBeDisabled()
    expect(container.querySelectorAll('.manual-lane .manual-card')).toHaveLength(0)
  })

  it('demande confirmation avant de remplacer une affectation manuelle', async () => {
    const draft = assignPoint(draftFixture(), 'COLLECTION', 'r1', 'c2')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des récupérations' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('livraisons resteront inchangées'))
    expect(automaticallyAssignPhase).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Annuler la proposition' })).not.toBeInTheDocument()
  })

  it('restaure exactement les affectations remplacées et conserve les récupérations en livraison', async () => {
    let draft = assignPoint(assignPoint(draftFixture(), 'COLLECTION', 'r1', 'c1'), 'COLLECTION', 'r2', 'c2')
    draft = changeManualStep(draft, 'DELIVERY')
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des livraisons' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la proposition' })).toBeEnabled())
    expect(within(container.querySelectorAll('.manual-lane')[1] as HTMLElement).getByText('Destinataire 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la proposition' }))
    expect(within(container.querySelectorAll('.manual-lane')[0] as HTMLElement).getByText('Destinataire 2')).toBeInTheDocument()
    expect(within(container.querySelectorAll('.manual-lane')[1] as HTMLElement).queryByText('Destinataire 2')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vérifier le dispatch' })).toBeEnabled()
  })

  it('préserve les retouches manuelles après une proposition', async () => {
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des récupérations' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la proposition' })).toBeEnabled())
    fireEvent.drop(container.querySelectorAll('.manual-lane')[1], { dataTransfer: { getData: () => 'pickup:r1' } })
    expect(screen.queryByRole('button', { name: 'Annuler la proposition' })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.manual-lane')[1].querySelectorAll('.manual-card')).toHaveLength(2)
  })

  it('ne bloque jamais le manuel si le calcul échoue', async () => {
    vi.mocked(automaticallyAssignPhase).mockRejectedValueOnce(new Error('Service routier indisponible'))
    const { container } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Répartition automatique des récupérations' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Service routier indisponible')
    expect(screen.getByRole('button', { name: 'Répartition automatique des récupérations' })).toBeEnabled()
    fireEvent.drop(container.querySelectorAll('.manual-lane')[0], { dataTransfer: { getData: () => 'pickup:r1' } })
    expect(container.querySelectorAll('.manual-lane')[0].querySelector('.manual-card')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('ignore le double clic, bloque les modifications concurrentes et annule le calcul au démontage', async () => {
    vi.mocked(automaticallyAssignPhase).mockImplementationOnce(() => new Promise(() => {}))
    const { unmount } = render(<ManualDispatchWorkspace accessToken="token" draft={draftFixture()} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Répartition automatique des récupérations' })
    fireEvent.click(button); fireEvent.click(button)
    expect(automaticallyAssignPhase).toHaveBeenCalledTimes(1)
    expect(button).toBeDisabled()
    expect(screen.getByLabelText('Heure de départ de Baptiste')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Répartir les colis' })).toBeDisabled()
    const signal = vi.mocked(automaticallyAssignPhase).mock.calls[0][3]!
    unmount()
    expect(signal.aborted).toBe(true)
  })

  it('ne propose pas d’automatisation dans la vérification finale', () => {
    const draft = { ...draftFixture(), step: 'REVIEW' as const }
    render(<ManualDispatchWorkspace accessToken="token" draft={draft} onDraftChange={vi.fn()} onFinalized={vi.fn()} onCancelled={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Répartition automatique/ })).not.toBeInTheDocument()
  })
})
