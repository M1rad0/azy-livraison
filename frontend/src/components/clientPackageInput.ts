import type { ClientLocation, CreateDeliveryPackageInput } from '../api/client'
import type { Location } from '../api/csvImports'
import { normalizePhoneNumber } from '../phone'
import { packageManualFeeInput, packageWindowInput, type ClientPackageDraft } from './ClientPackageDialog'
import type { PickupDetailsDraft } from './PickupDetailsFields'

export function locationConfirmed(location: Location): boolean {
  return Number.isFinite(location.latitude) && Number.isFinite(location.longitude)
}

function apiLocation(location: Location, fallbackLabel: string): ClientLocation {
  return {
    label: location.label?.trim() || location.destinationQuery?.trim() || fallbackLabel,
    query: location.destinationQuery?.trim() || undefined,
    latitude: location.latitude as number,
    longitude: location.longitude as number,
  }
}

export function pickupInput(pickup: Location, details: PickupDetailsDraft) {
  return {
    pickup: apiLocation(pickup, 'Point de retrait'),
    pickupTime: details.pickupTime || undefined,
    pickupContact: details.pickupContact.trim() ? normalizePhoneNumber(details.pickupContact) : undefined,
    pickupNote: details.pickupNote.trim() || undefined,
  }
}

export function packageCreationInput(item: ClientPackageDraft, number: number, administration: boolean): CreateDeliveryPackageInput {
  return {
    recipientName: item.recipientName,
    faritra: item.faritra,
    destination: apiLocation(item.destination, `Livraison ${number}`),
    contact: normalizePhoneNumber(item.contact),
    amountToCollectAriary: Number(item.amountToCollectAriary),
    mobileMoneyPaid: item.mobileMoneyPaid,
    collectDeliveryFeeFromSeller: item.collectDeliveryFeeFromSeller ?? false,
    deliveryComment: item.deliveryComment?.trim() || undefined,
    ...(administration ? packageManualFeeInput(item) : {}),
    ...(item.weightKg ? { weightKg: Number(item.weightKg) } : {}),
    ...packageWindowInput(item),
  }
}
