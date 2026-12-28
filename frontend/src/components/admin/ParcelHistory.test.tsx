import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ParcelHistory } from './ParcelHistory'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('starts with all dates, combines pickup and date filters, and expands pickup notes', async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({
    items: [{ id: 'p1', serviceDate: '2024-09-01', createdAt: '2024-08-28T10:00:00Z', kind: 'EXPRESS',
      pickup: 'Analakely', pickupNote: 'Portail bleu', recipient: 'Jean', destination: 'Ivato', amount: 5000, status: 'DELIVERED' }],
    page: 0, size: 20, totalElements: 1, totalPages: 1,
  }))
  vi.stubGlobal('fetch', fetchMock)
  render(<ParcelHistory accessToken="test" />)
  fireEvent.click(await screen.findByText('Ivato', { selector: 'summary strong' }))
  expect(screen.getByText('Portail bleu')).toBeVisible()
  expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/delivery-packages/history?page=0&size=20')
  fireEvent.change(screen.getByLabelText('Lieu de retrait'), { target: { value: 'Analakely' } })
  fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2024-09-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher' }))
  await waitFor(() => expect(fetchMock.mock.calls[1][0]).toContain('from=2024-09-01&pickup=Analakely'))
})
