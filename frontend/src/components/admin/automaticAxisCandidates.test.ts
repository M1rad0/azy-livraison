import { describe, expect, it, vi } from 'vitest'
import { axisPartitionCandidates } from './automaticAxisCandidates'

const tasks = Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, position: i }))
const groups = tasks.map((task) => ({ items: [task] }))
const distance = (a: typeof tasks[number], b: typeof tasks[number]) => Math.abs(a.position - b.position)

describe('candidats géographiques complémentaires', () => {
  it('énumère les 25 partitions uniques de cinq axes en trois tournées complètes', () => {
    const before = structuredClone({ tasks, groups })
    const candidates = axisPartitionCandidates(groups, tasks, 3, distance)
    expect(candidates).toHaveLength(25)
    const keys = candidates.map((routes) => {
      expect(routes).toHaveLength(3)
      expect(routes.every((route) => route.length > 0)).toBe(true)
      expect(routes.flat().map((task) => task.id).sort()).toEqual(tasks.map((task) => task.id))
      return routes.map((route) => route.map((task) => task.id).sort().join(',')).sort().join('|')
    })
    expect(new Set(keys).size).toBe(25)
    expect({ tasks, groups }).toEqual(before)
    expect(candidates[0][0][0]).toBe(tasks[0])
    const other = candidates.find((candidate) => candidate !== candidates[0] && candidate.some((route) => route[0] === candidates[0][0][0]))!
    const originalLength = other.flat().length
    candidates[0][0].pop()
    expect(other.flat()).toHaveLength(originalLength)
  })

  it('ordonne les routes ouvertes selon les routes orientées, sans retour imposé', () => {
    const points = tasks.slice(0, 3)
    const roads = [[0, 50, 2], [50, 0, 50], [50, 2, 0]]
    const candidates = axisPartitionCandidates([{ items: points }], points, 1, (a, b) => roads[a.position][b.position])
    expect(candidates.map((routes) => routes.map((route) => route.map((task) => task.id)))).toEqual([[['p0', 'p2', 'p1']]])
  })

  it('écarte les routes déconnectées plutôt que créer une liaison fictive', () => {
    const points = tasks.slice(0, 2)
    expect(axisPartitionCandidates([{ items: points }], points, 1, () => Infinity)).toEqual([])
    expect(axisPartitionCandidates(points.map((task) => ({ items: [task] })), points, 2, () => Infinity)).toHaveLength(1)
  })

  it('améliore un détour en respectant aussi le sens des liaisons internes inversées', () => {
    const points = tasks.slice(0, 4)
    const roads = [
      [0, 2, 3, 100],
      [100, 0, 2, 1],
      [100, .5, 0, 2],
      [100, 100, 100, 0],
    ]
    const candidates = axisPartitionCandidates([{ items: points }], points, 1, (a, b) => roads[a.position][b.position])
    expect(candidates[0][0].map((task) => task.id)).toEqual(['p0', 'p2', 'p1', 'p3'])
  })

  it('ignore les configurations non complètes et les nombres de routes impossibles', () => {
    const roads = vi.fn(distance)
    expect(axisPartitionCandidates(groups, tasks, 6, roads)).toEqual([])
    expect(axisPartitionCandidates(groups, tasks, 0, roads)).toEqual([])
    expect(axisPartitionCandidates(groups.slice(1), tasks, 3, roads)).toEqual([])
    expect(axisPartitionCandidates([{ items: [tasks[0], tasks[0]] }], tasks.slice(0, 2), 1, roads)).toEqual([])
    expect(roads).not.toHaveBeenCalled()
  })

  it('reste borné sur 220 colis et ne répète pas les calculs routiers entre candidats', () => {
    const points = Array.from({ length: 220 }, (_, i) => ({ id: `p${String(i).padStart(3, '0')}`, position: i }))
    const axes = Array.from({ length: 5 }, (_, i) => ({ items: points.filter((_, index) => index % 5 === i) }))
    let calls = 0
    const candidates = axisPartitionCandidates(axes, points, 3, (a, b) => { calls++; return distance(a, b) })
    expect(candidates).toHaveLength(25)
    expect(candidates.every((routes) => routes.flat().length === 220)).toBe(true)
    expect(calls).toBe(220 * 219)
  })
})
