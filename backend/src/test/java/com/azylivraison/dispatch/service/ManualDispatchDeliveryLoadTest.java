package com.azylivraison.dispatch.service;

import static org.junit.jupiter.api.Assertions.*;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

import com.azylivraison.administration.domain.CourierWorkType;
import com.azylivraison.dispatch.domain.DeliveryAutomationMode;
import com.azylivraison.dispatch.domain.ManualDispatchDraft;
import com.azylivraison.dispatch.domain.ManualDispatchDraft.DraftCourier;
import com.azylivraison.planning.domain.Location;
import com.azylivraison.planning.domain.VehicleType;
import org.junit.jupiter.api.Test;

class ManualDispatchDeliveryLoadTest {
    @Test
    void equalSharesAlwaysAddUpExactlyAndKeepEveryCourierPositive() {
        for (int size = 1; size <= 98; size++) {
            var couriers = IntStream.range(0, size).mapToObj(i -> courier(null)).toList();
            var loaded = ManualDispatchService.equalDeliveryLoads(couriers);
            assertEquals(0, loaded.stream().map(DraftCourier::deliveryLoadPercent)
                    .reduce(BigDecimal.ZERO, BigDecimal::add).compareTo(new BigDecimal("100")));
            assertTrue(loaded.stream().allMatch(c -> c.deliveryLoadPercent().signum() > 0));
            assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(loaded));
            assertEquals(couriers.getFirst().courierId(), loaded.getFirst().courierId());
            assertNull(couriers.getFirst().deliveryLoadPercent());
        }
    }

    @Test
    void acceptsLegacyPreferencesAndExactHundredthsWithoutFloatingPointDrift() {
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(List.of(courier(null), courier(null))));
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(
                List.of(courier("33.34"), courier("33.33"), courier("33.33"))));
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(
                List.of(courier("0.01"), courier("99.99"))));
    }

    @Test
    void automaticTargetsShareTheConfiguredGroupsAndKeepOriginalCourierOrder() {
        var salaried = typedCourier(3, CourierWorkType.SALARIED);
        var relief = typedCourier(1, CourierWorkType.RELIEF);
        var otherSalaried = typedCourier(2, CourierWorkType.SALARIED);
        var loaded = ManualDispatchService.automaticDeliveryLoads(List.of(salaried, relief, otherSalaried),
                new BigDecimal("70"), new BigDecimal("30"));
        assertEquals(List.of(salaried.courierId(), relief.courierId(), otherSalaried.courierId()),
                loaded.stream().map(DraftCourier::courierId).toList());
        assertEquals(List.of(new BigDecimal("35.00"), new BigDecimal("30.00"), new BigDecimal("35.00")),
                loaded.stream().map(DraftCourier::deliveryLoadPercent).toList());
        assertEquals(CourierWorkType.RELIEF, loaded.get(1).workType());
        assertNull(relief.deliveryLoadPercent());
    }

    @Test
    void automaticRoundingIsStableByUuidWithinEachGroupAndExactlyOneHundred() {
        var couriers = List.of(typedCourier(6, CourierWorkType.RELIEF), typedCourier(3, CourierWorkType.SALARIED),
                typedCourier(4, CourierWorkType.RELIEF), typedCourier(1, CourierWorkType.SALARIED),
                typedCourier(5, CourierWorkType.RELIEF), typedCourier(2, CourierWorkType.SALARIED));
        var loaded = ManualDispatchService.automaticDeliveryLoads(couriers, new BigDecimal("70.01"), new BigDecimal("29.99"));
        Map<UUID, BigDecimal> shares = loaded.stream().collect(java.util.stream.Collectors.toMap(DraftCourier::courierId, DraftCourier::deliveryLoadPercent));
        assertEquals(new BigDecimal("23.34"), shares.get(new UUID(0, 1)));
        assertEquals(new BigDecimal("23.34"), shares.get(new UUID(0, 2)));
        assertEquals(new BigDecimal("23.33"), shares.get(new UUID(0, 3)));
        assertEquals(new BigDecimal("10.00"), shares.get(new UUID(0, 4)));
        assertEquals(new BigDecimal("10.00"), shares.get(new UUID(0, 5)));
        assertEquals(new BigDecimal("9.99"), shares.get(new UUID(0, 6)));
        var reversed = new java.util.ArrayList<>(couriers);
        java.util.Collections.reverse(reversed);
        assertEquals(shares, ManualDispatchService.automaticDeliveryLoads(reversed, new BigDecimal("70.01"), new BigDecimal("29.99"))
                .stream().collect(java.util.stream.Collectors.toMap(DraftCourier::courierId, DraftCourier::deliveryLoadPercent)));
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(loaded));
    }

    @Test
    void onePresentGroupReceivesOneHundredPercentEvenIfTheyAreAllRelief() {
        for (CourierWorkType type : CourierWorkType.values()) {
            var loaded = ManualDispatchService.automaticDeliveryLoads(List.of(typedCourier(3, type), typedCourier(1, type), typedCourier(2, type)),
                    BigDecimal.valueOf(70), BigDecimal.valueOf(30));
            assertEquals(List.of(new BigDecimal("33.33"), new BigDecimal("33.34"), new BigDecimal("33.33")),
                    loaded.stream().map(DraftCourier::deliveryLoadPercent).toList());
        }
    }

    @Test
    void smallestConfiguredGroupStaysPositiveWithNinetyEightCouriers() {
        var couriers = IntStream.range(0, 98).mapToObj(i -> typedCourier(i + 1,
                i == 0 ? CourierWorkType.SALARIED : CourierWorkType.RELIEF)).toList();
        var loaded = ManualDispatchService.automaticDeliveryLoads(couriers, BigDecimal.valueOf(99), BigDecimal.ONE);
        assertTrue(loaded.stream().allMatch(c -> c.deliveryLoadPercent().signum() > 0));
        assertEquals(new BigDecimal("99.00"), loaded.getFirst().deliveryLoadPercent());
        assertDoesNotThrow(() -> ManualDispatchService.validateDeliveryLoads(loaded));
    }

    @Test
    void absentHistoricalModeAndTypesDoNotChangeTheStoredTargets() {
        var legacy = courier("42");
        var draft = new ManualDispatchDraft(UUID.randomUUID(), java.time.LocalDate.of(2026, 8, 24), 0,
                "DRAFT", ManualDispatchDraft.Step.DELIVERY, null, List.of(legacy), List.of(), List.of(), List.of(), List.of(), null);
        assertEquals(DeliveryAutomationMode.CUSTOM, draft.deliveryAutomationMode());
        assertNull(legacy.workType());
        assertEquals(CourierWorkType.SALARIED, legacy.effectiveWorkType());
        assertEquals(new BigDecimal("42"), draft.couriers().getFirst().deliveryLoadPercent());
    }

    @Test
    void invalidAutomaticGroupConfigurationFailsInsteadOfProducingZeroOrInexactTargets() {
        var couriers = List.of(typedCourier(1, CourierWorkType.SALARIED), typedCourier(2, CourierWorkType.RELIEF));
        assertThrows(DispatchInputException.class, () -> ManualDispatchService.automaticDeliveryLoads(couriers, null, BigDecimal.valueOf(30)));
        assertThrows(DispatchInputException.class, () -> ManualDispatchService.automaticDeliveryLoads(couriers, BigDecimal.ZERO, BigDecimal.valueOf(100)));
        assertThrows(DispatchInputException.class, () -> ManualDispatchService.automaticDeliveryLoads(couriers, BigDecimal.valueOf(70), BigDecimal.valueOf(29)));
        assertThrows(DispatchInputException.class, () -> ManualDispatchService.automaticDeliveryLoads(couriers, new BigDecimal("70.001"), new BigDecimal("29.999")));
        assertThrows(DispatchInputException.class, () -> ManualDispatchService.automaticDeliveryLoads(List.of(), BigDecimal.valueOf(70), BigDecimal.valueOf(30)));
    }

    private DraftCourier typedCourier(int id, CourierWorkType type) {
        var c = courier(null);
        return new DraftCourier(new UUID(0, id), c.name(), c.contact(), c.vehicleType(), c.maxWeightKg(),
                c.averageSpeedKmh(), c.departureAt(), c.departure(), null, type);
    }

    private DraftCourier courier(String share) {
        return new DraftCourier(UUID.randomUUID(), "Jean", "0340000000", VehicleType.MOTO,
                BigDecimal.TEN, BigDecimal.valueOf(20), OffsetDateTime.parse("2026-08-24T06:00:00+03:00"),
                new Location("Analakely", null, -18.9, 47.5), share == null ? null : new BigDecimal(share));
    }
}
