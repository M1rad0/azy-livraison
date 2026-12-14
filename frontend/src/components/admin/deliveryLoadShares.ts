import type { ManualDraftCourier } from '../../api/manualDispatch'

type LoadCourier = Pick<ManualDraftCourier, 'courierId' | 'deliveryLoadPercent'>
const TOTAL_BASIS_POINTS = 10_000

function basisPoints(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100) return undefined
  return Number(value.toFixed(2)) === value ? Math.round(value * 100) : undefined
}

/** Exact hundredths, including a deterministic remainder (33.34 / 33.33 / 33.33). */
export function equalDeliveryLoadShares(couriers: ReadonlyArray<LoadCourier>): Record<string, number> {
  if (!couriers.length) return {}
  if (couriers.length > TOTAL_BASIS_POINTS) throw new Error('Trop de livreurs pour attribuer une charge positive à chacun.')
  const share = Math.floor(TOTAL_BASIS_POINTS / couriers.length)
  const remainder = TOTAL_BASIS_POINTS % couriers.length
  return Object.fromEntries(couriers.map((courier, index) => [courier.courierId, (share + (index < remainder ? 1 : 0)) / 100]))
}

/** Group budgets are apportioned in exact hundredths. A lone group gets 100%.
 * Stable identifiers, not display order, receive any rounding remainder. */
export function automaticDeliveryLoadShares(
  couriers: ReadonlyArray<Pick<ManualDraftCourier, 'courierId' | 'workType'>>,
  salariedPercent = 70,
  reliefPercent = 30,
): Record<string, number> {
  if (new Set(couriers.map((courier) => courier.courierId)).size !== couriers.length) throw new Error('Un livreur apparaît plusieurs fois.')
  const salaried = basisPoints(salariedPercent), relief = basisPoints(reliefPercent)
  if (salaried === undefined || relief === undefined || salariedPercent < 1 || reliefPercent < 1
    || salariedPercent > 99 || reliefPercent > 99 || salaried + relief !== TOTAL_BASIS_POINTS) {
    throw new Error('Les parts salariés et secours doivent être comprises entre 1 et 99 % et totaliser 100 %.')
  }
  const groups = ['SALARIED', 'RELIEF'].map((workType) => couriers
    .filter((courier) => (courier.workType ?? 'SALARIED') === workType)
    .sort((a, b) => a.courierId.localeCompare(b.courierId)))
  if (groups.flat().length !== couriers.length) throw new Error('Le type d’un livreur est invalide.')
  return Object.fromEntries(groups.flatMap((group, index) => {
    if (!group.length) return []
    const budget = groups.some((other) => !other.length) ? TOTAL_BASIS_POINTS : [salaried, relief][index]
    if (group.length > budget) throw new Error('Trop de livreurs pour attribuer une charge positive à chacun.')
    const base = Math.floor(budget / group.length), remainder = budget % group.length
    return group.map((courier, position) => [courier.courierId, (base + (position < remainder ? 1 : 0)) / 100])
  }))
}

/** Missing historical values mean equal shares; mixed missing/configured values are not valid. */
export function validateDeliveryLoadShares(couriers: ReadonlyArray<LoadCourier>): string | undefined {
  if (new Set(couriers.map((courier) => courier.courierId)).size !== couriers.length) return 'Un livreur apparaît plusieurs fois.'
  if (!couriers.some((courier) => courier.deliveryLoadPercent != null)) return undefined
  const values = couriers.map((courier) => basisPoints(courier.deliveryLoadPercent))
  if (values.some((value) => value === undefined)) return 'Indiquez une charge supérieure à 0 et inférieure ou égale à 100 %, avec deux décimales maximum, pour chaque livreur.'
  if (values.reduce<number>((sum, value) => sum + value!, 0) !== TOTAL_BASIS_POINTS) return 'Le total des charges doit être égal à 100 %.'
  return undefined
}

/** Indicative parcel counts, not capacities: no weight, collection or payment enters this calculation. */
export function deliveryLoadTargets(couriers: ReadonlyArray<LoadCourier>, packageCount: number): Record<string, number> {
  const invalid = validateDeliveryLoadShares(couriers)
  if (invalid) throw new Error(invalid)
  if (!Number.isSafeInteger(packageCount) || packageCount < 0) throw new Error('Le nombre de colis est invalide.')
  if (!couriers.length) return {}
  const defaults = equalDeliveryLoadShares(couriers)
  const items = couriers.map((courier) => ({
    id: courier.courierId,
    weight: basisPoints(courier.deliveryLoadPercent ?? defaults[courier.courierId])!,
  })).sort((a, b) => a.id.localeCompare(b.id))
  const targets = Object.fromEntries(items.map((item) => [item.id, 0]))
  if (packageCount < items.length) {
    // Maximize participation first; with too few parcels, prioritize the larger requested shares.
    for (const item of [...items].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)).slice(0, packageCount)) targets[item.id] = 1
    return targets
  }
  const ideal = Object.fromEntries(items.map((item) => [item.id, packageCount * item.weight / TOTAL_BASIS_POINTS]))
  for (const item of items) targets[item.id] = Math.max(1, Math.floor(ideal[item.id]))
  let assigned = Object.values(targets).reduce((sum, value) => sum + value, 0)
  while (assigned > packageCount) {
    const item = [...items].filter((item) => targets[item.id] > 1)
      .sort((a, b) => (targets[b.id] - ideal[b.id]) - (targets[a.id] - ideal[a.id]) || a.id.localeCompare(b.id))[0]
    targets[item.id]--; assigned--
  }
  while (assigned < packageCount) {
    const item = [...items].sort((a, b) => (ideal[b.id] - targets[b.id]) - (ideal[a.id] - targets[a.id]) || a.id.localeCompare(b.id))[0]
    targets[item.id]++; assigned++
  }
  return targets
}
