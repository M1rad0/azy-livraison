import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CollectionBoard } from '../../api/admin'
import { AdminCollectionsPanel } from './AdminCollectionsPanel'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const date = '2024-09-01'
const base = { seller: 'Boutique', pickup: 'Analakely', requestId: 'r1', version: 2, editable: true }
const board: CollectionBoard = {
  date, locked: false, period: { revision: 2, closed: false },
  parcels: [
    { ...base, id: 'a', recipient: 'Soa', destination: 'Ivato' },
    { ...base, id: 'b', recipient: 'Lova', destination: 'Talatamaty' },
    { ...base, id: 'c', recipient: 'Fara', destination: 'Itaosy', holderId: 'courier', holder: 'Rado' },
  ],
}

function start(data = board) {
  const fetchMock = vi.fn().mockImplementation(async (_url: string, init: RequestInit) =>
    init.method ? new Response(null, { status: 204 }) : Response.json(data))
  vi.stubGlobal('fetch', fetchMock)
  render(<AdminCollectionsPanel accessToken="token" date={date}
    couriers={[{ id: 'courier', name: 'Rado', active: true }, { id: 'other', name: 'Jean', active: false }]}
    onDateChange={vi.fn()} onChanged={vi.fn()} onDispatch={vi.fn()} />)
  return fetchMock
}

it('valide un retrait partiel en heure malgache sans inclure les colis déjà détenus', async () => {
  const fetchMock = start()
  fireEvent.click(await screen.findByText('Tout sélectionner'))
  fireEvent.click(screen.getByLabelText(/Sélectionner Lova/))
  fireEvent.click(screen.getByRole('button', { name: 'Valider la récupération' }))
  const modal = within(screen.getByRole('dialog'))
  const confirm = modal.getByRole('button', { name: 'Valider la récupération' })
  fireEvent.focus(modal.getByRole('combobox'))
  expect(modal.queryByText('Jean')).toBeNull()
  fireEvent.mouseDown(modal.getByText('Rado'))
  expect(confirm).toBeDisabled()
  fireEvent.change(modal.getByLabelText('Heure de récupération'), { target: { value: '08:15' } })
  fireEvent.click(confirm)
  expect(await screen.findByText(/Récupération enregistrée/)).toBeVisible()
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    action: 'COLLECT', date, courierId: 'courier', collectedAt: '2024-09-01T05:15:00.000Z',
    items: [{ packageId: 'a', version: 2 }],
  })
})

it('conserve les détenteurs historiques dans l’inventaire sans inventer de récupération modifiable', async () => {
  start()
  fireEvent.click(await screen.findByRole('button', { name: 'Par livreur · 1' }))
  expect(screen.getByText('Rado')).toBeVisible()
  expect(screen.queryByText('Corriger')).toBeNull()
  expect(screen.queryByText('Annuler la récupération')).toBeNull()
})

it('corrige le livreur sans écraser l’heure si le champ est laissé vide', async () => {
  const fetchMock = start({ ...board, parcels: [{ ...board.parcels[2], holderId: 'other',
    holder: 'Jean', collectedAt: '2024-09-01T05:30:00Z' }] })
  fireEvent.click(await screen.findByText('Corriger'))
  const modal = within(screen.getByRole('dialog'))
  const input = modal.getByRole('combobox')
  fireEvent.change(input, { target: { value: 'Rado' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(modal.getByRole('button', { name: 'Corriger la récupération' }))
  expect(await screen.findByText('Modification enregistrée.')).toBeVisible()
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    action: 'CORRECT', date, courierId: 'courier', items: [{ packageId: 'c', version: 2 }],
  })
})

it('ne propose plus de changement après le dispatch', async () => {
  start({ ...board, locked: true })
  expect(await screen.findByText(/Journée verrouillée/)).toBeVisible()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.queryByText('Terminer les récupérations')).toBeNull()
})

it('confirme la fermeture avec tous les colis restants même après une recherche', async () => {
  const fetchMock = start()
  fireEvent.change(await screen.findByLabelText('Filtrer les récupérations'), { target: { value: 'Ivato' } })
  fireEvent.click(screen.getByText('Terminer les récupérations'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Terminer les récupérations' }))
  expect(await screen.findByText('Modification enregistrée.')).toBeVisible()
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ date, revision: 2, closed: true,
    remaining: [{ packageId: 'a', version: 2 }, { packageId: 'b', version: 2 }] })
})

it('sépare les colis non récupérés et propose de les traiter avant le dispatch', async () => {
  start({ ...board, period: { closed: true, revision: 3 } })
  expect(await screen.findByText('Non récupérés · 2')).toBeVisible()
  expect(screen.getAllByText('Reprogrammer')).toHaveLength(2)
  expect(screen.getAllByText('Annuler le colis')).toHaveLength(2)
  expect(screen.queryByText('Passer au dispatch')).toBeNull()
  expect(screen.queryByText('Valider la récupération')).toBeNull()
})
