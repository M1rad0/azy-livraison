import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParcelHistory } from './ParcelHistory'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('loads custody only when requested and distinguishes the collector from the current courier', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({
      items: [{ id: 'p3', serviceDate: '2024-09-02', createdAt: '2024-09-01T10:00:00Z', kind: 'NORMAL',
        pickup: 'Analakely', destination: 'Ivato', amount: 5000, status: 'AWAITING_DELIVERY' }],
      page: 0, size: 20, totalElements: 1, totalPages: 1,
    }))
    .mockResolvedValueOnce(Response.json({
      collector: 'Jean', holder: 'Rado', collectedAt: '2024-09-02T08:00:00Z',
      events: [{ type: 'PARCEL_COLLECTED', occurredAt: '2024-09-02T08:00:00Z',
        recordedAt: '2024-09-02T09:00:00Z', actor: 'Mirado', fromStatus: 'PENDING', toStatus: 'AWAITING_DELIVERY' }],
    }))
  vi.stubGlobal('fetch', fetchMock)
  render(<ParcelHistory accessToken="test" />)
  fireEvent.click(await screen.findByText('Ivato', { selector: 'summary strong' }))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Voir la chronologie' }))
  expect(await screen.findByText('Récupération validée')).toBeVisible()
  expect(fetchMock.mock.calls[1][0]).toBe('/api/admin/delivery-packages/p3/timeline')
  expect(screen.getByText('Jean')).toBeVisible()
  expect(screen.getByText('Rado')).toBeVisible()
  expect(screen.getByText(/Mirado/)).toHaveTextContent('Saisi le')
})

it('starts with all dates, combines pickup and date filters, and expands pickup notes', async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({
    items: [{ id: 'p1', serviceDate: '2024-09-01', createdAt: '2024-08-28T10:00:00Z', kind: 'EXPRESS',
      pickup: 'Analakely', pickupNote: 'Portail bleu', recipient: 'Jean', destination: 'Ivato', amount: 5000, status: 'DELIVERED' }],
    page: 0, size: 20, totalElements: 1, totalPages: 1,
  }))
  vi.stubGlobal('fetch', fetchMock)
  render(<ParcelHistory accessToken="test" />)
  fireEvent.click(await screen.findByText('Ivato', { selector: 'summary strong' }))
  expect(screen.getByText('Express', { selector: 'summary .admin-chip' })).toHaveClass('is-express')
  expect(screen.getByText('Livré', { selector: 'summary .admin-outcome-chip' })).toHaveClass('is-delivered')
  expect(screen.getByText('Portail bleu')).toBeVisible()
  expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/delivery-packages/history?page=0&size=20')
  fireEvent.change(screen.getByLabelText('Lieu de retrait'), { target: { value: 'Analakely' } })
  fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2024-09-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
  await waitFor(() => expect(fetchMock.mock.calls[1][0]).toContain('from=2024-09-01&pickup=Analakely'))
})

it('shows the normal service and a completed return separately from the courier name', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    items: [{ id: 'p2', serviceDate: '2024-09-02', createdAt: '2024-09-01T10:00:00Z', kind: 'NORMAL',
      pickup: 'Analakely', recipient: 'Jean', destination: 'Ivato', amount: 5000, status: 'RETURNED', courier: 'Baptiste' }],
    page: 0, size: 20, totalElements: 1, totalPages: 1,
  })))
  render(<ParcelHistory accessToken="test" />)
  expect(await screen.findByText('Normale', { selector: 'summary .admin-chip' })).toHaveClass('is-normal')
  expect(screen.getByText('Rendu au vendeur', { selector: 'summary .admin-outcome-chip' })).toHaveClass('is-returned')
  expect(screen.getByText('Baptiste')).toBeVisible()
})

it('keeps applied courier and states while paging, then clears all filters', async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({
    items: [], page: 0, size: 20, totalElements: 24, totalPages: 2,
  }))
  vi.stubGlobal('fetch', fetchMock)
  render(<ParcelHistory accessToken="test" />)
  await screen.findByText('1–20 sur 24')
  const courier = screen.getByLabelText('Livreur')
  fireEvent.change(courier, { target: { value: '  Jean Paul ' } })
  const toggle = screen.getByRole('button', { name: 'États · Tous', expanded: false })
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  fireEvent.click(toggle)
  expect(screen.getAllByRole('checkbox')).toHaveLength(11)
  fireEvent.click(screen.getByLabelText('Livré'))
  fireEvent.click(screen.getByLabelText('Reporté'))
  expect(toggle).toHaveTextContent('États · 2')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(screen.getByLabelText('Reporté'), { key: 'Escape' })
  expect(toggle).toHaveFocus()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(toggle)
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  fireEvent.pointerDown(courier)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
  const url = (page: number) => '/api/admin/delivery-packages/history?page=' + page + '&size=20'
  const selected = '&courier=Jean+Paul&status=DELIVERED&status=POSTPONED'
  await waitFor(() => expect(fetchMock.mock.calls[1][0]).toBe(url(0) + selected))
  fireEvent.click(toggle)
  fireEvent.click(screen.getByLabelText('Reporté'))
  fireEvent.click(toggle)
  const next = screen.getByRole('button', { name: 'Page suivante' })
  await waitFor(() => expect(next).toBeEnabled())
  fireEvent.click(next)
  await waitFor(() => expect(fetchMock.mock.calls[2][0]).toBe(url(1) + selected))
  fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser' }))
  await waitFor(() => expect(fetchMock.mock.calls[3][0]).toBe(url(0)))
  expect(courier).toHaveValue('')
  expect(toggle).toHaveTextContent('États · Tous')
  fireEvent.click(toggle)
  expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0)
})
