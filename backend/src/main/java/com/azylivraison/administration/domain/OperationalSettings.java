package com.azylivraison.administration.domain;

import java.math.BigDecimal;
import java.time.Instant;

import com.azylivraison.planning.domain.RoutingPreset;

public record OperationalSettings(
        int dailyPackageLimit,
        ConfirmedLocation defaultHub,
        BigDecimal defaultPackageWeightKg,
        int pickupServiceMinutes,
        int hubServiceMinutes,
        int deliveryServiceMinutes,
        int earlyToleranceMinutes,
        int lateToleranceMinutes,
        int optimizationTimeLimitSeconds,
        RoutingPreset routingPreset,
        int defaultCourierCommissionNumerator,
        int defaultCourierCommissionDenominator,
        long defaultFuelPricePerLiterAriary,
        boolean defaultExpressReturnToPickup,
        long version,
        Instant createdAt,
        Instant updatedAt,
        BigDecimal salariedDeliveryLoadPercent,
        BigDecimal reliefDeliveryLoadPercent) {

    public OperationalSettings(
            int dailyPackageLimit, ConfirmedLocation defaultHub, BigDecimal defaultPackageWeightKg,
            int pickupServiceMinutes, int hubServiceMinutes, int deliveryServiceMinutes,
            int earlyToleranceMinutes, int lateToleranceMinutes, int optimizationTimeLimitSeconds,
            RoutingPreset routingPreset, int defaultCourierCommissionNumerator,
            int defaultCourierCommissionDenominator, long defaultFuelPricePerLiterAriary,
            boolean defaultExpressReturnToPickup, long version, Instant createdAt, Instant updatedAt) {
        this(dailyPackageLimit, defaultHub, defaultPackageWeightKg,
                pickupServiceMinutes, hubServiceMinutes, deliveryServiceMinutes,
                earlyToleranceMinutes, lateToleranceMinutes, optimizationTimeLimitSeconds,
                routingPreset, defaultCourierCommissionNumerator, defaultCourierCommissionDenominator,
                defaultFuelPricePerLiterAriary, defaultExpressReturnToPickup, version, createdAt, updatedAt,
                BigDecimal.valueOf(70), BigDecimal.valueOf(30));
    }
}
