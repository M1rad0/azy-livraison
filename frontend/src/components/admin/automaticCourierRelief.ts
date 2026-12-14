const EPSILON = .01
const POSITION_BUDGET = 200_000
const ROUND_LIMIT = 8

/** Improve who drives the kilometres, without changing any courier's parcel
 * count. Larger weights identify the couriers whose kilometres matter most.
 * This bounded exchange heuristic uses one fixed total-road envelope. */
export function relieveCourierRoutes<T extends { id: string }>(
  input: T[][],
  weights: number[],
  distance: (a: T, b: T) => number,
  distanceLimit: number,
): T[][] {
  if (weights.length !== input.length || weights.some((weight) => !Number.isFinite(weight) || weight < 0)
    || !Number.isFinite(distanceLimit) || distanceLimit < 0) {
    throw new Error('Invalid courier relief dimensions, weights or road limit.')
  }
  const routes = input.map((route) => [...route])
  if (routes.length < 2 || weights.every((weight) => Math.abs(weight - weights[0]) < 1e-9)) return routes

  const roads = new Map<T, Map<T, number>>()
  function road(a: T, b: T) {
    let row = roads.get(a)
    if (!row) { row = new Map(); roads.set(a, row) }
    if (!row.has(b)) {
      const value = distance(a, b)
      row.set(b, Number.isFinite(value) && value >= 0 ? value : Infinity)
    }
    return row.get(b)!
  }
  const cost = (route: T[]) => route.slice(1).reduce((sum, task, index) => sum + road(route[index], task), 0)
  let positions = 0, exhausted = false
  type Block = { route: number; start: number; size: number; items: T[]; remaining: T[]; remainingCost: number; saving: number }
  type Insertion = { cost: number; position: number; items: T[] }

  function insertion(base: T[], baseCost: number, items: T[]): Insertion | undefined {
    let best: Insertion | undefined
    const orientations = items.length > 1 ? [items, [...items].reverse()] : [items]
    for (const oriented of orientations) {
      const internal = cost(oriented)
      if (!Number.isFinite(internal)) continue
      for (let position = 0; position <= base.length; position++) {
        if (positions >= POSITION_BUDGET) { exhausted = true; return undefined }
        positions++
        const before = base[position - 1], after = base[position]
        const next = baseCost + internal + (before ? road(before, oriented[0]) : 0)
          + (after ? road(oriented[oriented.length - 1], after) : 0)
          - (before && after ? road(before, after) : 0)
        if (Number.isFinite(next) && (!best || next < best.cost - EPSILON)) {
          best = { cost: next, position, items: oriented }
        }
      }
    }
    return best
  }

  for (let round = 0; round < ROUND_LIMIT && !exhausted; round++) {
    const costs = routes.map(cost), total = costs.reduce((sum, value) => sum + value, 0)
    // An unknown/disconnected road is never interpreted as zero or as an
    // infinite opportunity to improve. The caller keeps its existing layout.
    if (!Number.isFinite(total)) return routes
    const blocks: Block[][] = routes.map((route, r) => {
      const available: Block[] = []
      for (let size = 1; size <= Math.min(3, route.length); size++) {
        for (let start = 0; start + size <= route.length; start++) {
          const remaining = [...route.slice(0, start), ...route.slice(start + size)]
          const remainingCost = cost(remaining)
          if (Number.isFinite(remainingCost)) available.push({ route: r, start, size,
            items: route.slice(start, start + size), remaining, remainingCost, saving: costs[r] - remainingCost })
        }
      }
      return available
    })
    const jobs: { high: Block; low: number; priority: number }[] = []
    for (let high = 0; high < routes.length; high++) for (let low = 0; low < routes.length; low++) {
      if (weights[high] <= weights[low] + 1e-9 || !routes[low].length) continue
      for (const block of blocks[high]) if (block.size <= routes[low].length) {
        jobs.push({ high: block, low, priority: (weights[high] - weights[low]) * block.saving })
      }
    }
    // Look at costly branches of the larger shares before the global budget
    // runs out; deterministic indices break ties, not the parcel labels.
    jobs.sort((a, b) => b.priority - a.priority || a.high.route - b.high.route
      || a.low - b.low || a.high.size - b.high.size || a.high.start - b.high.start)
    let best: { high: Block; low: Block; intoHigh: Insertion; intoLow: Insertion; weightedSaving: number; totalSaving: number } | undefined
    for (const { high, low: lowRoute } of jobs) {
      for (const low of blocks[lowRoute]) {
        if (low.size !== high.size) continue
        const intoHigh = insertion(high.remaining, high.remainingCost, low.items)
        if (exhausted) break
        if (!intoHigh) continue
        const intoLow = insertion(low.remaining, low.remainingCost, high.items)
        if (exhausted) break
        if (!intoLow) continue
        const totalSaving = costs[high.route] + costs[low.route] - intoHigh.cost - intoLow.cost
        if (total - totalSaving > distanceLimit + EPSILON) continue
        const weightedSaving = weights[high.route] * (costs[high.route] - intoHigh.cost)
          + weights[low.route] * (costs[low.route] - intoLow.cost)
        if (weightedSaving < -EPSILON || (weightedSaving <= EPSILON && totalSaving <= EPSILON)) continue
        if (!best || weightedSaving > best.weightedSaving + EPSILON
          || (Math.abs(weightedSaving - best.weightedSaving) <= EPSILON && totalSaving > best.totalSaving + EPSILON)) {
          best = { high, low, intoHigh, intoLow, weightedSaving, totalSaving }
        }
      }
      if (exhausted) break
    }
    if (!best) break
    const { high, low, intoHigh, intoLow } = best
    routes[high.route] = [...high.remaining.slice(0, intoHigh.position), ...intoHigh.items, ...high.remaining.slice(intoHigh.position)]
    routes[low.route] = [...low.remaining.slice(0, intoLow.position), ...intoLow.items, ...low.remaining.slice(intoLow.position)]
  }
  return routes
}
