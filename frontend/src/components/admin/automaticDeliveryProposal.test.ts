import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfirmedLocation } from '../../api/admin'
import type { ManualDispatchDraft } from '../../api/manualDispatch'
import { calculateRoutingMatrix, type RoutingPoint } from '../../api/routing'
import { draftFixture } from './manualDispatch.fixtures'
import { automaticallyAssignPhase } from './manualDispatchAutomatic'
import { assignmentIds } from './manualDispatchLayout'
import { geographicAxis, geographicalCenter } from './manualDispatchGeography'

vi.mock('../../api/routing', () => ({ calculateRoutingMatrix: vi.fn() }))

function draftAt(destinations: ConfirmedLocation[], courierCount = 2): ManualDispatchDraft {
  const draft = draftFixture(), courier = draft.couriers[0], pkg = draft.packages[0]
  draft.step = 'DELIVERY'
  draft.couriers = Array.from({ length: courierCount }, (_, index) => ({ ...courier,
    courierId: `c${index + 1}`, name: `Livreur ${index + 1}`,
    departure: { latitude: -18.9 + index * .01, longitude: 47.5 },
  }))
  draft.packages = destinations.map((destination, index) => ({ ...pkg, packageId: `p${index + 1}`, destination }))
  draft.pickups = destinations.map((_, index) => ({ id: `r${index + 1}`, location: { latitude: -18.9, longitude: 47.5 }, packageIds: [`p${index + 1}`] }))
  draft.collections = draft.pickups.map((pickup, index) => ({ pickupId: pickup.id,
    courierId: draft.couriers[index % courierCount].courierId, order: Math.floor(index / courierCount) }))
  return draft
}

function matrix(points: RoutingPoint[]) {
  const distancesMeters = points.map((from) => points.map((to) => Math.hypot(
    from.latitude - to.latitude, from.longitude - to.longitude,
  ) * 111_195))
  return { pointCount: points.length, distancesMeters,
    durationsSeconds: distancesMeters.map((row) => row.map((distance) => distance / 5)) }
}

function partition(draft: ManualDispatchDraft) {
  return draft.couriers.map((courier) => assignmentIds(draft, 'DELIVERY', courier.courierId).sort())
    .filter((ids) => ids.length).sort((a, b) => a.join(',').localeCompare(b.join(',')))
}

function assertComplete(draft: ManualDispatchDraft, count: number, activeCouriers = Math.min(count, draft.couriers.length)) {
  expect(draft.deliveries).toHaveLength(count)
  expect(new Set(draft.deliveries.map((delivery) => delivery.packageId)).size).toBe(count)
  expect(new Set(draft.deliveries.map((delivery) => delivery.courierId)).size).toBe(activeCouriers)
  for (const courier of draft.couriers) {
    const orders = draft.deliveries.filter((delivery) => delivery.courierId === courier.courierId)
      .map((delivery) => delivery.order).sort((a, b) => a - b)
    expect(orders).toEqual(orders.map((_, index) => index))
  }
}

describe('proposition automatique des livraisons par proximité', () => {
  beforeEach(() => {
    vi.mocked(calculateRoutingMatrix).mockReset().mockImplementation(async (points) => matrix(points))
  })

  it('garde la même partition malgré le siège, les départs et les collecteurs différents', async () => {
    const draft = draftAt([{ latitude: .1, longitude: 0 }, { latitude: .101, longitude: 0 },
      { latitude: -.1, longitude: 0 }, { latitude: -.101, longitude: 0 }])
    const original = structuredClone(draft)
    const initial = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    const moved = structuredClone(draft)
    moved.hub = { latitude: 30, longitude: -70 }
    moved.couriers.forEach((courier, index) => { courier.departure = { latitude: 40 + index, longitude: 80 } })
    moved.pickups.forEach((pickup, index) => { pickup.location = { latitude: 60, longitude: 100 + index } })
    moved.collections = moved.collections.map((collection) => ({ ...collection,
      courierId: collection.courierId === 'c1' ? 'c2' : 'c1' }))
    const next = await automaticallyAssignPhase(moved, 'DELIVERY', 'token')
    expect(partition(initial)).toEqual([['p1', 'p2'], ['p3', 'p4']])
    expect(partition(next)).toEqual(partition(initial))
    expect(next.collections).toBe(moved.collections)
    expect(next.packages).toBe(moved.packages)
    expect(draft).toEqual(original)
    for (const [points] of vi.mocked(calculateRoutingMatrix).mock.calls) {
      expect(points).toHaveLength(4)
      expect(points.every((point) => Math.abs(point.latitude) < 1 && point.longitude === 0)).toBe(true)
    }
  })

  it('autorise les échanges et garde les voisins ensemble même à la frontière de deux axes', async () => {
    const draft = draftAt([{ latitude: .0101, longitude: .01 }, { latitude: .01, longitude: .0101 },
      { latitude: -.0101, longitude: -.01 }, { latitude: -.01, longitude: -.0101 }])
    const center = geographicalCenter(draft.packages.map((pkg) => ({ location: pkg.destination })))!
    expect(geographicAxis(draft.packages[0].destination, center)).toBe('Nord')
    expect(geographicAxis(draft.packages[1].destination, center)).toBe('Est')
    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    expect(partition(next)).toEqual([['p1', 'p2'], ['p3', 'p4']])
    expect(next.collections).toBe(draft.collections)
  })

  it('utilise tous les livreurs possibles y compris au-delà des cinq axes', async () => {
    const draft = draftAt(Array.from({ length: 14 }, (_, index) => ({ latitude: .01 + index * .001, longitude: .01 })), 7)
    assertComplete(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 14, 7)
  })

  it('laisse les livreurs surnuméraires sans colis plutôt que dupliquer des affectations', async () => {
    const draft = draftAt([{ latitude: 0, longitude: .01 }, { latitude: 0, longitude: .02 }], 8)
    assertComplete(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 2, 2)
  })

  it('respecte les distances orientées et choisit une route ouverte sans retour imposé', async () => {
    const draft = draftAt([{ latitude: 0, longitude: 0 }, { latitude: .01, longitude: 0 }, { latitude: .02, longitude: 0 }], 1)
    vi.mocked(calculateRoutingMatrix).mockImplementation(async (points) => ({ pointCount: points.length,
      distancesMeters: points.map((from) => points.map((to) => from.latitude === to.latitude ? 0
        : Math.abs(from.latitude - to.latitude - .01) < 1e-6 ? 10 : 1000)),
    }))
    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    expect(assignmentIds(next, 'DELIVERY', 'c1')).toEqual(['p3', 'p2', 'p1'])
    expect(next.hub).toBe(draft.hub)
  })

  it('refuse les destinations déconnectées sans modifier le brouillon si elles dépassent le nombre de routes', async () => {
    const draft = draftAt([{ latitude: 0, longitude: 0 }, { latitude: .01, longitude: 0 }, { latitude: .02, longitude: 0 }], 2)
    const original = structuredClone(draft)
    vi.mocked(calculateRoutingMatrix).mockImplementation(async (points) => ({ pointCount: points.length,
      distancesMeters: points.map((_, from) => points.map((__, to) => from === to ? 0 : null)),
    }))
    await expect(automaticallyAssignPhase(draft, 'DELIVERY', 'token')).rejects.toThrow()
    expect(draft).toEqual(original)
  })

  it('peut affecter une destination isolée par livreur sans inventer de liaison routière', async () => {
    const draft = draftAt([{ latitude: 0, longitude: 0 }, { latitude: .01, longitude: 0 }], 2)
    vi.mocked(calculateRoutingMatrix).mockImplementation(async (points) => ({ pointCount: points.length,
      distancesMeters: points.map((_, from) => points.map((__, to) => from === to ? 0 : null)),
    }))
    assertComplete(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 2)
  })

  it('laisse les affectations intactes lors d’une annulation de la requête', async () => {
    const draft = draftAt([{ latitude: 0, longitude: 0 }, { latitude: .01, longitude: 0 }], 1)
    draft.deliveries = [{ packageId: 'p2', courierId: 'c1', order: 0 }, { packageId: 'p1', courierId: 'c1', order: 1 }]
    const original = structuredClone(draft), controller = new AbortController()
    vi.mocked(calculateRoutingMatrix).mockImplementation(async (points, _token, signal) => {
      expect(signal).toBe(controller.signal)
      controller.abort()
      return matrix(points)
    })
    await expect(automaticallyAssignPhase(draft, 'DELIVERY', 'token', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(draft).toEqual(original)
  })

  it('ne bloque aucune affectation malgré des horaires impossibles et des poids excessifs', async () => {
    const draft = draftAt([{ latitude: .01, longitude: 0 }, { latitude: .02, longitude: 0 }, { latitude: .03, longitude: 0 }], 2)
    draft.couriers.forEach((courier) => { courier.maxWeightKg = .001; courier.departureAt = '2026-11-14T23:00:00+03:00' })
    draft.packages.forEach((pkg) => { pkg.effectiveWeightKg = 99999; pkg.desiredDeliveryTime = '00:01'; pkg.desiredDeliveryEndTime = '00:02'; pkg.deliveryTimePreference = 'CUSTOM' })
    assertComplete(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 3)
  })

  it('préfère le créneau le plus tôt lorsque les distances sont équivalentes', async () => {
    const draft = draftAt([{ latitude: .01, longitude: 0 }, { latitude: .01, longitude: 0 }], 1)
    Object.assign(draft.packages[0], { desiredDeliveryTime: '14:00', desiredDeliveryEndTime: '15:00', deliveryTimePreference: 'CUSTOM' })
    Object.assign(draft.packages[1], { desiredDeliveryTime: '07:00', desiredDeliveryEndTime: '08:00', deliveryTimePreference: 'CUSTOM' })
    expect(assignmentIds(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 'DELIVERY', 'c1')).toEqual(['p2', 'p1'])
    expect(calculateRoutingMatrix).not.toHaveBeenCalled()
  })

  it('respecte les préférences matin et soir sans rendre les heures obligatoires', async () => {
    const draft = draftAt([{ latitude: .01, longitude: 0 }, { latitude: .01, longitude: 0 }], 1)
    draft.packages[0].deliveryTimePreference = 'AFTERNOON'
    draft.packages[1].deliveryTimePreference = 'MORNING'
    expect(assignmentIds(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 'DELIVERY', 'c1')).toEqual(['p2', 'p1'])
  })

  it('interprète une fin de créneau après minuit comme le lendemain', async () => {
    const draft = draftAt([{ latitude: .01, longitude: 0 }, { latitude: .01, longitude: 0 }], 1)
    Object.assign(draft.packages[0], { desiredDeliveryTime: '23:30', desiredDeliveryEndTime: '00:30', deliveryTimePreference: 'CUSTOM' })
    Object.assign(draft.packages[1], { desiredDeliveryTime: '08:00', desiredDeliveryEndTime: '09:00', deliveryTimePreference: 'CUSTOM' })
    expect(assignmentIds(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 'DELIVERY', 'c1')).toEqual(['p2', 'p1'])
  })

  it.each([{ reverseLeg: 10_000, expected: ['p1', 'p2', 'p3'] }, { reverseLeg: 1020, expected: ['p3', 'p2', 'p1'] }])(
    'réserve les détours horaires aux petits écarts de distance (branche inverse à $reverseLeg mètres)',
    async ({ reverseLeg, expected }) => {
      const draft = draftAt([{ latitude: 0, longitude: 0 }, { latitude: .01, longitude: 0 }, { latitude: .02, longitude: 0 }], 1)
      Object.assign(draft.packages[0], { desiredDeliveryTime: '14:00', desiredDeliveryEndTime: '15:00', deliveryTimePreference: 'CUSTOM' })
      Object.assign(draft.packages[2], { desiredDeliveryTime: '07:00', desiredDeliveryEndTime: '08:00', deliveryTimePreference: 'CUSTOM' })
      vi.mocked(calculateRoutingMatrix).mockImplementation(async (points) => ({ pointCount: points.length,
        distancesMeters: points.map((from) => points.map((to) => from.latitude === to.latitude ? 0
          : Math.abs(to.latitude - from.latitude - .01) < 1e-6 ? 1000
            : Math.abs(from.latitude - to.latitude - .01) < 1e-6 ? reverseLeg : 100_000)),
      }))
      expect(assignmentIds(await automaticallyAssignPhase(draft, 'DELIVERY', 'token'), 'DELIVERY', 'c1')).toEqual(expected)
    },
  )

  it('termine une grande proposition avec 220 colis, tous les livreurs possibles et des ordres continus', async () => {
    const draft = draftAt(Array.from({ length: 220 }, (_, index) => ({
      latitude: -18.9 + Math.sin(index) * .05, longitude: 47.5 + Math.cos(index) * .05,
    })), 15)
    const original = structuredClone(draft), started = performance.now()
    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    assertComplete(next, 220, 15)
    expect(draft).toEqual(original)
    expect(performance.now() - started).toBeLessThan(20_000)
  }, 30_000)
})
