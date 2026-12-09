import { describe, expect, it } from 'vitest'
import { deliveryAxes, geographicAxis, geographicalCenter, groupByGeography, manualDispatchCourierColor, validPosition } from './manualDispatchGeography'

const center = { latitude: -18.9, longitude: 47.52 }
const point = (id: string, north: number, east: number) => ({ id, location: {
  latitude: center.latitude + north / 111_195,
  longitude: center.longitude + east / (111_195 * Math.cos(center.latitude * Math.PI / 180)),
} })

describe('les cinq axes géographiques du dispatch', () => {
  it('distingue le centre et les quatre directions cardinales', () => {
    expect(geographicAxis(point('c', 0, 0).location, center)).toBe('Centre')
    expect(geographicAxis(point('n', 2000, 200).location, center)).toBe('Nord')
    expect(geographicAxis(point('e', 200, 2000).location, center)).toBe('Est')
    expect(geographicAxis(point('s', -2000, 200).location, center)).toBe('Sud')
    expect(geographicAxis(point('o', 200, -2000).location, center)).toBe('Ouest')
  })

  it('garde le seuil du centre à 700 mètres et classe par direction dominante aux frontières', () => {
    expect(geographicAxis(point('c', 699, 0).location, center)).toBe('Centre')
    expect(geographicAxis(point('n', 701, 0).location, center)).toBe('Nord')
    expect(geographicAxis(point('ne', 2000, 1999).location, center)).toBe('Nord')
    expect(geographicAxis(point('en', 1999, 2000).location, center)).toBe('Est')
    expect(geographicAxis({ latitude: 1, longitude: 1 }, { latitude: 0, longitude: 0 })).toBe('Nord')
    expect(geographicAxis({ latitude: -1, longitude: -1 }, { latitude: 0, longitude: 0 })).toBe('Sud')
  })

  it('ne crée jamais plus de cinq groupes localisés ni de sous-axes numérotés', () => {
    const items = [point('c', 0, 0), point('n1', 1500, 0), point('n2', 8000, 0),
      point('e1', 0, 1500), point('e2', 0, 8000), point('s', -1500, 0), point('o', 0, -1500)]
    const groups = groupByGeography(items, center)
    expect(groups.map((group) => group.label)).toEqual(['Centre', 'Nord', 'Est', 'Sud', 'Ouest'])
    expect(groups.find((group) => group.label === 'Nord')?.items.map((item) => item.id)).toEqual(['n2', 'n1'])
    expect(groups.find((group) => group.label === 'Est')?.items).toHaveLength(2)
    expect(groups.flatMap((group) => group.items)).toHaveLength(items.length)
  })

  it('préserve les objets et donne le même ordre avec une liste inversée', () => {
    const items = [point('b', 1500, 0), point('a', 1500, 0), point('c', -1500, 0), point('d', 0, 1500)]
    const original = structuredClone(items)
    const groups = groupByGeography(items, center)
    expect(groupByGeography([...items].reverse(), center)).toEqual(groups)
    expect(groups.find((group) => group.label === 'Nord')?.items[0]).toBe(items[1])
    expect(items).toEqual(original)
  })

  it('isole les coordonnées invalides sans les utiliser pour le centroïde', () => {
    const invalid = { id: 'invalid', location: { latitude: NaN, longitude: 47 } }
    const outside = { id: 'outside', location: { latitude: 91, longitude: 47 } }
    const items = [point('n', 2000, 0), point('s', -2000, 0), invalid, outside]
    expect(geographicalCenter(items)).toEqual(center)
    expect(geographicAxis(invalid.location, center)).toBeNull()
    expect(geographicAxis(center, outside.location)).toBeNull()
    const groups = deliveryAxes(items)
    expect(groups.map((group) => group.label)).toEqual(['Nord', 'Sud', 'Localisation à vérifier'])
    expect(groups.at(-1)?.items).toEqual([invalid, outside])
    expect(deliveryAxes([])).toEqual([])
    expect(geographicalCenter([invalid])).toBeUndefined()
    expect(deliveryAxes([outside, invalid])).toEqual([{ label: 'Localisation à vérifier', items: [invalid, outside] }])
  })

  it('définit les axes des destinations sans dépendre du point de rencontre ni de l’ordre reçu', () => {
    const items = [point('n', 3000, 0), point('e', 0, 3000), point('s', -3000, 0), point('o', 0, -3000), point('c', 0, 0)]
    const groups = deliveryAxes(items)
    expect(groups.map((group) => group.label)).toEqual(['Centre', 'Nord', 'Est', 'Sud', 'Ouest'])
    expect(deliveryAxes([...items].reverse())).toEqual(groups)
    expect(geographicalCenter([...items].reverse())).toEqual(geographicalCenter(items))
    const remoteMeetingPoint = { latitude: -20, longitude: 49 }
    expect(groupByGeography(items, remoteMeetingPoint)).not.toEqual(groups)
    expect(deliveryAxes(items)).toEqual(groups)
    expect(deliveryAxes([items[0]])).toEqual([{ label: 'Centre', items: [items[0]] }])
  })

  it('conserve les contrôles de positions et les couleurs stables existants', () => {
    expect(validPosition({ latitude: 0, longitude: 0 })).toBe(true)
    expect(validPosition({ latitude: -90, longitude: 180 })).toBe(true)
    expect(validPosition({ latitude: Infinity, longitude: 0 })).toBe(false)
    expect(validPosition(undefined)).toBe(false)
    expect(manualDispatchCourierColor('courier-1')).toBe(manualDispatchCourierColor('courier-1'))
    expect(manualDispatchCourierColor('courier-1')).toMatch(/^#[0-9a-f]{6}$/)
  })
})
