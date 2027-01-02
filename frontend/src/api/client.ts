import type { ClientFinance, DailyReportFormat } from './admin'
import type { PricingDistanceMode } from './pricing'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api'

export interface ClientLocation {
  label: string
  query?: string
  latitude: number
  longitude: number
}

export interface ClientDefaultPickup {
  label: string
  destinationQuery?: string
  latitude: number
  longitude: number
}

export interface ClientProfile {
  facebookName?: string | null
  facebookUrl?: string | null
  accountId: string
  username: string
  displayName: string
  phone: string
  defaultPickup: ClientDefaultPickup | null
  expressDeliveryEnabled?: boolean
  contactNumbers?: ClientContactNumber[]
  payoutDestinations?: ClientPayoutDestination[]
  version: number
}

export interface ClientContactNumber {
  id: string
  label?: string | null
  number: string
  priority: number
  active: boolean
}

export interface ClientPayoutDestination {
  id: string
  operator: string
  accountHolder: string
  number: string
  priority: number
  active: boolean
}

export interface ClientContactNumberInput {
  id?: string
  label?: string | null
  number: string
  priority: number
  active: boolean
}

export interface ClientPayoutDestinationInput {
  id?: string
  operator: string
  accountHolder: string
  number: string
  priority: number
  active: boolean
}

export interface ClientReportTotals {
  packageCount: number
  deliveredCount: number
  cancelledCount: number
  postponedCount: number
  returnRequiredCount: number
  returnedToSenderCount: number
  amountCollectedAriary: number
  deliveryFeesAriary: number
  amountToRemitAriary: number
}

export interface ClientReportSummary {
  reportId: string
  serviceDate: string
  totals: ClientReportTotals
}

export interface ClientReportPackage {
  packageId: string
  recipientName: string
  recipientContact: string
  pickupLabel: string
  destinationLabel: string
  requestedDeliveryWindow?: string | null
  requestKind?: DeliveryRequestKind | null
  outcome: DeliveryPackageOutcome
  comment?: string | null
  actualAmountCollectedAriary: number
  appliedDeliveryFeeAriary: number
  amountToRemitAriary: number
  mobileMoneyPaid: boolean
  returnedToSender: boolean
}

export interface ClientDailyReport {
  reportId: string
  serviceDate: string
  clientDisplayName: string
  facebookName?: string | null
  facebookUrl?: string | null
  clientPhone?: string | null
  totals: ClientReportTotals
  packages: ClientReportPackage[]
}

export interface ClientReportDownload {
  blob: Blob
  filename: string
}

export interface UpdateClientProfileInput {
  facebookName?: string | null
  facebookUrl?: string | null
  displayName: string
  phone: string
  defaultPickup: ClientDefaultPickup | null
}

export type DeliveryRequestStatus = 'PENDING' | 'PARTIALLY_DISPATCHED' | 'DISPATCHED' | 'CANCELLED'
export type DeliveryPackageStatus = 'PENDING' | 'DISPATCHED' | 'UNASSIGNED'
export type DeliveryPackageOutcome = 'DELIVERED' | 'CANCELLED' | 'POSTPONED' | 'RETURN_TO_SENDER' | 'OMITTED'
export type PackageWeightSource = 'PROVIDED' | 'DEFAULT_SETTING'
export type DeliveryRequestKind = 'NORMAL' | 'EXPRESS'
export type ExpressDeliveryStatus = 'PENDING' | 'CONFIRMED' | 'COMPLETED'
export type DeliveryTimePreference = 'NONE' | 'CUSTOM' | 'MORNING' | 'AFTERNOON'

export interface DeliveryPackageRecord {
  id: string
  sequenceNumber: number
  recipientName: string
  faritra: boolean
  destination: ClientLocation
  contact: string
  amountToCollectAriary: number
  mobileMoneyPaid: boolean
  collectDeliveryFeeFromSeller?: boolean
  packageContent?: string | null
  deliveryComment?: string | null
  desiredDeliveryTime?: string | null
  desiredDeliveryEndTime?: string | null
  desiredDeliveryEndsNextDay?: boolean
  deliveryTimePreference?: DeliveryTimePreference
  canEdit?: boolean
  collected?: boolean
  collectionClosed?: boolean
  pricingZoneId?: string | null
  pricingZoneName?: string | null
  deliveryFeeAriary?: number | null
  calculatedDeliveryFeeAriary?: number | null
  finalDeliveryFeeAriary?: number | null
  deliveryFeeOverrideReason?: string | null
  deliveryFeeOverriddenAt?: string | null
  distanceFromCenterMeters?: number | null
  pricingDistanceMode?: PricingDistanceMode | null
  pricingZoneMaxDistanceMeters?: number | null
  pricingPolicyVersion?: number | null
  pricingPolicyId?: number | null
  baseDeliveryFeeAriary?: number | null
  weightSurchargeAriary?: number | null
  timeSurchargeAriary?: number | null
  effectiveWeightKg: number
  weightSource: PackageWeightSource
  status: DeliveryPackageStatus
  unassignedReason?: string | null
  finalOutcome?: DeliveryPackageOutcome | null
  actualCollectedAriary?: number | null
  outcomeNote?: string | null
  outcomeRecordedAt?: string | null
  returnCompletedAt?: string | null
  carriedForwardFromPackageId?: string | null
  dispatchPlanId?: string | null
  version: number
  createdAt: string
  updatedAt: string
}

export interface DeliveryPricingQuote {
  pricingPolicyId?: number
  pricingZoneId: string
  pricingZoneName: string
  deliveryFeeAriary: number
  distanceFromCenterMeters: number
  pricingZoneMaxDistanceMeters: number
  pricingPolicyVersion: number
  distanceMode: PricingDistanceMode
  requestKind?: DeliveryRequestKind
  baseDeliveryFeeAriary?: number
  effectiveWeightKg?: number
  weightSurchargeAriary?: number
  desiredDeliveryTime?: string | null
  desiredDeliveryEndTime?: string | null
  desiredDeliveryEndsNextDay?: boolean
  timeSlotLabel?: string | null
  timeSurchargeAriary?: number
  deliveryTimePreference?: DeliveryTimePreference
  matchedKeyword?: string | null
  /** Preview-only flag when an existing parcel keeps an agreed manual fee. */
  finalFeeOverridden?: boolean
}

export interface DeliveryPricingPolicy {
  id: number
  clientAccountId?: string | null
  requestKind: DeliveryRequestKind
  clientSpecific: boolean
  version: number
  distanceMode: PricingDistanceMode
  center: ClientLocation
  defaultWeightKg: number
  zones: Array<{ id: string; name: string; maxDistanceMeters: number; deliveryFeeAriary: number }>
  weightTiers: Array<{ id: string; maxWeightKg: number; surchargeAriary: number }>
  timeSlots: Array<{ id: string; label: string; startTime: string; endTime: string; surchargeAriary: number }>
  morningSurchargeAriary?: number
  afternoonSurchargeAriary?: number
  keywordRules?: Array<{ id?: string; keyword: string; deliveryFeeAriary: number }>
}

export interface CapacitySnapshot {
  limit: number
  current: number
  requested: number
  projected: number
  warning: boolean
  accepted: boolean
}

export interface DeliveryRequestRecord {
  id: string
  ownerAccountId: string
  ownerDisplayName: string
  sellerPageName?: string | null
  ownerPhone?: string | null
  requestKind?: DeliveryRequestKind
  expressStatus?: ExpressDeliveryStatus | null
  createdByAdministration?: boolean
  requestedDate: string
  pickup: ClientLocation
  pickupTime?: string | null
  pickupContact?: string | null
  pickupNote?: string | null
  capacity: CapacitySnapshot
  status: DeliveryRequestStatus
  version: number
  createdAt: string
  updatedAt: string
  packages: DeliveryPackageRecord[]
}

export interface CreateDeliveryPackageInput {
  recipientName: string
  faritra: boolean
  destination: ClientLocation
  contact: string
  amountToCollectAriary: number
  mobileMoneyPaid: boolean
  collectDeliveryFeeFromSeller?: boolean
  packageContent?: string
  deliveryComment?: string
  /** Administrator-only agreed fee; omitted for client requests. */
  manualDeliveryFeeAriary?: number
  manualDeliveryFeeReason?: string
  clearManualDeliveryFee?: boolean
  weightKg?: number
  desiredDeliveryTime?: string
  desiredDeliveryEndTime?: string
  deliveryTimePreference?: DeliveryTimePreference
}

export interface DeliveryPricingOptions {
  requestKind?: DeliveryRequestKind
  weightKg?: number
  desiredDeliveryTime?: string
  desiredDeliveryEndTime?: string
  deliveryTimePreference?: DeliveryTimePreference
}

export interface CreateDeliveryRequestInput {
  requestedDate: string
  requestKind?: DeliveryRequestKind
  pickup: ClientLocation
  pickupTime?: string
  pickupContact?: string
  pickupNote?: string
  saveAsDefaultPickup: boolean
  packages: CreateDeliveryPackageInput[]
}

export type MoveDeliveryPackageInput = { expectedVersion: number } & (
  | { targetRequestId: string; targetRequestVersion: number }
  | Pick<CreateDeliveryRequestInput, 'pickup' | 'pickupTime' | 'pickupContact' | 'pickupNote'>
)

interface ApiErrorPayload {
  code?: string
  message?: string
  violations?: Array<{ field: string; message: string }>
}

interface CapacityExceededPayload extends ApiErrorPayload {
  code: 'DAILY_CAPACITY_EXCEEDED'
  requestedDate: string
  limit: number
  current: number
  requested: number
  projected: number
  remaining: number
  excess: number
}

export class ClientApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly violations: Array<{ field: string; message: string }> = [],
  ) {
    super(message)
  }
}

export class DailyCapacityExceededError extends ClientApiError {
  constructor(
    message: string,
    public readonly requestedDate: string,
    public readonly limit: number,
    public readonly current: number,
    public readonly requested: number,
    public readonly projected: number,
    public readonly remaining: number,
    public readonly excess: number,
  ) {
    super(message, 'DAILY_CAPACITY_EXCEEDED', 409)
  }
}

async function clientRequest<T>(path: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/client/${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...init?.headers,
    },
  })
  const payload = await response.json().catch(() => undefined) as T | ApiErrorPayload | undefined

  if (!response.ok) {
    const error = (payload ?? {}) as ApiErrorPayload
    if (response.status === 409 && error.code === 'DAILY_CAPACITY_EXCEEDED') {
      const capacity = error as CapacityExceededPayload
      throw new DailyCapacityExceededError(
        capacity.message ?? 'La capacité maximale de cette journée est atteinte.',
        capacity.requestedDate,
        capacity.limit,
        capacity.current,
        capacity.requested,
        capacity.projected,
        capacity.remaining,
        capacity.excess,
      )
    }
    throw new ClientApiError(
      error.message ?? `La requête a échoué avec le statut ${response.status}.`,
      error.code ?? 'CLIENT_API_ERROR',
      response.status,
      error.violations ?? [],
    )
  }

  return payload as T
}

export function getClientProfile(accessToken: string): Promise<ClientProfile> {
  return clientRequest<ClientProfile>('profile', accessToken)
}

export function updateClientProfile(
  input: UpdateClientProfileInput,
  accessToken: string,
): Promise<ClientProfile> {
  return clientRequest<ClientProfile>('profile', accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function updateClientContactNumbers(
  version: number,
  items: ClientContactNumberInput[],
  accessToken: string,
): Promise<ClientProfile> {
  return clientRequest<ClientProfile>('profile/contact-numbers', accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, items }),
  })
}

export function updateClientPayoutDestinations(
  version: number,
  items: ClientPayoutDestinationInput[],
  accessToken: string,
): Promise<ClientProfile> {
  return clientRequest<ClientProfile>('profile/payout-destinations', accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, items }),
  })
}

export function listDeliveryRequests(accessToken: string): Promise<DeliveryRequestRecord[]> {
  return clientRequest<DeliveryRequestRecord[]>('delivery-requests', accessToken)
}

export function listPackageMoveTargets(requestId: string, accessToken: string, signal: AbortSignal) {
  return clientRequest<DeliveryRequestRecord[]>(`delivery-requests/${encodeURIComponent(requestId)}/move-targets`, accessToken, { signal })
}

export function moveDeliveryPackage(packageId: string, input: MoveDeliveryPackageInput, accessToken: string) {
  return clientRequest<DeliveryRequestRecord>(`delivery-packages/${encodeURIComponent(packageId)}/move`, accessToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
}

export function addDeliveryPackage(requestId: string, expectedVersion: number, packageInput: CreateDeliveryPackageInput, accessToken: string) {
  return clientRequest<DeliveryRequestRecord>(`delivery-requests/${encodeURIComponent(requestId)}/packages`, accessToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion, packageInput }),
  })
}

export function createDeliveryRequest(
  input: CreateDeliveryRequestInput,
  accessToken: string,
): Promise<DeliveryRequestRecord> {
  return clientRequest<DeliveryRequestRecord>('delivery-requests', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function cancelDeliveryPackage(
  packageId: string,
  version: number,
  accessToken: string,
): Promise<void> {
  return clientRequest<void>(`delivery-packages/${encodeURIComponent(packageId)}/cancel`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
  })
}

export function quoteDeliveryPrice(
  destination: ClientLocation,
  accessToken: string,
  signal?: AbortSignal,
  options: DeliveryPricingOptions = {},
): Promise<DeliveryPricingQuote> {
  return clientRequest<DeliveryPricingQuote>('delivery-pricing/quote', accessToken, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destination, ...options }),
  })
}

export function updateDeliveryPackage(packageId: string, expectedVersion: number, input: CreateDeliveryPackageInput, accessToken: string) {
  return clientRequest<DeliveryRequestRecord>(`delivery-packages/${encodeURIComponent(packageId)}`, accessToken, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion, ...input }),
  })
}

export function rescheduleDeliveryPackage(packageId: string, expectedVersion: number, requestedDate: string, accessToken: string) {
  return clientRequest<DeliveryRequestRecord>(`delivery-packages/${encodeURIComponent(packageId)}/reschedule`, accessToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedVersion, requestedDate }),
  })
}

export function getClientPricingPolicies(accessToken: string): Promise<DeliveryPricingPolicy[]> {
  return clientRequest<DeliveryPricingPolicy[]>('delivery-pricing/policies', accessToken)
}

async function publicPricingRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/public/pricing/${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...init?.headers },
  })
  const payload = await response.json().catch(() => undefined) as T | ApiErrorPayload | undefined
  if (!response.ok) {
    const error = payload as ApiErrorPayload | undefined
    throw new ClientApiError(error?.message ?? 'Le tarif est indisponible.', error?.code ?? 'PUBLIC_PRICING_ERROR', response.status)
  }
  return payload as T
}

export function getPublicPricingPolicies(): Promise<DeliveryPricingPolicy[]> {
  return publicPricingRequest<DeliveryPricingPolicy[]>('policies')
}

export function quotePublicDeliveryPrice(
  destination: ClientLocation,
  requestKind: DeliveryRequestKind,
  signal?: AbortSignal,
): Promise<DeliveryPricingQuote> {
  return publicPricingRequest<DeliveryPricingQuote>('quote', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destination, requestKind }),
  })
}

export function listClientReports(accessToken: string): Promise<ClientReportSummary[]> {
  return clientRequest<ClientReportSummary[]>('reports', accessToken)
}

export function getClientFinance(accessToken: string): Promise<ClientFinance> {
  return clientRequest<ClientFinance>('finance', accessToken)
}

export function getClientReport(serviceDate: string, accessToken: string): Promise<ClientDailyReport> {
  return clientRequest<ClientDailyReport>(`reports/${encodeURIComponent(serviceDate)}`, accessToken)
}

export async function downloadClientReport(
  serviceDate: string,
  format: DailyReportFormat,
  accessToken: string,
): Promise<ClientReportDownload> {
  const response = await fetch(`${API_BASE_URL}/client/reports/${encodeURIComponent(serviceDate)}.${format}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined) as ApiErrorPayload | undefined
    throw new ClientApiError(
      payload?.message ?? `Le rapport n’a pas pu être téléchargé (${response.status}).`,
      payload?.code ?? 'CLIENT_REPORT_DOWNLOAD_FAILED',
      response.status,
      payload?.violations ?? [],
    )
  }
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const utf8Name = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const simpleName = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  const extension = format === 'image'
    ? response.headers.get('Content-Type')?.includes('application/zip') ? 'zip' : 'png'
    : format
  return {
    blob: await response.blob(),
    filename: decodeURIComponent(utf8Name ?? simpleName ?? `rapport-${serviceDate}.${extension}`),
  }
}

export async function downloadClientPaymentProof(
  paymentId: string,
  accessToken: string,
): Promise<ClientReportDownload> {
  const response = await fetch(`${API_BASE_URL}/client/finance/payments/${encodeURIComponent(paymentId)}/proof`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined) as ApiErrorPayload | undefined
    throw new ClientApiError(
      payload?.message ?? `Le justificatif n’a pas pu être téléchargé (${response.status}).`,
      payload?.code ?? 'CLIENT_PAYMENT_PROOF_DOWNLOAD_FAILED',
      response.status,
      payload?.violations ?? [],
    )
  }
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const utf8Name = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const simpleName = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  return {
    blob: await response.blob(),
    filename: decodeURIComponent(utf8Name ?? simpleName ?? `justificatif-${paymentId}`),
  }
}
