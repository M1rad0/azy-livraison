import type { ConfirmedLocation } from '../../api/admin'

const COLORS = ['#e46824', '#3866a6', '#8a5aaa', '#268678', '#b84c70', '#99732e', '#4a7b98', '#8e6654']

export function manualDispatchCourierColor(id: string) {
  let hash = 2166136261
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return COLORS[(hash >>> 0) % COLORS.length]
}

export function validPosition(point?: ConfirmedLocation) {
  return !!point && Number.isFinite(point.latitude) && Number.isFinite(point.longitude)
    && Math.abs(point.latitude) <= 90 && Math.abs(point.longitude) <= 180
}

function distance(a: ConfirmedLocation, b: ConfirmedLocation) {
  const north = (a.latitude - b.latitude) * 111_195
  const east = (a.longitude - b.longitude) * 111_195 * Math.cos(b.latitude * Math.PI / 180)
  return Math.hypot(north, east)
}

export type GeographicAxis = 'Centre' | 'Nord' | 'Est' | 'Sud' | 'Ouest'

const AXES: GeographicAxis[] = ['Centre', 'Nord', 'Est', 'Sud', 'Ouest']

/** Local reference for delivery axes, independent of the exchange or collection points. */
export function geographicalCenter<T extends { location: ConfirmedLocation }>(items: T[]): ConfirmedLocation | undefined {
  const valid = items.filter((item) => validPosition(item.location))
    .sort((a, b) => a.location.latitude - b.location.latitude || a.location.longitude - b.location.longitude)
  if (!valid.length) return undefined
  return {
    latitude: valid.reduce((total, item) => total + item.location.latitude, 0) / valid.length,
    longitude: valid.reduce((total, item) => total + item.location.longitude, 0) / valid.length,
  }
}

/** A soft geographic hint, never an assignment constraint. Diagonal ties belong to north/south. */
export function geographicAxis(location: ConfirmedLocation, center: ConfirmedLocation): GeographicAxis | null {
  if (!validPosition(location) || !validPosition(center)) return null
  if (distance(location, center) < 700) return 'Centre'
  const north = location.latitude - center.latitude
  const east = (location.longitude - center.longitude) * Math.cos(center.latitude * Math.PI / 180)
  return Math.abs(north) >= Math.abs(east) ? (north >= 0 ? 'Nord' : 'Sud') : (east >= 0 ? 'Est' : 'Ouest')
}

function stablePointOrder<T extends { id: string; location: ConfirmedLocation }>(a: T, b: T) {
  const aValid = validPosition(a.location), bValid = validPosition(b.location)
  if (aValid !== bValid) return aValid ? -1 : 1
  return (aValid ? b.location.latitude - a.location.latitude || a.location.longitude - b.location.longitude : 0)
    || a.id.localeCompare(b.id)
}

/** A presentation aid only: at most five axes, without assignment, capacity or route constraints. */
export function groupByGeography<T extends { id: string; location: ConfirmedLocation }>(
  items: T[], center: ConfirmedLocation,
): { label: string; items: T[] }[] {
  const axes = new Map<GeographicAxis, T[]>()
  const invalid: T[] = []
  for (const item of [...items].sort(stablePointOrder)) {
    const axis = geographicAxis(item.location, center)
    if (axis === null) { invalid.push(item); continue }
    const members = axes.get(axis)
    if (members) members.push(item)
    else axes.set(axis, [item])
  }
  const result = AXES.flatMap((axis) => axes.has(axis) ? [{ label: axis as string, items: axes.get(axis)! }] : [])
  if (invalid.length) result.push({ label: 'Localisation à vérifier', items: invalid })
  return result
}

/** Delivery destinations define their own reference, so moving a meeting point changes no axis. */
export function deliveryAxes<T extends { id: string; location: ConfirmedLocation }>(items: T[]): { label: string; items: T[] }[] {
  const center = geographicalCenter(items)
  if (center) return groupByGeography(items, center)
  return items.length ? [{ label: 'Localisation à vérifier', items: [...items].sort(stablePointOrder) }] : []
}
