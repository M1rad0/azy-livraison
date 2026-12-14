const EPSILON = .01
const IMPROVEMENT_BUDGET = 200_000

/** Extra geographic candidates only: axes never constrain the main solver.
 * With at most five groups there are at most 52 distinct partitions. */
export function axisPartitionCandidates<T extends { id: string }>(
  groups: ReadonlyArray<{ items: ReadonlyArray<{ id: string }> }>,
  tasks: T[],
  routeCount: number,
  distance: (a: T, b: T) => number,
): T[][][] {
  const nonempty = groups.filter((group) => group.items.length)
  if (!Number.isInteger(routeCount) || routeCount < 1 || routeCount > nonempty.length
    || nonempty.length > 5 || !tasks.length) return []
  const ordered = [...tasks].sort((a, b) => a.id.localeCompare(b.id))
  const index = new Map(ordered.map((task, i) => [task.id, i]))
  const members = nonempty.map((group) => group.items.map((task) => index.get(task.id)))
  const included = members.flat()
  if (index.size !== tasks.length || included.some((node) => node === undefined)
    || included.length !== tasks.length || new Set(included).size !== tasks.length) return []

  // Cache the directed road values once. Refinements below never make extra
  // routing requests, and their total search work has a fixed global budget.
  const roads = ordered.map((a, i) => ordered.map((b, j) => {
    if (i === j) return 0
    const value = distance(a, b)
    return Number.isFinite(value) && value >= 0 ? value : Infinity
  }))
  const cost = (route: number[]) => route.slice(1).reduce((sum, node, i) => sum + roads[route[i]][node], 0)
  let evaluations = 0
  function refine(input: number[], budget: number) {
    let route = [...input]
    const localLimit = Math.min(IMPROVEMENT_BUDGET, evaluations + budget)
    for (let round = 0; round < 8 && evaluations < localLimit; round++) {
      const forward = [0], reverse = [0], blocked = [0]
      for (let i = 1; i < route.length; i++) {
        const back = roads[route[i]][route[i - 1]]
        forward.push(forward[i - 1] + roads[route[i - 1]][route[i]])
        reverse.push(reverse[i - 1] + (Number.isFinite(back) ? back : 0))
        blocked.push(blocked[i - 1] + (Number.isFinite(back) ? 0 : 1))
      }
      let best: { start: number; end: number; saving: number } | undefined
      for (let start = 0; start < route.length - 1 && evaluations < localLimit; start++) {
        for (let end = start + 1; end < route.length && evaluations < localLimit; end++) {
          evaluations++
          if (blocked[end] !== blocked[start]) continue
          const before = start ? route[start - 1] : undefined
          const after = end + 1 < route.length ? route[end + 1] : undefined
          const previous = forward[end] - forward[start]
            + (before === undefined ? 0 : roads[before][route[start]])
            + (after === undefined ? 0 : roads[route[end]][after])
          const next = reverse[end] - reverse[start]
            + (before === undefined ? 0 : roads[before][route[end]])
            + (after === undefined ? 0 : roads[route[start]][after])
          const saving = previous - next
          if (saving > EPSILON && (!best || saving > best.saving + EPSILON)) best = { start, end, saving }
        }
      }
      if (!best) break
      route = [...route.slice(0, best.start), ...route.slice(best.start, best.end + 1).reverse(), ...route.slice(best.end + 1)]
    }
    return route
  }

  const cached = new Map<number, T[] | undefined>()
  function routeFor(mask: number): T[] | undefined {
    if (cached.has(mask)) return cached.get(mask)
    const nodes = members.flatMap((group, i) => mask & (1 << i) ? group as number[] : []).sort((a, b) => a - b)
    // All starts for small routes; six distributed starts bound larger ones.
    const starts = nodes.length <= 40 ? nodes
      : Array.from({ length: 6 }, (_, i) => nodes[Math.floor(i * (nodes.length - 1) / 5)])
    const nearestCandidates: { route: number[]; length: number; start: number }[] = []
    for (const start of starts) {
      const route = [start], remaining = new Set(nodes.filter((node) => node !== start))
      while (remaining.size) {
        let nearest: number | undefined, shortest = Infinity
        for (const node of remaining) {
          const length = roads[route[route.length - 1]][node]
          if (length < shortest) { nearest = node; shortest = length }
        }
        if (nearest === undefined) break
        route.push(nearest); remaining.delete(nearest)
      }
      if (remaining.size) continue
      const length = cost(route)
      if (!Number.isFinite(length)) continue
      nearestCandidates.push({ route, length, start })
    }
    nearestCandidates.sort((a, b) => a.length - b.length || a.start - b.start)
    let best = nearestCandidates[0]?.route, minimum = nearestCandidates[0]?.length ?? Infinity
    // A slightly worse nearest-neighbour start can refine into a much better
    // path. Keep several basins, including both stable endpoint starts, rather
    // than refining only the initial winner into its own local optimum.
    const first = nearestCandidates.find((candidate) => candidate.start === starts[0])
    const last = nearestCandidates.find((candidate) => candidate.start === starts[starts.length - 1])
    const seen = new Set<string>()
    const selected = [...nearestCandidates.slice(0, 3), ...(first ? [first] : []), ...(last ? [last] : [])]
      .filter((candidate) => {
        const key = candidate.route.join(',')
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    const startedAt = evaluations
    selected.forEach((candidate, i) => {
      const remaining = Math.max(0, 20_000 - (evaluations - startedAt))
      const route = refine(candidate.route, Math.floor(remaining / (selected.length - i)))
      const length = cost(route)
      if (length < minimum - EPSILON) { best = route; minimum = length }
    })
    const result = best?.map((node) => ordered[node])
    cached.set(mask, result)
    return result
  }

  const candidates: T[][][] = []
  function partition(group: number, masks: number[]) {
    if (masks.length > routeCount || masks.length + nonempty.length - group < routeCount) return
    if (group === nonempty.length) {
      if (masks.length !== routeCount) return
      const routes = masks.map(routeFor)
      if (routes.every((route): route is T[] => route !== undefined)) candidates.push(routes.map((route) => [...route]))
      return
    }
    for (let bucket = 0; bucket < masks.length; bucket++) {
      const next = [...masks]; next[bucket] |= 1 << group
      partition(group + 1, next)
    }
    if (masks.length < routeCount) partition(group + 1, [...masks, 1 << group])
  }
  partition(0, [])
  return candidates
}
