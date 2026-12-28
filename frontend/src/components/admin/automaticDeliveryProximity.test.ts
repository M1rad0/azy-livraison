import { expect, it, vi } from 'vitest'
import { calculateRoutingMatrix } from '../../api/routing'
import { automaticallyAssignPhase } from './manualDispatchAutomatic'
import { draftFixture } from './manualDispatch.fixtures'
import { assignmentIds } from './manualDispatchLayout'

vi.mock('../../api/routing', () => ({ calculateRoutingMatrix: vi.fn() }))

// Synthetic local grid in km, not geocoded addresses or measured road lengths.
async function propose(stops: [string, number, number][]) {
  const draft = draftFixture()
  draft.step = 'DELIVERY'
  draft.couriers.forEach((courier) => { courier.deliveryLoadPercent = 50 })
  draft.packages = stops.map(([label, x, y], i) => ({
    ...draft.packages[0], packageId: String(i).padStart(2, '0'),
    destination: { label, latitude: -18.91 + y / 110, longitude: 47.52 + x / 105 },
  }))
  draft.pickups.forEach((pickup, i) => {
    pickup.packageIds = draft.packages.slice(i * 6, (i + 1) * 6).map((item) => item.packageId)
  })
  draft.collections = draft.pickups.map((p, i) => ({ pickupId: p.id, courierId: draft.couriers[i].courierId, order: 0 }))
  vi.mocked(calculateRoutingMatrix).mockImplementationOnce(async (points) => ({
    pointCount: points.length,
    distancesMeters: points.map((a) => points.map((b) => Math.round(1000 * Math.hypot(
      (a.latitude - b.latitude) * 110, (a.longitude - b.longitude) * 105)))),
  }))
  const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'fixture')
  const routes = draft.couriers.map((c) => assignmentIds(next, 'DELIVERY', c.courierId).map((id) => stops[Number(id)][0]))
  return routes
}

it('ne coupe pas deux groupes de 5 et 7 pour une égalité qui coûte 15 % de route en plus', async () => {
  // Ten 1 km links vs nine 1 km links and the 2.5 km bridge.
  const routes = await propose(Array.from({ length: 12 }, (_, i) => [i < 5 ? 'Ouest' : 'Est', i < 5 ? i : i + 1.5, 0]))
  expect(routes.map((r) => r.length).sort()).toEqual([5, 7])
  expect(routes.every((r) => new Set(r).size === 1)).toBe(true)
})

it.each([false, true])('sépare le nord-ouest du sud sur douze colis (ordre inversé : %s)', async (reverse) => {
  const stops: [string, number, number][] = [
    ['Analamahitsy', 2, 5], ['Amparibe', 1, -1], ['Ankorondrano', 0, 3],
    ['Tanjombato', 0, -6], ['Ivato', -4, 12], ['Andoharanofotsy', 1, -9],
    ['Ampefiloha', -1, 0], ['Talatamaty', -7, 9], ['Atanimena', 0, 1],
    ['Atanimena', 0, 1], ['Ambotrimanjaka', -8, 6], ['Itôsy', -6, 0],
  ]
  const routes = await propose(reverse ? stops.reverse() : stops)
  const northWest = routes.find((r) => r.includes('Talatamaty'))
  expect(northWest).toEqual(expect.arrayContaining(['Ivato', 'Ambotrimanjaka']))
  expect(northWest).not.toContain('Andoharanofotsy')
  expect(northWest).not.toContain('Tanjombato')
  expect(routes.some((r) => r.filter((name) => name === 'Atanimena').length === 2)).toBe(true)
  expect(routes.flat()).toHaveLength(12)
})
