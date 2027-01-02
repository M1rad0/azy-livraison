package com.azylivraison.dispatch.domain;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

import com.azylivraison.planning.domain.Location;
import com.azylivraison.pricing.domain.DeliveryPricingSnapshot;
import com.azylivraison.delivery.domain.DeliveryTimePreference;
import com.azylivraison.delivery.domain.DeliveryPackageOutcome;
import com.fasterxml.jackson.annotation.JsonInclude;

/** Immutable database snapshot used to assemble one optimization input. */
public record DispatchSourcePackage(
        UUID packageId,
        UUID deliveryRequestId,
        UUID ownerAccountId,
        String serviceClientName,
        LocalDate requestedDate,
        Location pickup,
        String recipientName,
        boolean faritra,
        Location destination,
        String contact,
        long amountToCollectAriary,
        boolean mobileMoneyPaid,
        DeliveryPricingSnapshot pricingSnapshot,
        BigDecimal effectiveWeightKg,
        LocalTime desiredDeliveryTime,
        LocalTime desiredDeliveryEndTime,
        DeliveryTimePreference deliveryTimePreference,
        Boolean collectDeliveryFeeFromSeller,
        @JsonInclude(JsonInclude.Include.ALWAYS) Long finalDeliveryFeeAriary,
        @JsonInclude(JsonInclude.Include.ALWAYS) UUID heldByCourierId,
        LocalTime pickupTime, String pickupContact, String pickupNote, String deliveryComment, String packageContent,
        DeliveryPackageOutcome finalOutcome,
        @JsonInclude(JsonInclude.Include.ALWAYS) String sellerPageName) {

    public DispatchSourcePackage(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId,
            String serviceClientName, LocalDate requestedDate, Location pickup, String recipientName,
            boolean faritra, Location destination, String contact, long amountToCollectAriary,
            boolean mobileMoneyPaid, DeliveryPricingSnapshot pricingSnapshot, BigDecimal effectiveWeightKg,
            LocalTime desiredDeliveryTime, LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference,
            Boolean collectDeliveryFeeFromSeller, Long finalDeliveryFeeAriary, UUID heldByCourierId,
            LocalTime pickupTime, String pickupContact, String pickupNote, String deliveryComment) {
        this(packageId, deliveryRequestId, ownerAccountId, serviceClientName, requestedDate, pickup, recipientName,
                faritra, destination, contact, amountToCollectAriary, mobileMoneyPaid, pricingSnapshot,
                effectiveWeightKg, desiredDeliveryTime, desiredDeliveryEndTime, deliveryTimePreference,
                collectDeliveryFeeFromSeller, finalDeliveryFeeAriary, heldByCourierId,
                pickupTime, pickupContact, pickupNote, deliveryComment, null, null, null);
    }

    public DispatchSourcePackage(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId,
            String serviceClientName, LocalDate requestedDate, Location pickup, String recipientName,
            boolean faritra, Location destination, String contact, long amountToCollectAriary,
            boolean mobileMoneyPaid, DeliveryPricingSnapshot pricingSnapshot, BigDecimal effectiveWeightKg,
            LocalTime desiredDeliveryTime, LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference,
            Boolean collectDeliveryFeeFromSeller, Long finalDeliveryFeeAriary, UUID heldByCourierId) {
        this(packageId, deliveryRequestId, ownerAccountId, serviceClientName, requestedDate, pickup, recipientName,
                faritra, destination, contact, amountToCollectAriary, mobileMoneyPaid, pricingSnapshot,
                effectiveWeightKg, desiredDeliveryTime, desiredDeliveryEndTime, deliveryTimePreference,
                collectDeliveryFeeFromSeller, finalDeliveryFeeAriary, heldByCourierId, null, null, null, null);
    }

    public DispatchSourcePackage(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId,
            String serviceClientName, LocalDate requestedDate, Location pickup, String recipientName,
            boolean faritra, Location destination, String contact, long amountToCollectAriary,
            boolean mobileMoneyPaid, DeliveryPricingSnapshot pricingSnapshot, BigDecimal effectiveWeightKg,
            LocalTime desiredDeliveryTime, LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference,
            Boolean collectDeliveryFeeFromSeller) {
        this(packageId, deliveryRequestId, ownerAccountId, serviceClientName, requestedDate, pickup, recipientName,
                faritra, destination, contact, amountToCollectAriary, mobileMoneyPaid, pricingSnapshot,
                effectiveWeightKg, desiredDeliveryTime, desiredDeliveryEndTime, deliveryTimePreference,
                collectDeliveryFeeFromSeller, null, null);
    }

    public DispatchSourcePackage(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId,
            String serviceClientName, LocalDate requestedDate, Location pickup, String recipientName,
            boolean faritra, Location destination, String contact, long amountToCollectAriary,
            boolean mobileMoneyPaid, DeliveryPricingSnapshot pricingSnapshot, BigDecimal effectiveWeightKg,
            LocalTime desiredDeliveryTime, LocalTime desiredDeliveryEndTime, DeliveryTimePreference deliveryTimePreference) {
        this(packageId, deliveryRequestId, ownerAccountId, serviceClientName, requestedDate, pickup, recipientName,
                faritra, destination, contact, amountToCollectAriary, mobileMoneyPaid, pricingSnapshot,
                effectiveWeightKg, desiredDeliveryTime, desiredDeliveryEndTime, deliveryTimePreference, false);
    }

    public DispatchSourcePackage {
        collectDeliveryFeeFromSeller = Boolean.TRUE.equals(collectDeliveryFeeFromSeller);
        if (deliveryTimePreference == null) deliveryTimePreference = desiredDeliveryTime == null ? DeliveryTimePreference.NONE : DeliveryTimePreference.CUSTOM;
        if (desiredDeliveryTime != null && desiredDeliveryEndTime == null) desiredDeliveryEndTime = desiredDeliveryTime.plusHours(1);
    }

    public DispatchSourcePackage(UUID packageId, UUID deliveryRequestId, UUID ownerAccountId, String serviceClientName,
            LocalDate requestedDate, Location pickup, String recipientName, boolean faritra, Location destination,
            String contact, long amountToCollectAriary, boolean mobileMoneyPaid, DeliveryPricingSnapshot pricingSnapshot,
            BigDecimal effectiveWeightKg, LocalTime desiredDeliveryTime) {
        this(packageId, deliveryRequestId, ownerAccountId, serviceClientName, requestedDate, pickup, recipientName, faritra,
                destination, contact, amountToCollectAriary, mobileMoneyPaid, pricingSnapshot, effectiveWeightKg, desiredDeliveryTime, null, null);
    }
}
