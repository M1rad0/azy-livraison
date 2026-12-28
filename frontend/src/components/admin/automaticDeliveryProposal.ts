import type { ManualDispatchDraft, ManualPackage } from '../../api/manualDispatch'
import { calculateRoutingMatrix } from '../../api/routing'
import { deliveryAxes, validPosition } from './manualDispatchGeography'
import { assignmentIds, packageCollector } from './manualDispatchLayout'
import { automaticDeliveryLoadShares, deliveryLoadTargets, equalDeliveryLoadShares } from './deliveryLoadShares'
import { axisPartitionCandidates } from './automaticAxisCandidates'
import { relieveCourierRoutes } from './automaticCourierRelief'

type Task = { id: string; node: number; window?: { start: number; end: number } }
const EPSILON = .01
const SEARCH_BUDGET = 1_000_000
const LOAD_EPSILON = 1e-6
const BALANCING_DETOUR = .20

function minutes(value?: string) {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value ?? '')
  return match && Number(match[1]) < 24 && Number(match[2]) < 60
    ? Number(match[1]) * 60 + Number(match[2]) : undefined
}

function windowFor(item: ManualPackage): Task['window'] {
  if (item.deliveryTimePreference === 'MORNING') return { start: 0, end: 720 }
  if (item.deliveryTimePreference === 'AFTERNOON') return { start: 720, end: 1440 }
  if (item.deliveryTimePreference === 'NONE') return undefined
  const start = minutes(item.desiredDeliveryTime)
  if (start === undefined) return undefined
  const end = minutes(item.desiredDeliveryEndTime)
  return { start, end: end === undefined ? start + 60 : end <= start ? end + 1440 : end }
}

/** Open delivery paths: only destination-to-destination roads have a cost.
 * Axes seed candidates, never constrain moves. The unknown handover is not a depot.
 * This bounded heuristic proposes a layout, never a guaranteed optimum or ETA. */
export async function proposeDeliveryRoutes(draft: ManualDispatchDraft, token: string, signal?: AbortSignal): Promise<ManualDispatchDraft> {
  signal?.throwIfAborted()
  if (draft.deliveryAutomationMode === 'AUTOMATIC') {
    const shares = automaticDeliveryLoadShares(draft.couriers, draft.salariedDeliveryLoadPercent ?? 70, draft.reliefDeliveryLoadPercent ?? 30)
    if (draft.couriers.some((courier) => courier.deliveryLoadPercent !== shares[courier.courierId])) {
      draft = { ...draft, couriers: draft.couriers.map((courier) => ({ ...courier, deliveryLoadPercent: shares[courier.courierId] })) }
    }
  }
  if (draft.pickups.some((p) => !draft.collections.some((c) => c.pickupId === p.id))) {
    throw new Error('Affectez toutes les récupérations avant de répartir les livraisons.')
  }
  const couriers = [...draft.couriers].sort((a, b) => a.courierId.localeCompare(b.courierId))
  const packages = [...draft.packages].sort((a, b) => a.packageId.localeCompare(b.packageId))
  // Validate before asking for roads. Shares affect deliveries only, never pickups.
  const targets = deliveryLoadTargets(draft.couriers, packages.length)
  const defaults = equalDeliveryLoadShares(draft.couriers)
  if (!packages.length) return draft
  if (!couriers.length) throw new Error('Ajoutez au moins un livreur avant de répartir les livraisons.')
  if (new Set(packages.map((p) => p.packageId)).size !== packages.length) throw new Error('Un colis apparaît plusieurs fois. Rechargez le brouillon.')
  const points: { id: string; latitude: number; longitude: number }[] = []
  const nodes = new Map<string, number>()
  const collectors = new Map<string, string>()
  const tasks: Task[] = packages.map((item) => {
    if (!validPosition(item.destination)) throw new Error('Vérifiez les lieux avant de proposer une répartition. Le brouillon reste inchangé.')
    const collector = packageCollector(draft, item.packageId)
    if (!collector || !couriers.some((c) => c.courierId === collector)) throw new Error('Vérifiez les livreurs affectés aux récupérations avant de continuer.')
    collectors.set(item.packageId, collector)
    const key = `${item.destination.latitude},${item.destination.longitude}`
    let node = nodes.get(key)
    if (node === undefined) {
      node = points.length; nodes.set(key, node)
      points.push({ id: `destination-${node}`, latitude: item.destination.latitude, longitude: item.destination.longitude })
    }
    return { id: item.packageId, node, window: windowFor(item) }
  })
  const count = Math.min(couriers.length, tasks.length)
  const shares = (index: number) => couriers[index].deliveryLoadPercent ?? defaults[couriers[index].courierId]
  const custodyCounts = couriers.map((courier) => tasks.filter((task) => collectors.get(task.id) === courier.courierId).length)
  const available = couriers.map((_, index) => index).sort((a, b) => shares(b) - shares(a)
    || custodyCounts[b] - custodyCounts[a] || a - b).slice(0, count)
  const eligible = couriers.filter((_, index) => available.includes(index))
  const idealLoads = eligible.map((courier) => packages.length * (courier.deliveryLoadPercent ?? defaults[courier.courierId]) / 100)
  const percentages = eligible.map((courier) => courier.deliveryLoadPercent ?? defaults[courier.courierId])
  const largestShare = Math.max(...percentages)
  // Equal shares, including the rounding cent of default thirds, imply no
  // salaried/backup distinction. These are preferences, not employment roles.
  const reliefActive = largestShare - Math.min(...percentages) > .010000001
  const roadWeights = percentages.map((share) => reliefActive ? share / largestShare : 1)
  const data = points.length === 1 || count === tasks.length ? undefined : await calculateRoutingMatrix(points, token, signal)
  signal?.throwIfAborted()
  const distance = (a: Task, b: Task) => a.node === b.node ? 0 : data?.distancesMeters[a.node]?.[b.node] ?? Infinity
  const travelMinutes = (a: Task, b: Task) => (data?.durationsSeconds?.[a.node]?.[b.node] ?? 0) / 60
  const routeDistance = (route: Task[]) => route.slice(1).reduce((sum, task, i) => sum + distance(route[i], task), 0)
  // Optimistic ordering preference only: wait for windows, with no invented
  // collection/meeting time, service duration or displayed arrival estimate.
  const timePenalty = (route: Task[]) => {
    let clock = 0, late = 0
    for (let i = 0; i < route.length; i++) {
      if (i) clock += travelMinutes(route[i - 1], route[i])
      const window = route[i].window
      if (window) { clock = Math.max(clock, window.start); late += Math.max(0, clock - window.end) }
    }
    return late
  }
  const totalDistance = (routes: Task[][]) => routes.reduce((sum, route) => sum + routeDistance(route), 0)
  const totalTime = (routes: Task[][]) => routes.reduce((sum, route) => sum + timePenalty(route), 0)
  const balance = (routes: Task[][]) => routes.reduce((sum, route) => sum + route.length ** 2, 0)
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const axes = deliveryAxes(packages.map((item) => ({ id: item.packageId, location: item.destination })))
  const taskAxis = new Map(axes.flatMap((group) => group.items.map((item) => [item.id, group.label] as const)))
  let evaluations = 0
  const proximity = (a: Task, b: Task) => Math.min(distance(a, b), distance(b, a))
  // A parcel of deviation costs roughly one local connection, not an arbitrary
  // city-wide detour. Coincident parcels have zero nearest-neighbour distance:
  // changing their counts is cheap, crossing to a distant cluster is not.
  const neighbours = tasks.map((task) => Math.min(...tasks.filter((other) => other !== task).map((other) => proximity(task, other))))
    .filter(Number.isFinite).sort((a, b) => a - b)
  const loadUnit = Math.max(1, neighbours[Math.floor(neighbours.length / 2)] ?? 0)
  // Relative squared error penalizes concentrated overload, including a small
  // requested share receiving too many parcels. It is not a capacity constraint.
  const loadError = (size: number, ideal: number) => (size - ideal) ** 2 / Math.max(1, ideal)
  function matchCouriers(routes: Task[][]) {
    const retained = routes.map((route) => eligible.map((courier) => route.filter((task) => collectors.get(task.id) === courier.courierId).length))
    const costs = reliefActive ? routes.map(routeDistance) : routes.map(() => 0)
    const routeOrder = routes.map((route, index) => ({ index, size: route.length })).sort((a, b) => b.size - a.size || a.index - b.index)
    const courierOrder = eligible.map((_, index) => index).sort((a, b) => idealLoads[b] - idealLoads[a] || a - b)
    const assigned: number[] = []
    routeOrder.forEach((route, index) => { assigned[route.index] = courierOrder[index] })
    // Match route sizes first. At equivalent counts, give shorter routes to
    // higher shares, then avoid exchanges among otherwise equivalent choices.
    // Continuous ideals keep 50/50 interchangeable when the parcel count is odd.
    for (let round = 0; round < routes.length; round++) {
      let changed = false
      for (let r = 0; r < routes.length; r++) for (let other = r + 1; other < routes.length; other++) {
        const a = assigned[r], b = assigned[other]
        const previous = loadError(routes[r].length, idealLoads[a]) + loadError(routes[other].length, idealLoads[b])
        const next = loadError(routes[r].length, idealLoads[b]) + loadError(routes[other].length, idealLoads[a])
        const roadSaving = costs[r] * roadWeights[a] + costs[other] * roadWeights[b]
          - costs[r] * roadWeights[b] - costs[other] * roadWeights[a]
        if (next < previous - LOAD_EPSILON || (Math.abs(next - previous) <= LOAD_EPSILON
          && (roadSaving > EPSILON || (Math.abs(roadSaving) <= EPSILON
            && retained[r][b] + retained[other][a] > retained[r][a] + retained[other][b])))) {
          assigned[r] = b; assigned[other] = a; changed = true
        }
      }
      if (!changed) break
    }
    return assigned
  }
  const imbalance = (routes: Task[][]) => {
    const assigned = matchCouriers(routes)
    return routes.reduce((sum, route, r) => sum + loadError(route.length, idealLoads[assigned[r]]), 0)
  }
  // Lower weighted kilometres means more road work removed from the large
  // shares. A long backup route alone is never rewarded, nor counted as cash.
  const priorityDistance = (routes: Task[][]) => {
    const assigned = matchCouriers(routes)
    return routes.reduce((sum, route, r) => sum + routeDistance(route) * roadWeights[assigned[r]], 0)
  }
  function seeds(useAxes: boolean) {
    const selected: Task[] = []
    if (useAxes) {
      const groups = [...axes]
        .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'fr'))
      for (const group of groups.slice(0, count)) selected.push(taskById.get([...group.items].sort((a, b) => a.id.localeCompare(b.id))[0].id)!)
    }
    if (!selected.length) selected.push(tasks[0])
    while (selected.length < count) {
      let best: Task | undefined, separation = -1
      for (const task of tasks) {
        if (selected.includes(task)) continue
        const nearest = Math.min(...selected.map((seed) => proximity(seed, task)))
        if (nearest > separation) { best = task; separation = nearest }
      }
      selected.push(best!)
    }
    return selected
  }
  function insertionCost(route: Task[], task: Task, position: number) {
    const before = route[position - 1], after = route[position]
    return (before ? distance(before, task) : 0) + (after ? distance(task, after) : 0)
      - (before && after ? distance(before, after) : 0)
  }
  function construct(seed: Task[], chronological: boolean, loaded: boolean) {
    const routes = seed.map((task) => [task])
    const desired = eligible.map((courier) => targets[courier.courierId]).sort((a, b) => b - a)
    const remaining = tasks.filter((task) => !seed.includes(task))
    if (chronological) remaining.sort((a, b) => (a.window?.start ?? Infinity) - (b.window?.start ?? Infinity) || a.id.localeCompare(b.id))
    for (const task of remaining) {
      let best: { route: number; position: number; cost: number } | undefined
      for (let r = 0; r < routes.length; r++) for (let position = 0; position <= routes[r].length; position++) {
        const cost = insertionCost(routes[r], task, position) + (loaded ? loadUnit
          * (Math.abs(routes[r].length + 1 - desired[r]) - Math.abs(routes[r].length - desired[r])) / 2 : 0)
        if (Number.isFinite(cost) && (!best || cost < best.cost - EPSILON
          || (Math.abs(cost - best.cost) <= EPSILON && routes[r].length < routes[best.route].length))) best = { route: r, position, cost }
      }
      if (!best) return undefined
      routes[best.route].splice(best.position, 0, task)
    }
    return routes
  }
  /** Relocations cannot empty a route: all available couriers (up to n) are used. */
  function improve(input: Task[][], useLoad: boolean, timeLimits?: { distance: number; load: number; priority: number }) {
    const routes = input.map((route) => [...route])
    const timed = timeLimits !== undefined
    for (let round = 0; round < (timed ? 8 : 20); round++) {
      const costs = routes.map(routeDistance), penalties = routes.map(timePenalty)
      const total = costs.reduce((a, b) => a + b, 0)
      const assigned = matchCouriers(routes), desired = assigned.map((courier) => idealLoads[courier])
      const currentLoad = routes.reduce((sum, route, r) => sum + loadError(route.length, desired[r]), 0)
      const currentPriority = costs.reduce((sum, cost, r) => sum + cost * roadWeights[assigned[r]], 0)
      let best: { from: number; index: number; to: number; position: number; saving: number; scoreSaving: number; timeSaving: number } | undefined
      for (let from = 0; from < routes.length; from++) {
        if (routes[from].length < 2) continue
        for (let index = 0; index < routes[from].length; index++) {
          const task = routes[from][index], removed = routes[from].filter((_, i) => i !== index)
          const removedCost = routeDistance(removed)
          if (!Number.isFinite(removedCost)) continue
          const removedPenalty = timed ? timePenalty(removed) : 0
          for (let to = 0; to < routes.length; to++) {
            const target = to === from ? removed : routes[to]
            for (let position = 0; position <= target.length; position++) {
              if (++evaluations > SEARCH_BUDGET) return routes
              if (to === from && position === index) continue
              const delta = insertionCost(target, task, position)
              const saving = costs[from] - removedCost - delta
              const loadSaving = from === to ? 0 : (Math.abs(routes[from].length - desired[from]) + Math.abs(routes[to].length - desired[to])
                - Math.abs(routes[from].length - 1 - desired[from]) - Math.abs(routes[to].length + 1 - desired[to])) / 2
              const scoreSaving = saving + (useLoad ? loadUnit * loadSaving : 0)
              const nextLoad = from === to ? currentLoad : currentLoad - loadError(routes[from].length, desired[from]) - loadError(routes[to].length, desired[to])
                + loadError(routes[from].length - 1, desired[from]) + loadError(routes[to].length + 1, desired[to])
              const nextPriority = currentPriority + (removedCost - costs[from]) * roadWeights[assigned[from]] + delta * roadWeights[assigned[to]]
              if (!Number.isFinite(delta) || (!timed && scoreSaving <= EPSILON)
                || (timeLimits && (total - saving > timeLimits.distance + EPSILON
                  || nextLoad > timeLimits.load + LOAD_EPSILON || nextPriority > timeLimits.priority + EPSILON))) continue
              let timeSaving = 0
              if (timed) {
                evaluations += target.length + 1
                const changed = [...target]; changed.splice(position, 0, task)
                timeSaving = to === from ? penalties[from] - timePenalty(changed)
                  : penalties[from] + penalties[to] - removedPenalty - timePenalty(changed)
                if (timeSaving <= EPSILON) continue
              }
              if (!best || (timed ? timeSaving > best.timeSaving + EPSILON || (Math.abs(timeSaving - best.timeSaving) <= EPSILON && scoreSaving > best.scoreSaving)
                : scoreSaving > best.scoreSaving + EPSILON || (Math.abs(scoreSaving - best.scoreSaving) <= EPSILON && saving > best.saving))) {
                best = { from, index, to, position, saving, scoreSaving, timeSaving }
              }
            }
          }
        }
      }
      if (!best) break
      const [task] = routes[best.from].splice(best.index, 1)
      routes[best.to].splice(best.position, 0, task)
    }
    return routes
  }
  /** A fixed road envelope lets a coherent group move together: paying the
   * bridge for its first parcel alone often traps single-parcel improvements. */
  function balanceWithin(input: Task[][], distanceLimit: number) {
    const routes = input.map((route) => [...route])
    // The best compromise can be halfway to the target counts.
    let preferred = input
    for (let round = 0; round < Math.min(tasks.length, 40); round++) {
      const assigned = matchCouriers(routes), desired = assigned.map((courier) => idealLoads[courier])
      const costs = routes.map(routeDistance), total = costs.reduce((sum, cost) => sum + cost, 0)
      let best: { from: number; start: number; size: number; to: number; position: number; loadSaving: number; metres: number } | undefined
      for (let from = 0; from < routes.length; from++) {
        const route = routes[from]
        for (let start = 0; start < route.length; start++) {
          const lengths = new Set(Array.from({ length: Math.min(8, route.length - start, route.length - 1) }, (_, i) => i + 1))
          if (start === 0 || taskAxis.get(route[start - 1].id) !== taskAxis.get(route[start].id)) {
            let end = start + 1
            while (end < route.length && taskAxis.get(route[end].id) === taskAxis.get(route[start].id)) end++
            if (end - start < route.length) lengths.add(end - start)
          }
          for (const size of lengths) {
            const block = route.slice(start, start + size)
            const removed = [...route.slice(0, start), ...route.slice(start + size)]
            const removedCost = routeDistance(removed), internalCost = routeDistance(block)
            if (!Number.isFinite(removedCost) || !Number.isFinite(internalCost)) continue
            for (let to = 0; to < routes.length; to++) {
              if (to === from) continue
              const loadSaving = loadError(route.length, desired[from]) + loadError(routes[to].length, desired[to])
                - loadError(route.length - size, desired[from]) - loadError(routes[to].length + size, desired[to])
              if (loadSaving <= LOAD_EPSILON) continue
              for (let position = 0; position <= routes[to].length; position++) {
                if (++evaluations > SEARCH_BUDGET) return preferred
                const before = routes[to][position - 1], after = routes[to][position]
                const extra = internalCost + (before ? distance(before, block[0]) : 0) + (after ? distance(block[block.length - 1], after) : 0)
                  - (before && after ? distance(before, after) : 0)
                const metres = total - costs[from] + removedCost + extra
                if (!Number.isFinite(metres) || metres > distanceLimit + EPSILON) continue
                if (!best || loadSaving > best.loadSaving + LOAD_EPSILON
                  || (Math.abs(loadSaving - best.loadSaving) <= LOAD_EPSILON && metres < best.metres - EPSILON)) {
                  best = { from, start, size, to, position, loadSaving, metres }
                }
              }
            }
          }
        }
      }
      if (!best) break
      const moved = routes[best.from].splice(best.start, best.size)
      routes[best.to].splice(best.position, 0, ...moved)
      if (byWorkload(routes, preferred) < 0) preferred = routes.map((route) => [...route])
    }
    return preferred
  }
  const candidates: Task[][][] = []
  for (const axisSeed of [true, false]) for (const chronological of [false, true]) for (const loaded of [true, false]) {
    const candidate = construct(seeds(axisSeed), chronological, loaded)
    // Keep purely geographic proposals: a count-driven move during refinement
    // must not erase the shorter alternative before we compare the two.
    if (candidate) candidates.push(improve(candidate, loaded))
  }
  const existing = couriers.map((courier) => assignmentIds(draft, 'DELIVERY', courier.courierId)
    .map((id) => taskById.get(id)).filter((task): task is Task => !!task)).filter((route) => route.length)
  if (existing.length === count && existing.flat().length === tasks.length
    && new Set(existing.flat().map((task) => task.id)).size === tasks.length && Number.isFinite(totalDistance(existing))) candidates.push(improve(existing, false))
  // At most five axes => at most 52 small group partitions. Keep ordinary point
  // proposals too: axes are an escape from local minima, never hard borders.
  candidates.push(...axisPartitionCandidates(axes, tasks, count, distance))
  if (!candidates.length) throw new Error('Certains lieux ne sont pas reliés par la route. Le brouillon reste inchangé ; vous pouvez les affecter manuellement.')
  const minimum = Math.min(...candidates.map(totalDistance))
  const loadLimit = minimum * (1 + BALANCING_DETOUR)
  // Price the relative error in metres, using this day's typical connection.
  // At 50/50 a 7/5 split costs only 1/3 of a connection, but 9/3 costs 3.
  // Keep most of the cost on actual roads even when a relief courier is active.
  const metresPerLoadUnit = Math.max(loadUnit, minimum / tasks.length)
  function score(routes: Task[][]) {
    const metres = totalDistance(routes)
    // With equal shares, avoid piling the long legs on a single courier.
    const roads = reliefActive ? (2 * metres + priorityDistance(routes)) / 3
      : metres + .15 * Math.max(...routes.map(routeDistance))
    return roads + metresPerLoadUnit * imbalance(routes)
  }
  const byWorkload = (a: Task[][], b: Task[][]) =>
    score(a) - score(b) || totalDistance(a) - totalDistance(b) || totalTime(a) - totalTime(b) || balance(a) - balance(b)
  const feasible = candidates.filter((candidate) => totalDistance(candidate) <= loadLimit + EPSILON).sort(byWorkload)
  // Reuse one bounded search budget, not a fresh road allowance per move/seed.
  evaluations = 0
  const balanced = [...feasible]
  for (const candidate of feasible.slice(0, 4)) {
    balanced.push(balanceWithin(candidate, loadLimit))
    if (evaluations >= SEARCH_BUDGET) break
  }
  balanced.sort(byWorkload)
  if (reliefActive) {
    const achievedLoad = imbalance(balanced[0])
    const finalists = balanced.filter((candidate) => imbalance(candidate) <= achievedLoad + LOAD_EPSILON).slice(0, 4)
    for (const candidate of finalists) {
      const assigned = matchCouriers(candidate)
      // Same-sized exchanges replace the backup's parcels, never inflate its
      // parcel count to buy relief. The original total-road cap stays frozen.
      balanced.push(relieveCourierRoutes(candidate, assigned.map((courier) => roadWeights[courier]), distance, loadLimit))
    }
    balanced.sort(byWorkload)
  }
  let best = balanced[0]
  // Time preferences may use a small part of the same fixed envelope; neither
  // the 20% road limit nor the achieved load balance can drift cumulatively.
  if (tasks.some((task) => task.window)) {
    const preferredLoad = imbalance(best), preferredDistance = totalDistance(best)
    const preferredPriority = reliefActive ? priorityDistance(best) : Infinity
    const limit = Math.min(loadLimit, preferredDistance + Math.min(250, preferredDistance * .03))
    evaluations = 0
    balanced.push(improve(best, true, { distance: limit, load: preferredLoad, priority: preferredPriority }))
    best = balanced.filter((candidate) => totalDistance(candidate) <= limit + EPSILON && imbalance(candidate) <= preferredLoad + LOAD_EPSILON
      && (!reliefActive || priorityDistance(candidate) <= preferredPriority + EPSILON))
      .sort((a, b) => totalTime(a) - totalTime(b) || byWorkload(a, b))[0]
  }
  const assigned = matchCouriers(best)
  signal?.throwIfAborted()
  return { ...draft, deliveries: best.flatMap((route, r) => route.map((task, order) => ({
    packageId: task.id, courierId: eligible[assigned[r]].courierId, order,
  }))) }
}
