import type { ManualDispatchDraft, ManualPackage } from '../../api/manualDispatch'
import { calculateRoutingMatrix } from '../../api/routing'
import { deliveryAxes, validPosition } from './manualDispatchGeography'
import { assignmentIds, packageCollector } from './manualDispatchLayout'

type Task = { id: string; node: number; window?: { start: number; end: number } }
const EPSILON = .01
const SEARCH_BUDGET = 1_000_000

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
  if (draft.pickups.some((p) => !draft.collections.some((c) => c.pickupId === p.id))) {
    throw new Error('Affectez toutes les récupérations avant de répartir les livraisons.')
  }
  const couriers = [...draft.couriers].sort((a, b) => a.courierId.localeCompare(b.courierId))
  const packages = [...draft.packages].sort((a, b) => a.packageId.localeCompare(b.packageId))
  if (!packages.length) return draft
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
  let evaluations = 0
  const proximity = (a: Task, b: Task) => Math.min(distance(a, b), distance(b, a))
  function seeds(useAxes: boolean) {
    const selected: Task[] = []
    if (useAxes) {
      const groups = deliveryAxes(packages.map((item) => ({ id: item.packageId, location: item.destination })))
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
  function construct(seed: Task[], chronological: boolean) {
    const routes = seed.map((task) => [task])
    const remaining = tasks.filter((task) => !seed.includes(task))
    if (chronological) remaining.sort((a, b) => (a.window?.start ?? Infinity) - (b.window?.start ?? Infinity) || a.id.localeCompare(b.id))
    for (const task of remaining) {
      let best: { route: number; position: number; cost: number } | undefined
      for (let r = 0; r < routes.length; r++) for (let position = 0; position <= routes[r].length; position++) {
        const cost = insertionCost(routes[r], task, position)
        if (Number.isFinite(cost) && (!best || cost < best.cost - EPSILON
          || (Math.abs(cost - best.cost) <= EPSILON && routes[r].length < routes[best.route].length))) best = { route: r, position, cost }
      }
      if (!best) return undefined
      routes[best.route].splice(best.position, 0, task)
    }
    return routes
  }
  /** Relocations cannot empty a route: all available couriers (up to n) are used. */
  function improve(input: Task[][], timeDistanceLimit?: number) {
    const routes = input.map((route) => [...route])
    const timed = timeDistanceLimit !== undefined
    for (let round = 0; round < (timed ? 8 : 20); round++) {
      const costs = routes.map(routeDistance), penalties = routes.map(timePenalty)
      const total = costs.reduce((a, b) => a + b, 0)
      let best: { from: number; index: number; to: number; position: number; saving: number; timeSaving: number } | undefined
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
              if (!Number.isFinite(delta) || (!timed && saving <= EPSILON)
                || (timed && total - saving > timeDistanceLimit! + EPSILON)) continue
              let timeSaving = 0
              if (timed) {
                evaluations += target.length + 1
                const changed = [...target]; changed.splice(position, 0, task)
                timeSaving = to === from ? penalties[from] - timePenalty(changed)
                  : penalties[from] + penalties[to] - removedPenalty - timePenalty(changed)
                if (timeSaving <= EPSILON) continue
              }
              if (!best || (timed ? timeSaving > best.timeSaving + EPSILON || (Math.abs(timeSaving - best.timeSaving) <= EPSILON && saving > best.saving)
                : saving > best.saving + EPSILON)) best = { from, index, to, position, saving, timeSaving }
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
  const candidates: Task[][][] = []
  for (const axisSeed of [true, false]) for (const chronological of [false, true]) {
    const candidate = construct(seeds(axisSeed), chronological)
    if (candidate) candidates.push(improve(candidate))
  }
  const existing = couriers.map((courier) => assignmentIds(draft, 'DELIVERY', courier.courierId)
    .map((id) => taskById.get(id)).filter((task): task is Task => !!task)).filter((route) => route.length)
  if (existing.length === count && existing.flat().length === tasks.length
    && new Set(existing.flat().map((task) => task.id)).size === tasks.length && Number.isFinite(totalDistance(existing))) candidates.push(improve(existing))
  if (!candidates.length) throw new Error('Certains lieux ne sont pas reliés par la route. Le brouillon reste inchangé ; vous pouvez les affecter manuellement.')
  candidates.sort((a, b) => totalDistance(a) - totalDistance(b) || totalTime(a) - totalTime(b) || balance(a) - balance(b))
  const minimum = totalDistance(candidates[0])
  // Hours may justify a small detour, never a large one or cumulative drift.
  const limit = minimum + Math.min(250, minimum * .03)
  if (tasks.some((task) => task.window)) {
    evaluations = 0
    candidates.push(improve(candidates[0], limit))
  }
  const best = candidates.filter((candidate) => totalDistance(candidate) <= limit + EPSILON)
    .sort((a, b) => totalTime(a) - totalTime(b) || totalDistance(a) - totalDistance(b) || balance(a) - balance(b))[0]
  // Only after choosing paths: retain custodians where possible, without letting
  // them or their positions alter the geographic/distance optimization.
  const retained = best.map((route) => couriers.map((courier) => route.filter((task) => collectors.get(task.id) === courier.courierId).length))
  const pairs = retained.flatMap((counts, r) => counts.map((kept, c) => ({ r, c, kept })))
    .sort((a, b) => b.kept - a.kept || couriers[a.c].courierId.localeCompare(couriers[b.c].courierId) || a.r - b.r)
  const assigned = new Map<number, number>(), used = new Set<number>()
  for (const pair of pairs) if (!assigned.has(pair.r) && !used.has(pair.c)) { assigned.set(pair.r, pair.c); used.add(pair.c) }
  // Improve avoidable handovers without altering a single path or its distance.
  for (let round = 0; round < tasks.length; round++) {
    let changed = false
    for (let r = 0; r < best.length; r++) for (let other = r + 1; other < best.length; other++) {
      const a = assigned.get(r)!, b = assigned.get(other)!
      if (retained[r][b] + retained[other][a] > retained[r][a] + retained[other][b]) {
        assigned.set(r, b); assigned.set(other, a); changed = true
      }
    }
    if (!changed) break
  }
  signal?.throwIfAborted()
  return { ...draft, deliveries: best.flatMap((route, r) => route.map((task, order) => ({
    packageId: task.id, courierId: couriers[assigned.get(r)!].courierId, order,
  }))) }
}
