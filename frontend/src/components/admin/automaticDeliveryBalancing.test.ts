import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManualDispatchDraft } from '../../api/manualDispatch'
import { calculateRoutingMatrix, type RoutingPoint } from '../../api/routing'
import roadFixture from './__fixtures__/thirtyParcelRoads.json'
import { draftFixture } from './manualDispatch.fixtures'
import { automaticallyAssignPhase } from './manualDispatchAutomatic'
import { assignmentIds } from './manualDispatchLayout'

vi.mock('../../api/routing', () => ({ calculateRoutingMatrix: vi.fn() }))

const GEOGRAPHIC_BASELINE_METRES = 25_155.3
const DISTANCE_LIMIT_METRES = GEOGRAPHIC_BASELINE_METRES * 1.20

// Captured from the local Madagascar OSRM graph: this regression deliberately
// keeps real, directed road distances, not straight-line approximations. Running
// it never needs Docker, a database, a routing service or internet access.
function thirtyParcelDraft(): ManualDispatchDraft {
  const base = draftFixture()
  const packages = roadFixture.points.map((destination, index) => ({
    ...base.packages[0], packageId: `p${String(index + 1).padStart(2, '0')}`, destination,
  }))
  return { ...base, step: 'DELIVERY', serviceDate: '2026-12-14', packages,
    couriers: [33.34, 33.33, 33.33].map((deliveryLoadPercent, index) => ({
      ...base.couriers[0], courierId: `c${index + 1}`, name: `Livreur ${index + 1}`, deliveryLoadPercent,
    })),
    pickups: [{ id: 'r1', location: base.hub, packageIds: packages.map((pkg) => pkg.packageId) }],
    collections: [{ pickupId: 'r1', courierId: 'c3', order: 0 }], deliveries: [],
  }
}

function coordinateKey(point: Pick<RoutingPoint, 'latitude' | 'longitude'>) {
  return `${point.latitude},${point.longitude}`
}

function capturedMatrix(points: RoutingPoint[]) {
  const indices = new Map(roadFixture.points.map((point, index) => [coordinateKey(point), index]))
  const requested = points.map((point) => {
    const index = indices.get(coordinateKey(point))
    if (index === undefined) throw new Error('Unexpected point outside the captured road fixture')
    return index
  })
  return { pointCount: points.length,
    distancesMeters: requested.map((from) => requested.map((to) => roadFixture.distancesMeters[from][to])),
    durationsSeconds: requested.map((from) => requested.map((to) => roadFixture.durationsSeconds[from][to])),
  }
}

function relativeLoadError(draft: ManualDispatchDraft) {
  return draft.couriers.reduce((error, courier) => {
    const actual = assignmentIds(draft, 'DELIVERY', courier.courierId).length
    const ideal = draft.packages.length * courier.deliveryLoadPercent! / 100
    return error + (actual - ideal) ** 2 / Math.max(1, ideal)
  }, 0)
}

function roadDistanceMetres(draft: ManualDispatchDraft) {
  const indices = new Map(roadFixture.points.map((point, index) => [coordinateKey(point), index]))
  const indexById = new Map(draft.packages.map((pkg) => [pkg.packageId, indices.get(coordinateKey(pkg.destination))!]))
  return draft.couriers.reduce((total, courier) => {
    const route = assignmentIds(draft, 'DELIVERY', courier.courierId)
    return total + route.slice(1).reduce((distance, id, offset) =>
      distance + roadFixture.distancesMeters[indexById.get(route[offset])!][indexById.get(id)!], 0)
  }, 0)
}

describe('arbitrage géographique de charge sur les routes réelles de Madagascar', () => {
  beforeEach(() => { vi.mocked(calculateRoutingMatrix).mockReset().mockImplementation(async (points) => capturedMatrix(points)) })

  it('conserve trois axes naturellement équilibrés sans créer des échanges géographiques inutiles', async () => {
    const draft = thirtyParcelDraft()
    draft.packages = draft.packages.slice(0, 18)
    draft.pickups[0].packageIds = draft.packages.map((pkg) => pkg.packageId)
    const before = structuredClone(draft)

    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'fixture-only-token')
    const packageById = new Map(draft.packages.map((pkg) => [pkg.packageId, pkg]))
    const routes = draft.couriers.map((courier) => assignmentIds(next, 'DELIVERY', courier.courierId))

    expect(routes.map((route) => route.length)).toEqual([6, 6, 6])
    expect(new Set(next.deliveries.map((delivery) => delivery.packageId)).size).toBe(18)
    for (const route of routes) {
      const axes = new Set(route.map((id) => packageById.get(id)!.destination.label!.split(' ')[0]))
      expect(axes.size).toBe(1)
    }
    expect(draft).toEqual(before)
  })

  it('garde les objectifs 50/30/20 souples mais attribue les charges dans le bon ordre sans dépasser le budget routier', async () => {
    const draft = thirtyParcelDraft()
    draft.couriers.forEach((courier, index) => { courier.deliveryLoadPercent = [50, 30, 20][index] })
    const before = structuredClone(draft)

    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'fixture-only-token')
    const counts = next.couriers.map((courier) => assignmentIds(next, 'DELIVERY', courier.courierId).length)

    expect(next.deliveries).toHaveLength(30)
    expect(new Set(next.deliveries.map((delivery) => delivery.packageId)).size).toBe(30)
    expect(Math.min(...counts)).toBeGreaterThan(0)
    expect(counts[0]).toBeGreaterThanOrEqual(counts[1])
    expect(counts[1]).toBeGreaterThanOrEqual(counts[2])
    // Even an entire-axis proposal 18/6/6 has an error of only 1.6 against
    // ideals 15/9/6. Accept that or better, not exact counts at any road cost.
    expect(relativeLoadError(next)).toBeLessThanOrEqual(1.6 + 1e-6)
    expect(roadDistanceMetres(next)).toBeLessThanOrEqual(DISTANCE_LIMIT_METRES + 1)
    expect(next.couriers).toBe(draft.couriers)
    expect(next.couriers.map((courier) => courier.deliveryLoadPercent)).toEqual([50, 30, 20])
    expect(draft).toEqual(before)
  })

  it('ne sacrifie ni la charge obtenue ni le plafond global pour des créneaux simultanés impossibles', async () => {
    const draft = thirtyParcelDraft()
    const withoutWindows = await automaticallyAssignPhase(draft, 'DELIVERY', 'fixture-only-token')
    const timed = structuredClone(draft)
    timed.packages.forEach((pkg) => {
      pkg.deliveryTimePreference = 'CUSTOM'
      pkg.desiredDeliveryTime = '00:00'
      pkg.desiredDeliveryEndTime = '00:01'
    })
    const before = structuredClone(timed)

    const next = await automaticallyAssignPhase(timed, 'DELIVERY', 'fixture-only-token')

    expect(next.deliveries).toHaveLength(30)
    expect(new Set(next.deliveries.map((delivery) => delivery.packageId)).size).toBe(30)
    expect(new Set(next.deliveries.map((delivery) => delivery.courierId)).size).toBe(3)
    expect(relativeLoadError(next)).toBeLessThanOrEqual(relativeLoadError(withoutWindows) + 1e-6)
    expect(roadDistanceMetres(next)).toBeLessThanOrEqual(DISTANCE_LIMIT_METRES + 1)
    expect(timed).toEqual(before)
  })

  it('répartit trente colis sur cinq axes sans reproduire la surcharge 6/6/18 pour un détour modéré', async () => {
    const draft = thirtyParcelDraft(), before = structuredClone(draft)
    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'fixture-only-token')
    const routes = draft.couriers.map((courier) => assignmentIds(next, 'DELIVERY', courier.courierId))
    const counts = routes.map((route) => route.length)
    const indexById = new Map(draft.packages.map((pkg, index) => [pkg.packageId, index]))

    expect(next.deliveries).toHaveLength(30)
    expect(new Set(next.deliveries.map((delivery) => delivery.packageId))).toEqual(new Set(draft.packages.map((pkg) => pkg.packageId)))
    expect(new Set(next.deliveries.map((delivery) => delivery.courierId)).size).toBe(3)
    expect(Math.max(...counts)).toBeLessThanOrEqual(12)
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(6)
    expect(draft).toEqual(before)
    expect(next.couriers).toBe(draft.couriers)
    expect(next.collections).toBe(draft.collections)
    expect(next.packages).toBe(draft.packages)
    expect(next.couriers.map((courier) => courier.deliveryLoadPercent)).toEqual([33.34, 33.33, 33.33])

    const metres = routes.reduce((total, route) => total + route.slice(1).reduce((distance, id, offset) => {
      const from = indexById.get(route[offset])!, to = indexById.get(id)!
      return distance + roadFixture.distancesMeters[from][to]
    }, 0), 0)
    // Whole-axis candidates reveal a shorter geographic baseline: 25.1553 km
    // rather than the former 27.149 km. A 12/12/6 option costs ~29.3 km.
    // A better workload must not buy its result with unconstrained detours.
    expect(metres).toBeLessThanOrEqual(DISTANCE_LIMIT_METRES + 1)

    for (const [courierIndex, route] of routes.entries()) {
      const axes = route.map((id) => roadFixture.points[indexById.get(id)!].testAxis)
      const groups = new Set(axes)
      const transitions = axes.slice(1).filter((axis, offset) => axis !== axes[offset]).length
      expect(transitions).toBeLessThanOrEqual(groups.size - 1)
      expect(groups.has('Nord') && groups.has('Sud')).toBe(false)
      expect(groups.has('Est') && groups.has('Ouest')).toBe(false)
      const orders = next.deliveries.filter((delivery) => delivery.courierId === draft.couriers[courierIndex].courierId)
        .map((delivery) => delivery.order).sort((a, b) => a - b)
      expect(orders).toEqual(route.map((_, index) => index))
    }
  })
})
