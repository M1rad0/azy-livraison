import { describe, expect, it } from 'vitest'
import { relieveCourierRoutes } from './automaticCourierRelief'

type Point = { id: string; x: number; note?: string }
const point = (x: number): Point => ({ id: `p${x}`, x, note: `untouched-${x}` })
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x)
const cost = (route: Point[], road = distance) => route.slice(1).reduce((sum, task, index) => sum + road(route[index], task), 0)
const total = (routes: Point[][], road = distance) => routes.reduce((sum, route) => sum + cost(route, road), 0)

describe('courier kilometre relief at fixed parcel counts', () => {
  it('gives the remote parcel to the small share and the dense parcels to the large one', () => {
    const input = [[point(0), point(1), point(10)], [point(2)]]
    const original = structuredClone(input)
    const next = relieveCourierRoutes(input, [1, .1], distance, total(input) * 1.2)
    expect(next.map((route) => route.length)).toEqual([3, 1])
    expect(new Set(next[0].map((task) => task.x))).toEqual(new Set([0, 1, 2]))
    expect(next[1][0].x).toBe(10)
    expect(cost(next[0])).toBe(2)
    expect(input).toEqual(original)
    expect(next).not.toBe(input)
    next.forEach((route, index) => expect(route).not.toBe(input[index]))
    next.flat().forEach((task) => expect(input.flat()).toContain(task))
  })

  it('exchanges a coherent two-parcel branch when single exchanges cannot cross the road limit', () => {
    const input = [[point(0), point(1), point(20), point(21)], [point(2), point(3)]]
    const next = relieveCourierRoutes(input, [1, .1], distance, total(input))
    expect(next.map((route) => route.length)).toEqual([4, 2])
    expect(new Set(next[0].map((task) => task.x))).toEqual(new Set([0, 1, 2, 3]))
    expect(new Set(next[1].map((task) => task.x))).toEqual(new Set([20, 21]))
    expect(total(next)).toBeLessThanOrEqual(total(input))
  })

  it('keeps directed roads valid and reinserts incoming blocks in their best orientation', () => {
    const input = [[point(0), point(1), point(20), point(21)], [point(2), point(3)]]
    const directed = (a: Point, b: Point) => b.x >= a.x ? b.x - a.x : Infinity
    const next = relieveCourierRoutes(input, [1, .1], directed, total(input, directed))
    expect(next[0].map((task) => task.x)).toEqual([0, 1, 2, 3])
    expect(next[1].map((task) => task.x)).toEqual([20, 21])
    expect(Number.isFinite(total(next, directed))).toBe(true)
  })

  it('can move a coherent three-parcel branch without changing either load', () => {
    const input = [[point(0), point(1), point(20), point(21), point(22)], [point(2), point(3), point(4)]]
    const next = relieveCourierRoutes(input, [1, .1], distance, total(input))
    expect(next.map((route) => route.length)).toEqual([5, 3])
    expect(new Set(next[0].map((task) => task.x))).toEqual(new Set([0, 1, 2, 3, 4]))
    expect(new Set(next[1].map((task) => task.x))).toEqual(new Set([20, 21, 22]))
  })

  it('preserves one fixed total-road envelope over all improvement rounds', () => {
    const input = [[point(0), point(1), point(2), point(3), point(10)], [point(-1), point(-2)]]
    const limit = total(input)
    const next = relieveCourierRoutes(input, [1, .1], distance, limit)
    expect(total(next)).toBeLessThanOrEqual(limit + .01)
    expect(next.map((route) => route.length)).toEqual([5, 2])
    expect(new Set(next.flat().map((task) => task.id))).toEqual(new Set(input.flat().map((task) => task.id)))
  })

  it('does not invent savings from unavailable roads', () => {
    const input = [[point(0), point(1)], [point(2)]]
    const next = relieveCourierRoutes(input, [1, .1], () => Infinity, 100)
    expect(next).toEqual(input)
    expect(next[0]).not.toBe(input[0])
  })

  it('leaves equal-weight routes alone and preserves empty couriers', () => {
    const input = [[point(0), point(10)], [point(1)], []]
    expect(relieveCourierRoutes(input, [1, 1, 1], distance, 12)).toEqual(input)
    const next = relieveCourierRoutes(input, [1, .1, .1], distance, 12)
    expect(next.map((route) => route.length)).toEqual([2, 1, 0])
    expect(next[2]).not.toBe(input[2])
  })

  it.each([
    { weights: [1], limit: 100 },
    { weights: [1, Number.NaN], limit: 100 },
    { weights: [1, -1], limit: 100 },
    { weights: [1, .1], limit: Number.NaN },
    { weights: [1, .1], limit: -1 },
  ])('rejects invalid dimensions or numeric settings without mutation: %j', ({ weights, limit }) => {
    const input = [[point(0), point(10)], [point(1)]]
    const original = structuredClone(input)
    expect(() => relieveCourierRoutes(input, weights, distance, limit)).toThrow()
    expect(input).toEqual(original)
  })
})
