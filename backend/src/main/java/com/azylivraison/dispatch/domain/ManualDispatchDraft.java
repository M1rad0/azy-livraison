package com.azylivraison.dispatch.domain;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.planning.domain.Location;
import com.azylivraison.planning.domain.VehicleType;

/** Immutable business inputs plus the administrator's editable assignments. */
public record ManualDispatchDraft(
        UUID id, LocalDate serviceDate, long version, String status, Step step,
        Location hub, List<DraftCourier> couriers, List<DispatchSourcePackage> packages,
        List<Pickup> pickups, List<Collection> collections, List<Delivery> deliveries,
        UUID finalPlanId, DeliveryAutomationMode deliveryAutomationMode,
        BigDecimal salariedDeliveryLoadPercent, BigDecimal reliefDeliveryLoadPercent) {

    public ManualDispatchDraft {
        couriers = List.copyOf(couriers);
        packages = List.copyOf(packages);
        pickups = List.copyOf(pickups);
        collections = List.copyOf(collections);
        deliveries = List.copyOf(deliveries);
        // Absent fields belong to pre-automation snapshots: keep their custom
        // targets, independently of the current profile or global configuration.
        deliveryAutomationMode = deliveryAutomationMode == null ? DeliveryAutomationMode.CUSTOM : deliveryAutomationMode;
        salariedDeliveryLoadPercent = salariedDeliveryLoadPercent == null ? BigDecimal.valueOf(70) : salariedDeliveryLoadPercent;
        reliefDeliveryLoadPercent = reliefDeliveryLoadPercent == null ? BigDecimal.valueOf(30) : reliefDeliveryLoadPercent;
    }

    public ManualDispatchDraft(UUID id, LocalDate serviceDate, long version, String status, Step step,
            Location hub, List<DraftCourier> couriers, List<DispatchSourcePackage> packages,
            List<Pickup> pickups, List<Collection> collections, List<Delivery> deliveries, UUID finalPlanId) {
        this(id, serviceDate, version, status, step, hub, couriers, packages, pickups, collections, deliveries,
                finalPlanId, null, null, null);
    }

    public enum Step { COLLECTION, DELIVERY, REVIEW }

    public record DraftCourier(
            UUID courierId, String name, String contact, VehicleType vehicleType,
            BigDecimal maxWeightKg, BigDecimal averageSpeedKmh,
            OffsetDateTime departureAt, Location departure, BigDecimal deliveryLoadPercent, CourierWorkType workType) {

        public DraftCourier(UUID courierId, String name, String contact, VehicleType vehicleType,
                BigDecimal maxWeightKg, BigDecimal averageSpeedKmh, OffsetDateTime departureAt,
                Location departure, BigDecimal deliveryLoadPercent) {
            this(courierId, name, contact, vehicleType, maxWeightKg, averageSpeedKmh,
                    departureAt, departure, deliveryLoadPercent, null);
        }

        /** Historical snapshots and callers omit load preferences: equal shares are implicit. */
        public DraftCourier(UUID courierId, String name, String contact, VehicleType vehicleType,
                BigDecimal maxWeightKg, BigDecimal averageSpeedKmh,
                OffsetDateTime departureAt, Location departure) {
            this(courierId, name, contact, vehicleType, maxWeightKg, averageSpeedKmh,
                    departureAt, departure, null);
        }

        /** Null remains distinguishable in additive layout requests, but old
         * snapshots are effectively salaried, never re-read from today's profile. */
        public CourierWorkType effectiveWorkType() {
            return workType == null ? CourierWorkType.SALARIED : workType;
        }
    }

    public record Pickup(String id, Location location, List<UUID> packageIds) {
        public Pickup { packageIds = List.copyOf(packageIds); }
    }

    public record Collection(String pickupId, UUID courierId, int order) { }
    public record Delivery(UUID packageId, UUID courierId, int order) { }

    public ManualDispatchDraft withLayout(
            long nextVersion, String nextStatus, Step nextStep, List<DraftCourier> nextCouriers,
            List<Collection> nextCollections, List<Delivery> nextDeliveries, UUID planId) {
        return withLayout(nextVersion, nextStatus, nextStep, nextCouriers, nextCollections,
                nextDeliveries, planId, deliveryAutomationMode);
    }

    public ManualDispatchDraft withLayout(
            long nextVersion, String nextStatus, Step nextStep, List<DraftCourier> nextCouriers,
            List<Collection> nextCollections, List<Delivery> nextDeliveries, UUID planId,
            DeliveryAutomationMode nextMode) {
        return new ManualDispatchDraft(id, serviceDate, nextVersion, nextStatus, nextStep,
                hub, nextCouriers, packages, pickups, nextCollections, nextDeliveries, planId,
                nextMode, salariedDeliveryLoadPercent, reliefDeliveryLoadPercent);
    }
}
