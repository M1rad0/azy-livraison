package com.azylivraison.dailyworkflow.domain;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

import com.azylivraison.delivery.domain.ConfirmedLocation;
import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import com.azylivraison.delivery.domain.DeliveryPackageStatus;
import com.azylivraison.delivery.domain.DeliveryRequestKind;
import com.azylivraison.delivery.domain.DeliveryTimePreference;
import com.azylivraison.pricing.domain.PricingDistanceMode;

public record DailyPackageRecord(
        UUID packageId,
        UUID deliveryRequestId,
        UUID ownerAccountId,
        String ownerDisplayName,
        String ownerPhone,
        DeliveryRequestKind requestKind,
        LocalDate requestedDate,
        ConfirmedLocation pickup,
        int sequenceNumber,
        String recipientName,
        boolean faritra,
        ConfirmedLocation destination,
        String contact,
        long amountToCollectAriary,
        boolean mobileMoneyPaid,
        UUID pricingZoneId,
        String pricingZoneName,
        Long deliveryFeeAriary,
        Long distanceFromCenterMeters,
        PricingDistanceMode pricingDistanceMode,
        Long finalDeliveryFeeAriary,
        String deliveryFeeOverrideReason,
        Instant deliveryFeeOverriddenAt,
        long deliveryFeeVersion,
        DeliveryPackageStatus technicalStatus,
        String unassignedReason,
        DeliveryPackageOutcome finalOutcome,
        Long actualCollectedAriary,
        String outcomeNote,
        Instant outcomeRecordedAt,
        Instant returnCompletedAt,
        UUID carriedForwardFromPackageId,
        UUID carriedForwardToPackageId,
        UUID dispatchPlanId,
        UUID distributorCourierId,
        String distributorCourierName,
        UUID actualCourierId,
        String actualCourierName,
        String actualCourierContact,
        String actualCourierVehicleType,
        Instant estimatedDeliveryAt,
        Instant priorityAt,
        long version,
        LocalTime desiredDeliveryTime,
        LocalTime desiredDeliveryEndTime,
        DeliveryTimePreference deliveryTimePreference,
        LocalTime pickupTime, String pickupContact, String pickupNote, String deliveryComment, String packageContent, String sellerPageName,
        DeliveryPackageOutcome followUpOutcome, UUID followUpCourierId, String followUpCourierName,
        String followUpCourierContact, Instant followUpReturnCompletedAt) {

    public DailyPackageRecord(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId,
            String ownerDisplayName, String ownerPhone, DeliveryRequestKind requestKind, LocalDate requestedDate,
            ConfirmedLocation pickup, int sequenceNumber, String recipientName, boolean faritra,
            ConfirmedLocation destination, String contact, long amountToCollectAriary, boolean mobileMoneyPaid,
            UUID pricingZoneId, String pricingZoneName, Long deliveryFeeAriary, Long distanceFromCenterMeters,
            PricingDistanceMode pricingDistanceMode, Long finalDeliveryFeeAriary, String deliveryFeeOverrideReason,
            Instant deliveryFeeOverriddenAt, long deliveryFeeVersion, DeliveryPackageStatus technicalStatus,
            String unassignedReason, DeliveryPackageOutcome finalOutcome, Long actualCollectedAriary,
            String outcomeNote, Instant outcomeRecordedAt, Instant returnCompletedAt,
            UUID carriedForwardFromPackageId, UUID carriedForwardToPackageId, UUID dispatchPlanId,
            UUID distributorCourierId, String distributorCourierName, UUID actualCourierId,
            String actualCourierName, String actualCourierContact, String actualCourierVehicleType,
            Instant estimatedDeliveryAt, Instant priorityAt, long version, LocalTime desiredDeliveryTime,
            LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference) {
        this(packageId, deliveryRequestId, ownerAccountId, ownerDisplayName, ownerPhone, requestKind, requestedDate,
                pickup, sequenceNumber, recipientName, faritra, destination, contact, amountToCollectAriary,
                mobileMoneyPaid, pricingZoneId, pricingZoneName, deliveryFeeAriary, distanceFromCenterMeters,
                pricingDistanceMode, finalDeliveryFeeAriary, deliveryFeeOverrideReason, deliveryFeeOverriddenAt,
                deliveryFeeVersion, technicalStatus, unassignedReason, finalOutcome, actualCollectedAriary,
                outcomeNote, outcomeRecordedAt, returnCompletedAt, carriedForwardFromPackageId,
                carriedForwardToPackageId, dispatchPlanId, distributorCourierId, distributorCourierName,
                actualCourierId, actualCourierName, actualCourierContact, actualCourierVehicleType,
                estimatedDeliveryAt, priorityAt, version, desiredDeliveryTime, desiredDeliveryEndTime,
                deliveryTimePreference, null, null, null, null, null, null, null, null, null, null, null);
    }

    public boolean finalState() {
        return finalOutcome != null;
    }

    public boolean deliveryFeeCharged() {
        return finalOutcome == DeliveryPackageOutcome.DELIVERED
                || finalOutcome == DeliveryPackageOutcome.RETURN_TO_SENDER;
    }

    public long recoveredAriary() {
        if (finalOutcome != null && finalOutcome.cancellationLike()) return 0;
        return actualCollectedAriary == null ? 0 : actualCollectedAriary;
    }

    public long chargedDeliveryFeeAriary() {
        Long appliedFee = finalDeliveryFeeAriary == null ? deliveryFeeAriary : finalDeliveryFeeAriary;
        return deliveryFeeCharged() && appliedFee != null ? appliedFee : 0;
    }

    public long amountToRemitAriary() {
        return Math.subtractExact(recoveredAriary(), chargedDeliveryFeeAriary());
    }
}
