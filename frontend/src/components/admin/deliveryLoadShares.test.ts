import { describe, expect, it } from 'vitest'
import { automaticDeliveryLoadShares, deliveryLoadTargets, equalDeliveryLoadShares, validateDeliveryLoadShares } from './deliveryLoadShares'

const couriers = (values: Array<number | null | undefined>) => values.map((deliveryLoadPercent, index) => ({ courierId: `c${index + 1}`, deliveryLoadPercent }))

describe('charges indicatives des livraisons', () => {
  it('répartit les budgets de groupe entre salariés et secours', () => {
    const group = [{ courierId: 's1', workType: 'SALARIED' as const }, { courierId: 's2', workType: 'SALARIED' as const },
      { courierId: 'r1', workType: 'RELIEF' as const }]
    expect(automaticDeliveryLoadShares(group)).toEqual({ s1: 35, s2: 35, r1: 30 })
    expect(automaticDeliveryLoadShares(group, 80, 20)).toEqual({ s1: 40, s2: 40, r1: 20 })
  })

  it('conserve exactement les deux budgets et leurs arrondis quel que soit l’ordre affiché', () => {
    const group = [{ courierId: 's3' }, { courierId: 's1' }, { courierId: 's2' },
      { courierId: 'r2', workType: 'RELIEF' as const }, { courierId: 'r1', workType: 'RELIEF' as const }]
    const shares = automaticDeliveryLoadShares(group)
    expect(shares).toEqual({ s1: 23.34, s2: 23.33, s3: 23.33, r1: 15, r2: 15 })
    expect(automaticDeliveryLoadShares([...group].reverse())).toEqual(shares)
    expect(validateDeliveryLoadShares(group.map((courier) => ({ ...courier, deliveryLoadPercent: shares[courier.courierId] })))).toBeUndefined()
  })

  it.each(['SALARIED', 'RELIEF'] as const)('partage 100 %% quand seul le groupe %s est présent', (workType) => {
    expect(automaticDeliveryLoadShares([{ courierId: 'c2', workType }, { courierId: 'c1', workType }, { courierId: 'c3', workType }]))
      .toEqual({ c1: 33.34, c2: 33.33, c3: 33.33 })
    expect(automaticDeliveryLoadShares([{ courierId: 'c1', workType }])).toEqual({ c1: 100 })
    expect(automaticDeliveryLoadShares([])).toEqual({})
  })

  it('garde une part positive pour 98 livreurs même avec le plus petit budget autorisé', () => {
    const group = Array.from({ length: 98 }, (_, index) => ({ courierId: `c${String(index).padStart(2, '0')}`,
      workType: index === 0 ? 'SALARIED' as const : 'RELIEF' as const }))
    const shares = automaticDeliveryLoadShares(group, 99, 1)
    expect(Object.values(shares).every((value) => value > 0)).toBe(true)
    expect(validateDeliveryLoadShares(group.map((courier) => ({ ...courier, deliveryLoadPercent: shares[courier.courierId] })))).toBeUndefined()
  })

  it.each([[70, 20], [0, 100], [100, 0], [70.001, 29.999], [NaN, 30]])('refuse les budgets généraux invalides %j', (salaried, relief) => {
    expect(() => automaticDeliveryLoadShares([{ courierId: 'c1' }], salaried, relief)).toThrow()
  })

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
