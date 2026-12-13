import { describe, expect, it } from 'vitest'
import { deliveryLoadTargets, equalDeliveryLoadShares, validateDeliveryLoadShares } from './deliveryLoadShares'

const couriers = (values: Array<number | null | undefined>) => values.map((deliveryLoadPercent, index) => ({ courierId: `c${index + 1}`, deliveryLoadPercent }))

describe('charges indicatives des livraisons', () => {
  it('répartit exactement 100 % sans erreur de décimales', () => {
    expect(equalDeliveryLoadShares(couriers([undefined, undefined, undefined]))).toEqual({ c1: 33.34, c2: 33.33, c3: 33.33 })
    expect(validateDeliveryLoadShares(couriers([33.34, 33.33, 33.33]))).toBeUndefined()
    expect(deliveryLoadTargets(couriers([undefined, undefined, undefined]), 9)).toEqual({ c1: 3, c2: 3, c3: 3 })
  })
  it('applique les parts au total des colis, pas seulement au reste après avoir donné un colis à chacun', () => {
    expect(deliveryLoadTargets(couriers([80, 10, 10]), 10)).toEqual({ c1: 8, c2: 1, c3: 1 })
    expect(deliveryLoadTargets(couriers([99.98, .01, .01]), 4)).toEqual({ c1: 2, c2: 1, c3: 1 })
  })
  it('priorise les plus grandes parts si les colis sont moins nombreux que les livreurs', () => {
    expect(deliveryLoadTargets(couriers([10, 20, 70]), 2)).toEqual({ c1: 0, c2: 1, c3: 1 })
    expect(deliveryLoadTargets(couriers([10, 20, 70]), 0)).toEqual({ c1: 0, c2: 0, c3: 0 })
  })
  it.each([[50, 40], [50, undefined], [0, 100], [-1, 101], [NaN, 50], [Infinity, 50], [33.333, 66.667], [50.000000001, 49.999999999], [.0000000001, 100]])('refuse la configuration invalide %j', (...shares) => {
    expect(validateDeliveryLoadShares(couriers(shares))).toBeDefined()
    expect(() => deliveryLoadTargets(couriers(shares), 10)).toThrow()
  })
  it('conserve toujours un total entier exact et un colis par livreur quand il y en a assez', () => {
    for (const shares of [[80, 10, 10], [33.34, 33.33, 33.33], [99.98, .01, .01], [1, 24, 75]]) {
      for (let count = 3; count <= 100; count++) {
        const targets = Object.values(deliveryLoadTargets(couriers(shares), count))
        expect(targets.reduce((a, b) => a + b, 0)).toBe(count)
        expect(targets.every((value) => Number.isInteger(value) && value >= 1)).toBe(true)
      }
    }
  })
})
