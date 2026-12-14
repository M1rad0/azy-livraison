import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ManualDispatchDraft } from '../../api/manualDispatch'
import { calculateRoutingMatrix, type RoutingPoint } from '../../api/routing'
import { automaticallyAssignPhase } from './manualDispatchAutomatic'
import { draftFixture } from './manualDispatch.fixtures'
import { assignmentIds } from './manualDispatchLayout'

vi.mock('../../api/routing', () => ({ calculateRoutingMatrix: vi.fn() }))

const POSITIONS = [8, 6, 5, 4, 3, 2, 1, 0]

/** An actual line-road metric, with two equally long 6+2 layouts:
 * old: employee [2,3,4,5,6,8] = 600 m; relief [0,1] = 100 m.
 * new: employee [0,1,2,3,4,5] = 500 m; relief [6,8] = 200 m.
 * Both total 700 m. The latter genuinely removes 100 m from the employee,
 * without increasing the number of parcels entrusted to the relief courier.
 * The unconstrained road minimum is 600 m (7+1), so both fit its 720 m cap.
 */
function reliefScenario(shares: [number, number] = [75, 25], positions = POSITIONS) {
  const draft = draftFixture(), courier = draft.couriers[0], pkg = draft.packages[0]
  draft.step = 'DELIVERY'
  draft.couriers = shares.map((deliveryLoadPercent, index) => ({ ...courier,
    courierId: `c${index + 1}`, name: index === 0 ? 'Salarié' : 'Secours', deliveryLoadPercent,
  }))
  draft.packages = positions.map((position, index) => ({ ...pkg,
    packageId: `p${index + 1}`, destination: { label: `Repère ${index + 1}`, latitude: 0, longitude: position * .0001 },
    heldByCourierId: index < 6 ? 'c1' : 'c2', pickupNote: `Retrait ${index + 1}`,
    deliveryComment: `Livraison ${index + 1}`, finalDeliveryFeeAriary: 5000, amountToCollectAriary: 12500,
  }))
  draft.pickups = [{ id: 'r1', location: pkg.pickup, packageIds: draft.packages.map((item) => item.packageId) }]
  draft.collections = [{ pickupId: 'r1', courierId: 'c2', order: 0 }]
  // Initial layout and actual custody deliberately favor the less useful plan.
  draft.deliveries = [5, 4, 3, 2, 1, 0].map((index, order) => ({
    packageId: `p${index + 1}`, courierId: 'c1', order,
  })).concat([7, 6].map((index, order) => ({ packageId: `p${index + 1}`, courierId: 'c2', order })))
  return draft
}

function roadMetres(from: number, to: number, reverse = false) {
  return Math.abs(to - from) * 100 * ((reverse ? to < from : to > from) ? 1 : 2)
}

function useRoads(reverse = false, slow = false) {
  vi.mocked(calculateRoutingMatrix).mockImplementation(async (points: RoutingPoint[]) => {
    const nodes = points.map((point) => Math.round(point.longitude / .0001 * 100) / 100)
    const distancesMeters: number[][] = nodes.map((from) => nodes.map((to) => roadMetres(from, to, reverse)))
    return { pointCount: points.length, distancesMeters,
      durationsSeconds: distancesMeters.map((row) => row.map((distance) => slow ? distance * 36 : distance / 5)) }
  })
}

function courierMetres(draft: ManualDispatchDraft, courierId: string, reverse = false) {
  const nodes = assignmentIds(draft, 'DELIVERY', courierId).map((id) =>
    draft.packages.find((item) => item.packageId === id)!.destination.longitude / .0001)
  return nodes.slice(1).reduce((sum, node, index) => sum + roadMetres(nodes[index], node, reverse), 0)
}

function totalMetres(draft: ManualDispatchDraft, reverse = false) {
  return draft.couriers.reduce((sum, courier) => sum + courierMetres(draft, courier.courierId, reverse), 0)
}

function weightedMetres(draft: ManualDispatchDraft) {
  return draft.couriers.reduce((sum, courier) => sum + courierMetres(draft, courier.courierId)
    * courier.deliveryLoadPercent! / 75, 0)
}

function partition(draft: ManualDispatchDraft) {
  return draft.couriers.map((courier) => assignmentIds(draft, 'DELIVERY', courier.courierId).sort())
    .sort((a, b) => a.join(',').localeCompare(b.join(',')))
}

describe('utilité routière des petites charges de livraison', () => {
  beforeEach(() => { vi.mocked(calculateRoutingMatrix).mockReset() })

  it.each([false, true])('confie la branche isolée au secours à volumes et kilomètres totaux égaux (routes inversées : %s)', async (reverse) => {
    const draft = reliefScenario()
    if (reverse) draft.deliveries.forEach((item) => { item.order = (item.courierId === 'c1' ? 5 : 1) - item.order })
    expect(courierMetres(draft, 'c1', reverse)).toBeCloseTo(600)
    expect(courierMetres(draft, 'c2', reverse)).toBeCloseTo(100)
    const previous = structuredClone(draft)
    useRoads(reverse)

    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')

    expect(assignmentIds(next, 'DELIVERY', 'c2').sort()).toEqual(['p1', 'p2'])
    expect(assignmentIds(next, 'DELIVERY', 'c1')).toHaveLength(6)
    expect(courierMetres(next, 'c1', reverse)).toBeCloseTo(500)
    expect(courierMetres(next, 'c2', reverse)).toBeCloseTo(200)
    expect(totalMetres(next, reverse)).toBeCloseTo(totalMetres(draft, reverse))
    expect(totalMetres(next, reverse)).toBeLessThanOrEqual(600 * 1.2 + .01)
    expect(new Set(next.deliveries.map((item) => item.packageId)).size).toBe(8)
    expect(next.couriers).toBe(draft.couriers)
    expect(next.packages).toBe(draft.packages)
    expect(next.pickups).toBe(draft.pickups)
    expect(next.collections).toBe(draft.collections)
    expect(next.hub).toBe(draft.hub)
    expect(next.serviceDate).toBe(draft.serviceDate)
    expect(draft).toEqual(previous)
  })

  it('conserve le plafond routier même si respecter exactement 75/25 devient impossible', async () => {
    const draft = reliefScenario([75, 25], [8.4, 6, 5, 4, 3, 2, 1, 0])
    // Supply the 600 m reference explicitly: the bounded heuristic promises a
    // cap against known candidates, not discovery of a global road optimum.
    draft.deliveries = ['p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2'].map((packageId, order) => ({
      packageId, courierId: 'c1', order,
    })).concat([{ packageId: 'p1', courierId: 'c2', order: 0 }])
    expect(totalMetres(draft)).toBeCloseTo(600)
    useRoads()

    const next = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')

    // Every 6+2 line split now costs at least 740 m, above 600 * 1.2.
    expect(totalMetres(next)).toBeLessThanOrEqual(600 * 1.2 + .01)
    expect(assignmentIds(next, 'DELIVERY', 'c2')).toEqual(['p1'])
    expect(assignmentIds(next, 'DELIVERY', 'c1')).toHaveLength(7)
    expect(new Set(next.deliveries.map((item) => item.packageId)).size).toBe(8)
  })

  it('ne sacrifie pas le soulagement réel du salarié à des créneaux impossibles', async () => {
    const draft = reliefScenario()
    useRoads(false, true)
    const baseline = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    const timed = structuredClone(draft)
    timed.packages.forEach((item, index) => {
      item.deliveryTimePreference = 'CUSTOM'
      item.desiredDeliveryTime = index % 2 ? '00:01' : '23:00'
      item.desiredDeliveryEndTime = index % 2 ? '00:02' : '23:01'
    })

    const next = await automaticallyAssignPhase(timed, 'DELIVERY', 'token')

    expect(assignmentIds(next, 'DELIVERY', 'c2').sort()).toEqual(['p1', 'p2'])
    expect(assignmentIds(next, 'DELIVERY', 'c1')).toHaveLength(6)
    expect(weightedMetres(next)).toBeLessThanOrEqual(weightedMetres(baseline) + .01)
    expect(totalMetres(next)).toBeLessThanOrEqual(600 * 1.2 + .01)
    expect(next.packages).toBe(timed.packages)
  })

  it('conserve des groupes contigus avec des parts égales, indépendamment des collecteurs', async () => {
    const draft = reliefScenario([50, 50])
    draft.packages.forEach((item) => { delete item.heldByCourierId })
    const changedCollectors = structuredClone(draft)
    changedCollectors.collections[0].courierId = 'c1'
    changedCollectors.deliveries = []
    useRoads()

    const initial = await automaticallyAssignPhase(draft, 'DELIVERY', 'token')
    const changed = await automaticallyAssignPhase(changedCollectors, 'DELIVERY', 'token')

    expect(partition(initial)).toEqual([['p1', 'p2', 'p3', 'p4'], ['p5', 'p6', 'p7', 'p8']])
    expect(partition(changed)).toEqual(partition(initial))
    expect(totalMetres(initial)).toBeCloseTo(700)
    expect(totalMetres(changed)).toBeCloseTo(700)
    expect(changed.couriers).toBe(changedCollectors.couriers)
  })
})
