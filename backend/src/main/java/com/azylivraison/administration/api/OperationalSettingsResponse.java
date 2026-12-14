package com.azylivraison.administration.api;

import java.math.BigDecimal;
import java.time.Instant;

import com.azylivraison.administration.domain.ConfirmedLocation;
import com.azylivraison.administration.domain.OperationalSettings;
import com.azylivraison.planning.domain.RoutingPreset;

public record OperationalSettingsResponse(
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

    public OperationalSettingsResponse(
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

    static OperationalSettingsResponse from(OperationalSettings settings) {
        return new OperationalSettingsResponse(
                settings.dailyPackageLimit(),
                settings.defaultHub(),
                settings.defaultPackageWeightKg(),
                settings.pickupServiceMinutes(),
                settings.hubServiceMinutes(),
                settings.deliveryServiceMinutes(),
                settings.earlyToleranceMinutes(),
                settings.lateToleranceMinutes(),
                settings.optimizationTimeLimitSeconds(),
                settings.routingPreset(),
                settings.defaultCourierCommissionNumerator(),
                settings.defaultCourierCommissionDenominator(),
                settings.defaultFuelPricePerLiterAriary(),
                settings.defaultExpressReturnToPickup(),
                settings.version(),
                settings.createdAt(),
                settings.updatedAt(),
                settings.salariedDeliveryLoadPercent(),
                settings.reliefDeliveryLoadPercent());
    }
}
